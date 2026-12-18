import { DbClient } from '../db/dbClient.js';
import { GroupMemberRecord, GroupRecord, JoinRequestRecord, PaymentRecord } from '../db/types.js';
import { AppError } from '../middleware/errorHandler.js';
import { RealtimeEmitter } from '../socket/socketServer.js';
import { NotificationService } from './notificationService.js';
import { OrderService } from './orderService.js';
import { PaymentService } from './paymentService.js';

export class ExpiryWorker {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly db: DbClient,
    private readonly emitter: RealtimeEmitter,
    private readonly notifications: NotificationService,
    private readonly payments: PaymentService,
    private readonly orders: OrderService
  ) {}

  start(intervalMs = 2000): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.processDueTransitions();
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        console.error('[ExpiryWorker Error]', err);
      }
    } finally {
      this.running = false;
    }
  }

  async processDueTransitions(targetGroupId?: string): Promise<void> {
    const now = new Date();
    const nowIso = now.toISOString();

    // 1. Find OPEN groups past expires_at
    const dueOpenGroups = await this.db.query<GroupRecord>(
      targetGroupId
        ? `SELECT * FROM groups WHERE id = $1 AND status = 'OPEN' AND expires_at <= $2`
        : `SELECT * FROM groups WHERE status = 'OPEN' AND expires_at <= $1`,
      targetGroupId ? [targetGroupId, nowIso] : [nowIso]
    );

    for (const g of dueOpenGroups) {
      await this.finalizeJoiningWindow(g.id);
    }

    // 2. Find PAYMENT_PENDING groups past payment_deadline
    const duePaymentGroups = await this.db.query<GroupRecord>(
      targetGroupId
        ? `SELECT * FROM groups WHERE id = $1 AND status = 'PAYMENT_PENDING' AND payment_deadline IS NOT NULL AND payment_deadline <= $2`
        : `SELECT * FROM groups WHERE status = 'PAYMENT_PENDING' AND payment_deadline IS NOT NULL AND payment_deadline <= $1`,
      targetGroupId ? [targetGroupId, nowIso] : [nowIso]
    );

    for (const g of duePaymentGroups) {
      await this.transitionExpiredPaymentGroup(g.id);
    }

    // 3. Advance CONFIRMED group orders & standalone INDIVIDUAL orders through simulated lifecycle:
    //    0-5s: CONFIRMED ("Order Confirmed")
    //    +5s:  PACKING ("Preparing Your Order")
    //    +10s: OUT_FOR_DELIVERY ("Out for Delivery")
    //    +15s: DELIVERED ("Delivered") -> Group COMPLETED (if group order)
    const activeConfirmedGroups = await this.db.query<GroupRecord>(
      targetGroupId
        ? `SELECT * FROM groups WHERE id = $1 AND status = 'CONFIRMED'`
        : `SELECT * FROM groups WHERE status = 'CONFIRMED'`,
      targetGroupId ? [targetGroupId] : []
    );

    for (const g of activeConfirmedGroups) {
      await this.advanceSimulatedDeliveries(g.id);
    }

    if (!targetGroupId) {
      await this.advanceIndividualSimulatedDeliveries();
    }
  }

  /**
   * Closes an OPEN group's joining window (either automatically upon timer expiry
   * or early when triggered by the group creator with >= 2 approved members).
   */
  async finalizeJoiningWindow(
    groupId: string,
    options?: { forceByCreatorId?: string }
  ): Promise<{ outcome: 'EXPIRED' | 'PAYMENT_PENDING'; paymentDeadline?: string } | null> {
    const forceByCreatorId = options?.forceByCreatorId;

    const result = await this.db.withTransaction(async (tx) => {
      const group = await tx.queryOne<GroupRecord>(
        `SELECT * FROM groups WHERE id = $1${tx.forUpdate()}`,
        [groupId]
      );
      const now = new Date();
      const nowIso = now.toISOString();

      if (forceByCreatorId) {
        if (!group) {
          throw new AppError(404, 'Group not found', 'NOT_FOUND');
        }
        if (group.creator_id !== forceByCreatorId) {
          throw new AppError(
            403,
            'Only the group host can stop the joining timer early',
            'FORBIDDEN'
          );
        }
        if (group.status !== 'OPEN') {
          throw new AppError(
            400,
            `Group is already ${group.status} and cannot close joining again`,
            'INVALID_GROUP_STATE'
          );
        }
      } else if (
        !group ||
        group.status !== 'OPEN' ||
        new Date(group.expires_at).getTime() > now.getTime()
      ) {
        return null;
      }

      const activeMembers = await tx.query<GroupMemberRecord>(
        `SELECT * FROM group_members
         WHERE group_id = $1 AND membership_status = 'ACTIVE'
         ORDER BY joined_at ASC`,
        [groupId]
      );

      if (forceByCreatorId && activeMembers.length < 2) {
        throw new AppError(
          400,
          'At least 2 approved members are required before proceeding to payment',
          'MIN_MEMBERS_NOT_MET'
        );
      }

      // Expire all pending join requests
      const pendingRequests = await tx.query<JoinRequestRecord>(
        `SELECT * FROM join_requests WHERE group_id = $1 AND status = 'PENDING'`,
        [groupId]
      );
      for (const req of pendingRequests) {
        await tx.execute(
          `UPDATE join_requests SET status = 'EXPIRED', updated_at = $1 WHERE id = $2`,
          [nowIso, req.id]
        );
        await this.notifications.create(tx, {
          userId: req.requester_id,
          type: 'JOIN_REQUEST_EXPIRED',
          title: 'Join Request Closed',
          message: forceByCreatorId
            ? 'The group host closed joining early and proceeded to payment.'
            : 'The group joining timer ended before your request was approved.',
          metadata: { group_id: groupId, request_id: req.id },
        });
      }

      if (activeMembers.length < 2) {
        await tx.execute(`UPDATE groups SET status = 'EXPIRED' WHERE id = $1`, [groupId]);
        for (const m of activeMembers) {
          await tx.execute(
            `UPDATE group_members SET membership_status = 'EXPIRED' WHERE id = $1`,
            [m.id]
          );
          await this.notifications.create(tx, {
            userId: m.user_id,
            type: 'GROUP_EXPIRED',
            title: 'Group Expired',
            message: 'Your group expired because fewer than 2 members joined before the timer ended.',
            metadata: { group_id: groupId },
          });
        }
        return {
          outcome: 'EXPIRED' as const,
          memberIds: activeMembers.map((m) => m.user_id),
          pendingRequesterIds: pendingRequests.map((r) => r.requester_id),
        };
      }

      // >= 2 members: move to PAYMENT_PENDING with fixed 5-minute payment window
      const paymentDeadlineIso = new Date(now.getTime() + 5 * 60 * 1000).toISOString();
      await tx.execute(
        `UPDATE groups
         SET status = 'PAYMENT_PENDING', expires_at = $1, payment_deadline = $2
         WHERE id = $3`,
        [forceByCreatorId ? nowIso : group.expires_at, paymentDeadlineIso, groupId]
      );

      await this.payments.initializeGroupPaymentsInTx(tx, groupId);

      for (const m of activeMembers) {
        await this.notifications.create(tx, {
          userId: m.user_id,
          type: 'PAYMENT_STARTED',
          title: 'Payment Window Open (5 Minutes)',
          message: forceByCreatorId
            ? 'The host closed the joining window! Complete your individual payment within 5 minutes and coordinate in group chat.'
            : 'The joining timer has ended! Complete your individual payment within 5 minutes and coordinate with your group in chat.',
          metadata: { group_id: groupId, payment_deadline: paymentDeadlineIso },
        });
      }

      return {
        outcome: 'PAYMENT_PENDING' as const,
        paymentDeadline: paymentDeadlineIso,
        memberIds: activeMembers.map((m) => m.user_id),
        pendingRequesterIds: pendingRequests.map((r) => r.requester_id),
      };
    });

    if (!result) return null;

    for (const rid of result.pendingRequesterIds) {
      this.emitter.emitToUser(rid, 'join:declined', {
        group_id: groupId,
        status: 'EXPIRED',
      });
    }

    if (result.outcome === 'EXPIRED') {
      this.emitter.emitToGroup(groupId, 'group:expired', { group_id: groupId, status: 'EXPIRED' });
      this.emitter.emitToAll('group:updated', { group_id: groupId, status: 'EXPIRED' });
      return { outcome: 'EXPIRED' };
    }

    this.emitter.emitToGroup(groupId, 'group:updated', {
      group_id: groupId,
      status: 'PAYMENT_PENDING',
      payment_deadline: result.paymentDeadline,
    });
    this.emitter.emitToGroup(groupId, 'payment:updated', {
      group_id: groupId,
      status: 'PAYMENT_PENDING',
    });
    this.emitter.emitToAll('group:updated', {
      group_id: groupId,
      status: 'PAYMENT_PENDING',
    });
    return { outcome: 'PAYMENT_PENDING', paymentDeadline: result.paymentDeadline };
  }

  private async transitionExpiredPaymentGroup(groupId: string): Promise<void> {
    const result = await this.db.withTransaction(async (tx) => {
      const group = await tx.queryOne<GroupRecord>(
        `SELECT * FROM groups WHERE id = $1${tx.forUpdate()}`,
        [groupId]
      );
      const now = new Date();
      if (
        !group ||
        group.status !== 'PAYMENT_PENDING' ||
        !group.payment_deadline ||
        new Date(group.payment_deadline).getTime() > now.getTime()
      ) {
        return null;
      }

      // Expire unpaid PENDING payments without creating cancellation fees
      const pendingPayments = await tx.query<PaymentRecord>(
        `SELECT * FROM payments WHERE group_id = $1 AND payment_status = 'PENDING'`,
        [groupId]
      );

      for (const p of pendingPayments) {
        await tx.execute(`UPDATE payments SET payment_status = 'EXPIRED' WHERE id = $1`, [p.id]);
        await tx.execute(
          `UPDATE group_members
           SET membership_status = 'PAYMENT_FAILED', payment_status = 'EXPIRED'
           WHERE group_id = $1 AND user_id = $2`,
          [groupId, p.user_id]
        );
        await this.notifications.create(tx, {
          userId: p.user_id,
          type: 'PAYMENT_EXPIRED',
          title: 'Payment Window Timed Out',
          message: 'Your 5-minute payment window expired without payment. No cancellation fee was charged.',
          metadata: { group_id: groupId },
        });
      }

      const paidMembers = await tx.query<GroupMemberRecord>(
        `SELECT * FROM group_members
         WHERE group_id = $1 AND membership_status = 'ACTIVE' AND payment_status = 'PAID'`,
        [groupId]
      );

      if (paidMembers.length >= 2) {
        const res = await this.orders.createConfirmedOrdersInTx(tx, groupId);
        return {
          outcome: 'CONFIRMED' as const,
          orders: res.orders,
          refundedUserIds: [] as string[],
        };
      }

      const refundedUserIds = await this.payments.refundGroupPaidMembersInTx(
        tx,
        groupId,
        'Group cancelled because fewer than 2 members completed payment within 5 minutes.'
      );

      return {
        outcome: 'CANCELLED' as const,
        orders: [],
        refundedUserIds,
      };
    });

    if (!result) return;

    if (result.outcome === 'CONFIRMED') {
      this.orders.emitOrderConfirmations(groupId, result.orders);
    } else {
      this.emitter.emitToGroup(groupId, 'group:updated', {
        group_id: groupId,
        status: 'CANCELLED',
      });
      for (const uid of result.refundedUserIds) {
        this.emitter.emitToUser(uid, 'payment:updated', {
          group_id: groupId,
          user_id: uid,
          payment_status: 'REFUNDED',
        });
      }
    }
  }

  private async advanceOrderStageInTx(
    tx: Parameters<Parameters<DbClient['withTransaction']>[0]>[0],
    ord: {
      id: string;
      user_id: string;
      group_id: string | null;
      status: string;
      created_at: string;
      package_id: string | null;
      token: string | null;
      packed_at: string | null;
      delivered_at: string | null;
    },
    now: Date,
    nowIso: string
  ): Promise<{ orderId: string; userId: string; status: string } | null> {
    const elapsedMs = now.getTime() - new Date(ord.created_at).getTime();
    const tokenLabel = ord.token ?? `#${ord.id.slice(0, 6)}`;

    const notifyOnce = async (
      type: string,
      title: string,
      message: string,
      orderStatus: string
    ) => {
      const existing = await tx.queryOne<{ id: string }>(
        `SELECT id FROM notifications WHERE user_id = $1 AND type = $2 AND CAST(metadata AS TEXT) LIKE $3`,
        [ord.user_id, type, `%${ord.id}%`]
      );
      if (existing) return;
      await this.notifications.create(tx, {
        userId: ord.user_id,
        type,
        title,
        message,
        metadata: {
          group_id: ord.group_id,
          order_id: ord.id,
          package_token: ord.token,
          order_status: orderStatus,
        },
      });
    };

    if (elapsedMs >= 30_000 && ord.status !== 'DELIVERED') {
      await tx.execute(`UPDATE orders SET status = 'DELIVERED' WHERE id = $1`, [ord.id]);
      if (ord.package_id) {
        await tx.execute(
          `UPDATE packages
           SET packing_status = 'PACKED',
               delivery_status = 'DELIVERED',
               packed_at = $1,
               delivered_at = $2
           WHERE id = $3`,
          [ord.packed_at ?? nowIso, ord.delivered_at ?? nowIso, ord.package_id]
        );
      }
      await tx.execute(
        `UPDATE delivery_otps SET verified_at = $1 WHERE order_id = $2 AND verified_at IS NULL`,
        [nowIso, ord.id]
      );
      await notifyOnce(
        'DELIVERY_COMPLETED',
        'Delivered',
        `Your order (${tokenLabel}) has been delivered! You can place a new order anytime.`,
        'DELIVERED'
      );
      return { orderId: ord.id, userId: ord.user_id, status: 'DELIVERED' };
    }

    if (
      elapsedMs >= 15_000 &&
      (ord.status === 'CONFIRMED' || ord.status === 'PACKING' || ord.status === 'PACKED')
    ) {
      await tx.execute(`UPDATE orders SET status = 'OUT_FOR_DELIVERY' WHERE id = $1`, [ord.id]);
      if (ord.package_id) {
        await tx.execute(
          `UPDATE packages
           SET packing_status = 'PACKED',
               delivery_status = 'OUT_FOR_DELIVERY',
               packed_at = $1
           WHERE id = $2`,
          [ord.packed_at ?? nowIso, ord.package_id]
        );
      }
      await notifyOnce(
        'ORDER_OUT_FOR_DELIVERY',
        'Out for Delivery',
        `Your order (${tokenLabel}) is out for delivery to your address.`,
        'OUT_FOR_DELIVERY'
      );
      return { orderId: ord.id, userId: ord.user_id, status: 'OUT_FOR_DELIVERY' };
    }

    if (elapsedMs >= 5_000 && ord.status === 'CONFIRMED') {
      await tx.execute(`UPDATE orders SET status = 'PACKING' WHERE id = $1`, [ord.id]);
      if (ord.package_id) {
        await tx.execute(
          `UPDATE packages SET packing_status = 'PACKING' WHERE id = $1`,
          [ord.package_id]
        );
      }
      await notifyOnce(
        'ORDER_PREPARING',
        'Preparing Your Order',
        `Your order (${tokenLabel}) is now being prepared and packed.`,
        'PACKING'
      );
      return { orderId: ord.id, userId: ord.user_id, status: 'PACKING' };
    }

    return null;
  }

  private async advanceIndividualSimulatedDeliveries(): Promise<void> {
    const dueOrders = await this.db.query<{ id: string }>(
      `SELECT id FROM orders
       WHERE group_id IS NULL
         AND status IN ('CONFIRMED', 'PACKING', 'PACKED', 'OUT_FOR_DELIVERY')`
    );

    for (const row of dueOrders) {
      const update = await this.db.withTransaction(async (tx) => {
        const ord = await tx.queryOne<{
          id: string;
          user_id: string;
          group_id: string | null;
          status: string;
          created_at: string;
          package_id: string | null;
          token: string | null;
          packed_at: string | null;
          delivered_at: string | null;
        }>(
          `SELECT o.id, o.user_id, o.group_id, o.status, o.created_at,
                  p.id as package_id, p.token, p.packed_at, p.delivered_at
           FROM orders o
           LEFT JOIN packages p ON p.order_id = o.id
           WHERE o.id = $1${tx.isPostgres ? ' FOR UPDATE OF o' : tx.forUpdate()}`,
          [row.id]
        );
        if (!ord || ord.status === 'DELIVERED' || ord.status === 'CANCELLED') return null;
        const now = new Date();
        return this.advanceOrderStageInTx(tx, ord, now, now.toISOString());
      });

      if (update) {
        this.emitter.emitToUser(update.userId, 'delivery:updated', {
          group_id: null,
          order_id: update.orderId,
          status: update.status,
        });
        if (update.status === 'DELIVERED') {
          this.emitter.emitToUser(update.userId, 'delivery:completed', {
            group_id: null,
            order_id: update.orderId,
            status: 'DELIVERED',
          });
        }
      }
    }
  }

  private async advanceSimulatedDeliveries(groupId: string): Promise<void> {
    const result = await this.db.withTransaction(async (tx) => {
      const group = await tx.queryOne<GroupRecord>(
        `SELECT * FROM groups WHERE id = $1${tx.forUpdate()}`,
        [groupId]
      );
      if (!group || group.status !== 'CONFIRMED') {
        return null;
      }

      const orders = await tx.query<{
        id: string;
        user_id: string;
        group_id: string | null;
        status: string;
        created_at: string;
        package_id: string | null;
        token: string | null;
        packed_at: string | null;
        delivered_at: string | null;
      }>(
        `SELECT o.id, o.user_id, o.group_id, o.status, o.created_at,
                p.id as package_id, p.token, p.packed_at, p.delivered_at
         FROM orders o
         LEFT JOIN packages p ON p.order_id = o.id
         WHERE o.group_id = $1 AND o.status <> 'CANCELLED'`,
        [groupId]
      );

      if (orders.length === 0) return null;

      const now = new Date();
      const nowIso = now.toISOString();
      const updates: Array<{ orderId: string; userId: string; status: string }> = [];

      for (const ord of orders) {
        const u = await this.advanceOrderStageInTx(tx, ord, now, nowIso);
        if (u) updates.push(u);
      }

      // Check if all active orders in this group are now DELIVERED
      const refreshedOrders = await tx.query<{ status: string; user_id: string }>(
        `SELECT status, user_id FROM orders WHERE group_id = $1 AND status <> 'CANCELLED'`,
        [groupId]
      );
      const allDelivered =
        refreshedOrders.length > 0 && refreshedOrders.every((o) => o.status === 'DELIVERED');

      if (allDelivered) {
        await tx.execute(`UPDATE groups SET status = 'COMPLETED' WHERE id = $1`, [groupId]);
      }

      if (updates.length === 0 && !allDelivered) {
        return null;
      }

      return { updates, allDelivered };
    });

    if (!result) return;

    for (const u of result.updates) {
      this.emitter.emitToUser(u.userId, 'delivery:updated', {
        group_id: groupId,
        order_id: u.orderId,
        status: u.status,
      });
    }
    this.emitter.emitToGroup(groupId, 'delivery:updated', { group_id: groupId });

    if (result.allDelivered) {
      this.emitter.emitToGroup(groupId, 'delivery:completed', {
        group_id: groupId,
        status: 'COMPLETED',
      });
      this.emitter.emitToGroup(groupId, 'group:updated', {
        group_id: groupId,
        status: 'COMPLETED',
      });
      this.emitter.emitToGroup(groupId, 'chat:closed', {
        group_id: groupId,
        reason: 'All group deliveries have been completed.',
      });
    }
  }
}
