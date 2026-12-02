import { DbClient } from '../db/dbClient.js';
import { CancellationFeeRecord } from '../db/types.js';
import { roundRupees } from '../utils/money.js';
import { generatePaymentReference } from '../utils/tokens.js';

export class CancellationService {
  constructor(private readonly db: DbClient) {}

  async getFeesForUser(userId: string) {
    const fees = await this.db.query<
      CancellationFeeRecord & { group_title: string | null }
    >(
      `SELECT cf.*, g.title as group_title
       FROM cancellation_fees cf
       LEFT JOIN groups g ON g.id = cf.group_id
       WHERE cf.user_id = $1
       ORDER BY cf.created_at DESC`,
      [userId]
    );

    const pendingTotal = roundRupees(
      fees
        .filter((f) => f.status === 'PENDING')
        .reduce((sum, f) => sum + Number(f.amount), 0)
    );

    const paidTotal = roundRupees(
      fees
        .filter((f) => f.status === 'PAID')
        .reduce((sum, f) => sum + Number(f.amount), 0)
    );

    return {
      fees: fees.map((f) => ({ ...f, amount: Number(f.amount) })),
      total_pending_amount: pendingTotal,
      total_paid_amount: paidTotal,
    };
  }

  async collectPendingFees(
    userId: string,
    simulateSuccess: boolean
  ) {
    return this.db.withTransaction(async (tx) => {
      const pending = await tx.query<CancellationFeeRecord>(
        `SELECT * FROM cancellation_fees
         WHERE user_id = $1 AND status = 'PENDING'${tx.forUpdate()}`,
        [userId]
      );

      if (pending.length === 0) {
        return {
          collected: false,
          amount_paid: 0,
          payment_reference: null,
          message: 'No pending cancellation fees found.',
        };
      }

      const totalAmount = roundRupees(
        pending.reduce((sum, f) => sum + Number(f.amount), 0)
      );

      if (!simulateSuccess) {
        return {
          collected: false,
          amount_paid: 0,
          amount_pending: totalAmount,
          payment_reference: null,
          message: 'Simulated payment failed. Cancellation fees remain PENDING.',
        };
      }

      const now = new Date().toISOString();
      const paymentRef = generatePaymentReference();

      await tx.execute(
        `UPDATE cancellation_fees
         SET status = 'PAID', paid_at = $1, payment_reference = $2
         WHERE user_id = $3 AND status = 'PENDING'`,
        [now, paymentRef, userId]
      );

      await tx.execute(
        `UPDATE group_members
         SET cancellation_status = 'FEE_PAID'
         WHERE user_id = $1 AND cancellation_status = 'FEE_PENDING'`,
        [userId]
      );

      return {
        collected: true,
        amount_paid: totalAmount,
        payment_reference: paymentRef,
        message: 'Pending cancellation fees settled successfully.',
      };
    });
  }
}
