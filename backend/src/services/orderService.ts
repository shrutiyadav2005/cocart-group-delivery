import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { DbClient, SqlRunner } from '../db/dbClient.js';
import {
  AddressRecord,
  GroupRecord,
  OrderItemRecord,
  OrderRecord,
  PaymentRecord,
  UserRecord,
} from '../db/types.js';
import { AppError } from '../middleware/errorHandler.js';
import { RealtimeEmitter } from '../socket/socketServer.js';
import { roundRupees } from '../utils/money.js';
import {
  decryptOtpForOwner,
  encryptOtpForOwner,
  generateOtpCode,
  generatePackageToken,
  generatePaymentReference,
  hashOtp,
} from '../utils/tokens.js';
import { NotificationService } from './notificationService.js';

export class OrderService {
  constructor(
    private readonly db: DbClient,
    private readonly emitter: RealtimeEmitter,
    private readonly notifications: NotificationService
  ) {}

  /**
   * Shared transactional helper to create an order record, snapshot active cart items,
   * generate a unique package token, create a private hashed OTP, and send the
   * initial Order Confirmed notification for either INDIVIDUAL or GROUP orders.
   */
  private async createSingleOrderInTx(
    tx: SqlRunner,
    input: {
      userId: string;
      groupId: string | null;
      deliveryType: 'INDIVIDUAL' | 'GROUP';
      productSubtotal: number;
      sharedChargeShare: number;
      cancellationFeePaid: number;
      individualTotal: number;
      paymentReference: string | null;
      usedTokens: Set<string>;
      nowIso: string;
      otpExpiresAt: string;
    }
  ): Promise<{ order: OrderRecord; token: string; userId: string } | null> {
    const user = await tx.queryOne<UserRecord>(
      'SELECT id, full_name, email, phone, role FROM users WHERE id = $1',
      [input.userId]
    );
    if (!user) return null;

    const address = await tx.queryOne<AddressRecord>(
      `SELECT * FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, created_at DESC LIMIT 1`,
      [input.userId]
    );
    if (!address) {
      throw new AppError(
        400,
        `Delivery address missing for ${user.full_name}`,
        'ADDRESS_REQUIRED'
      );
    }

    const orderId = crypto.randomUUID();
    await tx.execute(
      `INSERT INTO orders (
        id, group_id, delivery_type, user_id, address_id, product_subtotal,
        shared_charge_share, cancellation_fee_paid, individual_total, payment_reference, status, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'CONFIRMED', $11)`,
      [
        orderId,
        input.groupId,
        input.deliveryType,
        input.userId,
        address.id,
        input.productSubtotal,
        input.sharedChargeShare,
        input.cancellationFeePaid,
        input.individualTotal,
        input.paymentReference,
        input.nowIso,
      ]
    );

    const activeCart = await tx.queryOne<{ id: string }>(
      `SELECT id FROM carts WHERE user_id = $1 AND status = 'ACTIVE'`,
      [input.userId]
    );
    if (activeCart) {
      const cartItems = await tx.query<{
        product_id: string;
        quantity: number;
        price: number;
        name: string;
      }>(
        `SELECT ci.product_id, ci.quantity, p.price, p.name
         FROM cart_items ci
         JOIN products p ON p.id = ci.product_id
         WHERE ci.cart_id = $1`,
        [activeCart.id]
      );

      for (const item of cartItems) {
        await tx.execute(
          `INSERT INTO order_items (id, order_id, product_id, product_name, quantity, unit_price)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            crypto.randomUUID(),
            orderId,
            item.product_id,
            item.name,
            Number(item.quantity),
            Number(item.price),
          ]
        );
      }

      await tx.execute(`UPDATE carts SET status = 'CONVERTED', updated_at = $1 WHERE id = $2`, [
        input.nowIso,
        activeCart.id,
      ]);
    }

    const token = generatePackageToken(user.full_name, input.usedTokens);
    input.usedTokens.add(token);

    await tx.execute(
      `INSERT INTO packages (id, order_id, token, packing_status, delivery_status)
       VALUES ($1, $2, $3, 'PENDING', 'PENDING')`,
      [crypto.randomUUID(), orderId, token]
    );

    const otpCode = generateOtpCode();
    const otpHash = hashOtp(otpCode, orderId);
    const otpPreviewEncrypted = encryptOtpForOwner(otpCode);

    await tx.execute(
      `INSERT INTO delivery_otps (id, order_id, otp_hash, otp_preview_encrypted, expires_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [crypto.randomUUID(), orderId, otpHash, otpPreviewEncrypted, input.otpExpiresAt]
    );

    await this.notifications.create(tx, {
      userId: input.userId,
      type: 'ORDER_CONFIRMED',
      title: 'Order Confirmed',
      message: `${input.deliveryType === 'INDIVIDUAL' ? 'Individual' : 'Group'} order confirmed (Token ${token}). Share private OTP ${otpCode} only upon delivery.`,
      metadata: {
        group_id: input.groupId,
        order_id: orderId,
        package_token: token,
        order_status: 'CONFIRMED',
      },
    });

    const orderRecord: OrderRecord = {
      id: orderId,
      group_id: input.groupId,
      delivery_type: input.deliveryType,
      user_id: input.userId,
      address_id: address.id,
      product_subtotal: input.productSubtotal,
      shared_charge_share: input.sharedChargeShare,
      cancellation_fee_paid: input.cancellationFeePaid,
      individual_total: input.individualTotal,
      payment_reference: input.paymentReference,
      status: 'CONFIRMED',
      created_at: input.nowIso,
    };

    return { order: orderRecord, token, userId: input.userId };
  }

  /**
   * Places a standalone Individual Delivery order (no group required), charging
   * full delivery/handling/surge charges + any pending cancellation fees.
   */
  async placeIndividualOrder(
    userId: string,
    input: { simulate_outcome: 'SUCCESS' | 'FAILED' }
  ) {
    const outcome = await this.db.withTransaction(async (tx) => {
      const activeCart = await tx.queryOne<{ id: string }>(
        `SELECT id FROM carts WHERE user_id = $1 AND status = 'ACTIVE'`,
        [userId]
      );
      if (!activeCart) {
        throw new AppError(400, 'Your cart is empty', 'EMPTY_CART');
      }

      const cartSubtotalRow = await tx.queryOne<{ subtotal: number; cnt: number }>(
        `SELECT COALESCE(SUM(ci.quantity * p.price), 0) as subtotal, COUNT(*) as cnt
         FROM cart_items ci
         JOIN products p ON p.id = ci.product_id
         WHERE ci.cart_id = $1`,
        [activeCart.id]
      );
      if (!cartSubtotalRow || Number(cartSubtotalRow.cnt) === 0) {
        throw new AppError(400, 'Your cart is empty', 'EMPTY_CART');
      }

      const productSubtotal = roundRupees(Number(cartSubtotalRow.subtotal));
      const fullDeliveryCharges = roundRupees(
        env.DELIVERY_FEE + env.HANDLING_CHARGE + env.SURGE_CHARGE
      );

      const pendingFeesRow = await tx.queryOne<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0) as total
         FROM cancellation_fees WHERE user_id = $1 AND status = 'PENDING'`,
        [userId]
      );
      const cancellationFeeAmount = roundRupees(Number(pendingFeesRow?.total ?? 0));
      const totalPayable = roundRupees(
        productSubtotal + fullDeliveryCharges + cancellationFeeAmount
      );

      if (input.simulate_outcome === 'FAILED') {
        return {
          paymentStatus: 'FAILED' as const,
          paymentReference: null,
          totalPayable,
          created: null,
        };
      }

      const paymentRef = generatePaymentReference();
      const now = new Date();
      const nowIso = now.toISOString();
      const otpExpiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

      if (cancellationFeeAmount > 0) {
        await tx.execute(
          `UPDATE cancellation_fees
           SET status = 'PAID', paid_at = $1, payment_reference = $2
           WHERE user_id = $3 AND status = 'PENDING'`,
          [nowIso, paymentRef, userId]
        );
        await tx.execute(
          `UPDATE group_members
           SET cancellation_status = 'FEE_PAID'
           WHERE user_id = $1 AND cancellation_status = 'FEE_PENDING'`,
          [userId]
        );
      }

      const existingTokensRows = await tx.query<{ token: string }>('SELECT token FROM packages');
      const usedTokens = new Set(existingTokensRows.map((r) => r.token));

      const created = await this.createSingleOrderInTx(tx, {
        userId,
        groupId: null,
        deliveryType: 'INDIVIDUAL',
        productSubtotal,
        sharedChargeShare: fullDeliveryCharges,
        cancellationFeePaid: cancellationFeeAmount,
        individualTotal: totalPayable,
        paymentReference: paymentRef,
        usedTokens,
        nowIso,
        otpExpiresAt,
      });

      return {
        paymentStatus: 'PAID' as const,
        paymentReference: paymentRef,
        totalPayable,
        created,
      };
    });

    if (outcome.paymentStatus === 'PAID' && outcome.created) {
      this.emitter.emitToUser(userId, 'order:confirmed', {
        group_id: null,
        order_id: outcome.created.order.id,
        package_token: outcome.created.token,
        delivery_type: 'INDIVIDUAL',
      });
      const fullOrder = await this.getOrderById(userId, outcome.created.order.id);
      return {
        is_simulated: true,
        payment_status: 'PAID',
        payment_reference: outcome.paymentReference,
        order: fullOrder,
      };
    }

    return {
      is_simulated: true,
      payment_status: 'FAILED',
      payment_reference: null,
      order: null,
    };
  }

  /**
   * Creates individual confirmed orders, order_items snapshots, unique package tokens,
   * and hashed delivery OTPs for all PAID members in a group.
   * Must be called inside an active DB transaction.
   */
  async createConfirmedOrdersInTx(
    tx: SqlRunner,
    groupId: string
  ): Promise<{ orders: Array<{ order: OrderRecord; token: string; userId: string }> }> {
    const group = await tx.queryOne<GroupRecord>(
      `SELECT * FROM groups WHERE id = $1${tx.forUpdate()}`,
      [groupId]
    );
    if (!group) {
      throw new AppError(404, 'Group not found', 'NOT_FOUND');
    }

    if (group.status === 'CONFIRMED' || group.status === 'COMPLETED') {
      return { orders: [] };
    }

    const paidPayments = await tx.query<PaymentRecord>(
      `SELECT * FROM payments WHERE group_id = $1 AND payment_status = 'PAID'`,
      [groupId]
    );
    if (paidPayments.length < 2) {
      throw new AppError(
        400,
        'At least two paid members are required to confirm a group order',
        'MIN_MEMBERS_NOT_MET'
      );
    }

    const existingTokensRows = await tx.query<{ token: string }>('SELECT token FROM packages');
    const usedTokens = new Set(existingTokensRows.map((r) => r.token));

    const now = new Date();
    const nowIso = now.toISOString();
    const otpExpiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

    const createdOrders: Array<{ order: OrderRecord; token: string; userId: string }> = [];

    for (const payment of paidPayments) {
      const existingOrder = await tx.queryOne<OrderRecord>(
        'SELECT * FROM orders WHERE group_id = $1 AND user_id = $2',
        [groupId, payment.user_id]
      );
      if (existingOrder) continue;

      const created = await this.createSingleOrderInTx(tx, {
        userId: payment.user_id,
        groupId,
        deliveryType: 'GROUP',
        productSubtotal: Number(payment.product_subtotal),
        sharedChargeShare: Number(payment.shared_charge_share),
        cancellationFeePaid: Number(payment.cancellation_fee_amount),
        individualTotal: Number(payment.amount),
        paymentReference: payment.payment_reference,
        usedTokens,
        nowIso,
        otpExpiresAt,
      });

      if (created) {
        createdOrders.push(created);
      }
    }

    await tx.execute(`UPDATE groups SET status = 'CONFIRMED' WHERE id = $1`, [groupId]);

    return { orders: createdOrders };
  }

  emitOrderConfirmations(
    groupId: string,
    orders: Array<{ order: OrderRecord; token: string; userId: string }>
  ): void {
    for (const entry of orders) {
      this.emitter.emitToUser(entry.userId, 'order:confirmed', {
        group_id: groupId,
        order_id: entry.order.id,
        package_token: entry.token,
        delivery_type: 'GROUP',
      });
    }
    this.emitter.emitToGroup(groupId, 'group:updated', { group_id: groupId, status: 'CONFIRMED' });
    this.emitter.emitToRole('admin', 'order:confirmed', { group_id: groupId });
  }

  async confirmGroupOrderManually(userId: string, groupId: string) {
    const result = await this.db.withTransaction(async (tx) => {
      const member = await tx.queryOne<{ id: string }>(
        `SELECT id FROM group_members
         WHERE group_id = $1 AND user_id = $2 AND membership_status = 'ACTIVE'`,
        [groupId, userId]
      );
      if (!member) {
        throw new AppError(403, 'Only approved group members can confirm orders', 'FORBIDDEN');
      }

      const unpaidCount = await tx.queryOne<{ cnt: number }>(
        `SELECT COUNT(*) as cnt FROM payments
         WHERE group_id = $1 AND payment_status = 'PENDING'`,
        [groupId]
      );
      if (Number(unpaidCount?.cnt ?? 0) > 0) {
        throw new AppError(
          400,
          'All active members must complete or resolve payment before order confirmation',
          'PAYMENTS_INCOMPLETE'
        );
      }

      return this.createConfirmedOrdersInTx(tx, groupId);
    });

    if (result.orders.length > 0) {
      this.emitOrderConfirmations(groupId, result.orders);
    }
    return this.getOrdersForUser(userId);
  }

  async getOrdersForUser(userId: string) {
    const orders = await this.db.query<
      OrderRecord & {
        address_line: string;
        group_title: string | null;
        group_status: string | null;
        package_token: string | null;
        packing_status: string | null;
        delivery_status: string | null;
        otp_preview_encrypted: string | null;
        otp_verified_at: string | null;
      }
    >(
      `SELECT o.*, a.address_line, g.title as group_title, g.status as group_status,
              p.token as package_token, p.packing_status, p.delivery_status,
              d.otp_preview_encrypted, d.verified_at as otp_verified_at
       FROM orders o
       JOIN addresses a ON a.id = o.address_id
       LEFT JOIN groups g ON g.id = o.group_id
       LEFT JOIN packages p ON p.order_id = o.id
       LEFT JOIN delivery_otps d ON d.order_id = o.id
       WHERE o.user_id = $1
       ORDER BY o.created_at DESC`,
      [userId]
    );

    const enriched = await Promise.all(
      orders.map(async (o) => {
        const items = await this.db.query<OrderItemRecord>(
          'SELECT * FROM order_items WHERE order_id = $1 ORDER BY product_name ASC',
          [o.id]
        );
        const otpCode = o.otp_preview_encrypted
          ? decryptOtpForOwner(o.otp_preview_encrypted)
          : null;
        const { otp_preview_encrypted: _ignored, ...safeOrder } = o;
        return {
          ...safeOrder,
          items,
          delivery_otp: otpCode,
        };
      })
    );

    return enriched;
  }

  async getOrderById(userId: string, orderId: string) {
    const order = await this.db.queryOne<
      OrderRecord & {
        address_line: string;
        latitude: number;
        longitude: number;
        group_title: string | null;
        group_status: string | null;
        package_token: string | null;
        packing_status: string | null;
        delivery_status: string | null;
        packed_at: string | null;
        delivered_at: string | null;
        otp_preview_encrypted: string | null;
        otp_verified_at: string | null;
      }
    >(
      `SELECT o.*, a.address_line, a.latitude, a.longitude,
              g.title as group_title, g.status as group_status,
              p.token as package_token, p.packing_status, p.delivery_status,
              p.packed_at, p.delivered_at,
              d.otp_preview_encrypted, d.verified_at as otp_verified_at
       FROM orders o
       JOIN addresses a ON a.id = o.address_id
       LEFT JOIN groups g ON g.id = o.group_id
       LEFT JOIN packages p ON p.order_id = o.id
       LEFT JOIN delivery_otps d ON d.order_id = o.id
       WHERE o.id = $1`,
      [orderId]
    );

    if (!order) {
      throw new AppError(404, 'Order not found', 'NOT_FOUND');
    }
    if (order.user_id !== userId) {
      throw new AppError(403, 'You are not authorized to view this order', 'FORBIDDEN');
    }

    const items = await this.db.query<OrderItemRecord>(
      'SELECT * FROM order_items WHERE order_id = $1 ORDER BY product_name ASC',
      [orderId]
    );

    const delivery_otp = order.otp_preview_encrypted
      ? decryptOtpForOwner(order.otp_preview_encrypted)
      : null;

    const { otp_preview_encrypted: _ignored, ...safeOrder } = order;
    return {
      ...safeOrder,
      items,
      delivery_otp,
    };
  }
}
