import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { DbClient, SqlRunner } from '../db/dbClient.js';
import {
  CancellationFeeRecord,
  GroupMemberRecord,
  GroupRecord,
  PaymentRecord,
  SharedChargeRecord,
} from '../db/types.js';
import { AppError } from '../middleware/errorHandler.js';
import { RealtimeEmitter } from '../socket/socketServer.js';
import { roundRupees, splitSharedCharges } from '../utils/money.js';
import { generatePaymentReference } from '../utils/tokens.js';
import { NotificationService } from './notificationService.js';
import { OrderService } from './orderService.js';

export class PaymentService {
  constructor(
    private readonly db: DbClient,
    private readonly emitter: RealtimeEmitter,
    private readonly notifications: NotificationService,
    private readonly orders: OrderService
  ) {}

  getConfiguredCharges() {
    const deliveryFee = env.DELIVERY_FEE;
    const handlingCharge = env.HANDLING_CHARGE;
    const surgeCharge = env.SURGE_CHARGE;
    return {
      deliveryFee,
      handlingCharge,
      surgeCharge,
      total: roundRupees(deliveryFee + handlingCharge + surgeCharge),
    };
  }

  /**
   * Initializes shared_charges and individual pending payment records when a group
   * enters PAYMENT_PENDING after the joining deadline expires with >= 2 members.
   */
  async initializeGroupPaymentsInTx(tx: SqlRunner, groupId: string): Promise<void> {
    const existingCharges = await tx.query<SharedChargeRecord>(
      'SELECT * FROM shared_charges WHERE group_id = $1',
      [groupId]
    );
    const charges = this.getConfiguredCharges();

    if (existingCharges.length === 0) {
      const chargeRows = [
        {
          type: 'DELIVERY_FEE',
          amount: charges.deliveryFee,
          desc: 'Simulated group delivery fee',
        },
        {
          type: 'HANDLING_CHARGE',
          amount: charges.handlingCharge,
          desc: 'Simulated packaging & handling charge',
        },
        {
          type: 'SURGE_CHARGE',
          amount: charges.surgeCharge,
          desc: 'Simulated peak-hour demand charge',
        },
      ];
      for (const c of chargeRows) {
        await tx.execute(
          `INSERT INTO shared_charges (id, group_id, charge_type, total_amount, description)
           VALUES ($1, $2, $3, $4, $5) ON CONFLICT (group_id, charge_type) DO NOTHING`,
          [crypto.randomUUID(), groupId, c.type, c.amount, c.desc]
        );
      }
    }

    const activeMembers = await tx.query<GroupMemberRecord>(
      `SELECT * FROM group_members
       WHERE group_id = $1 AND membership_status = 'ACTIVE'
       ORDER BY joined_at ASC, user_id ASC`,
      [groupId]
    );

    const memberIds = activeMembers.map((m) => m.user_id);
    const shares = splitSharedCharges(charges.total, memberIds);
    const now = new Date().toISOString();

    for (const member of activeMembers) {
      const existingPay = await tx.queryOne<PaymentRecord>(
        'SELECT * FROM payments WHERE group_id = $1 AND user_id = $2',
        [groupId, member.user_id]
      );
      if (existingPay) continue;

      const subtotalRow = await tx.queryOne<{ subtotal: number }>(
        `SELECT COALESCE(SUM(ci.quantity * p.price), 0) as subtotal
         FROM carts c
         JOIN cart_items ci ON ci.cart_id = c.id
         JOIN products p ON p.id = ci.product_id
         WHERE c.user_id = $1 AND c.status = 'ACTIVE'`,
        [member.user_id]
      );
      const productSubtotal = roundRupees(
        Number(subtotalRow?.subtotal ?? member.individual_cart_value ?? 0)
      );

      // Sync frozen cart value on member record
      await tx.execute(
        'UPDATE group_members SET individual_cart_value = $1 WHERE id = $2',
        [productSubtotal, member.id]
      );

      const pendingFeesRow = await tx.queryOne<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0) as total
         FROM cancellation_fees WHERE user_id = $1 AND status = 'PENDING'`,
        [member.user_id]
      );
      const cancellationFeeAmount = roundRupees(Number(pendingFeesRow?.total ?? 0));
      const sharedChargeShare = shares.get(member.user_id) ?? 0;
      const totalPayable = roundRupees(productSubtotal + sharedChargeShare + cancellationFeeAmount);

      await tx.execute(
        `INSERT INTO payments (
          id, group_id, user_id, product_subtotal, shared_charge_share,
          cancellation_fee_amount, amount, payment_status, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING', $8)`,
        [
          crypto.randomUUID(),
          groupId,
          member.user_id,
          productSubtotal,
          sharedChargeShare,
          cancellationFeeAmount,
          totalPayable,
          now,
        ]
      );
    }
  }

  /**
   * Recalculates shared charge split among remaining ACTIVE members whose payment
   * is still PENDING (preserving already-PAID transactions untouched).
   */
  async recalculateUnpaidGroupSharesInTx(tx: SqlRunner, groupId: string): Promise<void> {
    const chargesRows = await tx.query<SharedChargeRecord>(
      'SELECT * FROM shared_charges WHERE group_id = $1',
      [groupId]
    );
    const totalShared = roundRupees(
      chargesRows.reduce((sum, c) => sum + Number(c.total_amount), 0)
    );

    const eligibleMembers = await tx.query<GroupMemberRecord>(
      `SELECT * FROM group_members
       WHERE group_id = $1 AND membership_status = 'ACTIVE'
       ORDER BY joined_at ASC, user_id ASC`,
      [groupId]
    );
    const shares = splitSharedCharges(
      totalShared,
      eligibleMembers.map((m) => m.user_id)
    );

    for (const member of eligibleMembers) {
      const pay = await tx.queryOne<PaymentRecord>(
        `SELECT * FROM payments WHERE group_id = $1 AND user_id = $2`,
        [groupId, member.user_id]
      );
      if (!pay || pay.payment_status !== 'PENDING') continue;

      const newShare = shares.get(member.user_id) ?? Number(pay.shared_charge_share);
      const newAmount = roundRupees(
        Number(pay.product_subtotal) + newShare + Number(pay.cancellation_fee_amount)
      );

      await tx.execute(
        `UPDATE payments SET shared_charge_share = $1, amount = $2 WHERE id = $3`,
        [newShare, newAmount, pay.id]
      );
    }
  }

  async refundGroupPaidMembersInTx(
    tx: SqlRunner,
    groupId: string,
    reason: string
  ): Promise<string[]> {
    const paidPayments = await tx.query<PaymentRecord>(
      `SELECT * FROM payments WHERE group_id = $1 AND payment_status = 'PAID'`,
      [groupId]
    );
    const refundedUserIds: string[] = [];

    for (const p of paidPayments) {
      await tx.execute(
        `UPDATE payments SET payment_status = 'REFUNDED' WHERE id = $1`,
        [p.id]
      );
      await tx.execute(
        `UPDATE group_members SET payment_status = 'REFUNDED'
         WHERE group_id = $1 AND user_id = $2`,
        [groupId, p.user_id]
      );
      await this.notifications.create(tx, {
        userId: p.user_id,
        type: 'PAYMENT_REFUNDED',
        title: 'Simulated Refund Initiated',
        message: `${reason} Your simulated payment of ₹${Number(p.amount).toFixed(2)} (${p.payment_reference ?? p.id}) has been marked REFUNDED.`,
        metadata: { group_id: groupId, payment_id: p.id, amount: Number(p.amount) },
      });
      refundedUserIds.push(p.user_id);
    }

    await tx.execute(
      `UPDATE cancellation_fees SET status = 'WAIVED'
       WHERE group_id = $1 AND status = 'PENDING'`,
      [groupId]
    );
    await tx.execute(
      `UPDATE group_members SET cancellation_status = 'LEFT_FREE'
       WHERE group_id = $1 AND cancellation_status = 'FEE_PENDING'`,
      [groupId]
    );

    await tx.execute(`UPDATE groups SET status = 'CANCELLED' WHERE id = $1`, [groupId]);
    return refundedUserIds;
  }

  async getPaymentSummary(userId: string, groupId: string) {
    const group = await this.db.queryOne<GroupRecord>('SELECT * FROM groups WHERE id = $1', [
      groupId,
    ]);
    if (!group) {
      throw new AppError(404, 'Group not found', 'NOT_FOUND');
    }

    const membership = await this.db.queryOne<GroupMemberRecord>(
      'SELECT * FROM group_members WHERE group_id = $1 AND user_id = $2',
      [groupId, userId]
    );
    if (!membership) {
      throw new AppError(403, 'You are not a member of this group', 'FORBIDDEN');
    }

    const user = await this.db.queryOne<{ full_name: string }>(
      'SELECT full_name FROM users WHERE id = $1',
      [userId]
    );

    const payment = await this.db.queryOne<PaymentRecord>(
      'SELECT * FROM payments WHERE group_id = $1 AND user_id = $2',
      [groupId, userId]
    );

    const charges = await this.db.query<SharedChargeRecord>(
      'SELECT * FROM shared_charges WHERE group_id = $1',
      [groupId]
    );

    const pendingFees = await this.db.query<CancellationFeeRecord>(
      `SELECT * FROM cancellation_fees WHERE user_id = $1 AND status = 'PENDING' ORDER BY created_at ASC`,
      [userId]
    );

    const membersProgress = await this.db.query<{
      user_id: string;
      full_name: string;
      membership_status: string;
      payment_status: string;
    }>(
      `SELECT gm.user_id, u.full_name, gm.membership_status, gm.payment_status
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = $1
       ORDER BY gm.joined_at ASC`,
      [groupId]
    );

    const deliveryCharge = charges.find((c) => c.charge_type === 'DELIVERY_FEE');
    const handlingCharge = charges.find((c) => c.charge_type === 'HANDLING_CHARGE');
    const surgeCharge = charges.find((c) => c.charge_type === 'SURGE_CHARGE');
    const totalShared = roundRupees(
      charges.reduce((sum, c) => sum + Number(c.total_amount), 0)
    );

    return {
      group_id: groupId,
      group_status: group.status,
      payment_deadline: group.payment_deadline,
      server_time: new Date().toISOString(),
      member_name: user?.full_name ?? 'Member',
      membership_status: membership.membership_status,
      // Strictly individual breakdown (never combined cart value)
      individual_product_subtotal: Number(payment?.product_subtotal ?? membership.individual_cart_value),
      applicable_charges: {
        delivery_fee: Number(deliveryCharge?.total_amount ?? env.DELIVERY_FEE),
        handling_charge: Number(handlingCharge?.total_amount ?? env.HANDLING_CHARGE),
        surge_charge: Number(surgeCharge?.total_amount ?? env.SURGE_CHARGE),
        total_shared_charges: totalShared,
      },
      shared_charge_share: Number(payment?.shared_charge_share ?? 0),
      cancellation_liability: Number(payment?.cancellation_fee_amount ?? 0),
      pending_cancellation_fees: pendingFees.map((f) => ({
        id: f.id,
        group_id: f.group_id,
        amount: Number(f.amount),
        status: f.status,
        created_at: f.created_at,
      })),
      final_payable_amount: Number(payment?.amount ?? 0),
      payment: payment
        ? {
            id: payment.id,
            payment_status: payment.payment_status,
            payment_reference: payment.payment_reference,
            paid_at: payment.paid_at,
            is_simulated: true,
          }
        : null,
      members_payment_progress: membersProgress,
    };
  }

  async simulatePayment(
    userId: string,
    input: {
      group_id: string;
      simulate_outcome: 'SUCCESS' | 'FAILED';
      idempotency_key?: string;
    }
  ) {
    const outcome = await this.db.withTransaction(async (tx) => {
      const group = await tx.queryOne<GroupRecord>(
        `SELECT * FROM groups WHERE id = $1${tx.forUpdate()}`,
        [input.group_id]
      );
      if (!group) {
        throw new AppError(404, 'Group not found', 'NOT_FOUND');
      }

      const existingPayment = await tx.queryOne<PaymentRecord>(
        `SELECT * FROM payments WHERE group_id = $1 AND user_id = $2${tx.forUpdate()}`,
        [input.group_id, userId]
      );
      if (!existingPayment) {
        throw new AppError(404, 'Payment summary not found for this user', 'NOT_FOUND');
      }

      // Idempotency: if already PAID or same idempotency_key already processed, return immediately
      if (existingPayment.payment_status === 'PAID') {
        return {
          payment: existingPayment,
          confirmedOrders: [] as Awaited<
            ReturnType<OrderService['createConfirmedOrdersInTx']>
          >['orders'],
          refundedUserIds: [] as string[],
          groupCancelled: false,
          idempotentReplay: true,
        };
      }

      if (input.idempotency_key && existingPayment.idempotency_key === input.idempotency_key) {
        return {
          payment: existingPayment,
          confirmedOrders: [],
          refundedUserIds: [],
          groupCancelled: false,
          idempotentReplay: true,
        };
      }

      if (group.status !== 'PAYMENT_PENDING') {
        throw new AppError(
          400,
          `Group is in ${group.status} state and cannot accept new payments`,
          'INVALID_GROUP_STATE'
        );
      }

      const now = new Date();
      if (group.payment_deadline && new Date(group.payment_deadline).getTime() <= now.getTime()) {
        throw new AppError(400, 'The 5-minute payment window has expired', 'PAYMENT_DEADLINE_EXPIRED');
      }

      const member = await tx.queryOne<GroupMemberRecord>(
        `SELECT * FROM group_members WHERE group_id = $1 AND user_id = $2${tx.forUpdate()}`,
        [input.group_id, userId]
      );
      if (!member || member.membership_status !== 'ACTIVE') {
        throw new AppError(400, 'You are no longer an active participant in this payment', 'NOT_ACTIVE');
      }

      const nowIso = now.toISOString();

      if (input.simulate_outcome === 'SUCCESS') {
        const ref = generatePaymentReference();
        await tx.execute(
          `UPDATE payments
           SET payment_status = 'PAID', payment_reference = $1, idempotency_key = $2, paid_at = $3
           WHERE id = $4`,
          [ref, input.idempotency_key ?? null, nowIso, existingPayment.id]
        );
        await tx.execute(
          `UPDATE group_members SET payment_status = 'PAID' WHERE id = $1`,
          [member.id]
        );

        // Mark prior pending cancellation fees as PAID (never fees for current group)
        if (Number(existingPayment.cancellation_fee_amount) > 0) {
          await tx.execute(
            `UPDATE cancellation_fees
             SET status = 'PAID', paid_at = $1, payment_reference = $2
             WHERE user_id = $3 AND status = 'PENDING' AND group_id <> $4`,
            [nowIso, ref, userId, input.group_id]
          );
          await tx.execute(
            `UPDATE group_members
             SET cancellation_status = 'FEE_PAID'
             WHERE user_id = $1 AND cancellation_status = 'FEE_PENDING' AND group_id <> $2`,
            [userId, input.group_id]
          );
        }

        const updatedPayment = (await tx.queryOne<PaymentRecord>(
          'SELECT * FROM payments WHERE id = $1',
          [existingPayment.id]
        ))!;

        // Check if all active members have now PAID and count >= 2
        const activeMembers = await tx.query<GroupMemberRecord>(
          `SELECT * FROM group_members
           WHERE group_id = $1 AND membership_status = 'ACTIVE'`,
          [input.group_id]
        );
        const allPaid =
          activeMembers.length >= 2 &&
          activeMembers.every((m) => m.payment_status === 'PAID');

        let confirmedOrders: Awaited<
          ReturnType<OrderService['createConfirmedOrdersInTx']>
        >['orders'] = [];
        if (allPaid) {
          const res = await this.orders.createConfirmedOrdersInTx(tx, input.group_id);
          confirmedOrders = res.orders;
        }

        return {
          payment: updatedPayment,
          confirmedOrders,
          refundedUserIds: [],
          groupCancelled: false,
          idempotentReplay: false,
        };
      }

      // Simulated FAILED payment: remove unpaid member, no cancellation fee, recalculate or cancel/refund
      await tx.execute(
        `UPDATE payments SET payment_status = 'FAILED', idempotency_key = $1 WHERE id = $2`,
        [input.idempotency_key ?? null, existingPayment.id]
      );
      await tx.execute(
        `UPDATE group_members
         SET membership_status = 'PAYMENT_FAILED', payment_status = 'FAILED'
         WHERE id = $1`,
        [member.id]
      );

      const remainingActive = await tx.query<GroupMemberRecord>(
        `SELECT * FROM group_members
         WHERE group_id = $1 AND membership_status = 'ACTIVE'`,
        [input.group_id]
      );

      let refundedUserIds: string[] = [];
      let groupCancelled = false;
      let confirmedOrders: Awaited<
        ReturnType<OrderService['createConfirmedOrdersInTx']>
      >['orders'] = [];

      if (remainingActive.length < 2) {
        groupCancelled = true;
        refundedUserIds = await this.refundGroupPaidMembersInTx(
          tx,
          input.group_id,
          'Group cancelled because fewer than 2 paying members remained.'
        );
      } else {
        await this.recalculateUnpaidGroupSharesInTx(tx, input.group_id);
        const allRemainingPaid = remainingActive.every((m) => m.payment_status === 'PAID');
        if (allRemainingPaid) {
          const res = await this.orders.createConfirmedOrdersInTx(tx, input.group_id);
          confirmedOrders = res.orders;
        }
      }

      const updatedPayment = (await tx.queryOne<PaymentRecord>(
        'SELECT * FROM payments WHERE id = $1',
        [existingPayment.id]
      ))!;

      return {
        payment: updatedPayment,
        confirmedOrders,
        refundedUserIds,
        groupCancelled,
        idempotentReplay: false,
      };
    });

    if (!outcome.idempotentReplay) {
      this.emitter.emitToGroup(input.group_id, 'payment:updated', {
        group_id: input.group_id,
        user_id: userId,
        payment_status: outcome.payment.payment_status,
      });

      if (outcome.payment.payment_status === 'PAID') {
        this.emitter.emitToUser(userId, 'payment:completed', {
          group_id: input.group_id,
          payment: outcome.payment,
        });
      }

      if (outcome.groupCancelled) {
        this.emitter.emitToGroup(input.group_id, 'group:updated', {
          group_id: input.group_id,
          status: 'CANCELLED',
        });
        for (const uid of outcome.refundedUserIds) {
          this.emitter.emitToUser(uid, 'payment:updated', {
            group_id: input.group_id,
            user_id: uid,
            payment_status: 'REFUNDED',
          });
        }
      }

      if (outcome.confirmedOrders.length > 0) {
        this.orders.emitOrderConfirmations(input.group_id, outcome.confirmedOrders);
      }
    }

    return {
      is_simulated: true,
      payment: outcome.payment,
      group_cancelled: outcome.groupCancelled,
      order_confirmed: outcome.confirmedOrders.length > 0,
    };
  }

  async getPaymentById(userId: string, paymentId: string) {
    const payment = await this.db.queryOne<PaymentRecord>('SELECT * FROM payments WHERE id = $1', [
      paymentId,
    ]);
    if (!payment) {
      throw new AppError(404, 'Payment record not found', 'NOT_FOUND');
    }
    if (payment.user_id !== userId) {
      throw new AppError(403, 'You are not authorized to view this payment', 'FORBIDDEN');
    }
    return { ...payment, is_simulated: true };
  }
}
