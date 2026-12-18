import { DbClient } from '../db/dbClient.js';
import {
  DeliveryOtpRecord,
  GroupRecord,
  OrderRecord,
  PackageRecord,
} from '../db/types.js';
import { AppError } from '../middleware/errorHandler.js';
import { RealtimeEmitter } from '../socket/socketServer.js';
import { verifyOtpHash } from '../utils/tokens.js';
import { NotificationService } from './notificationService.js';

export class DeliveryService {
  constructor(
    private readonly db: DbClient,
    private readonly emitter: RealtimeEmitter,
    private readonly notifications: NotificationService
  ) {}

  async listAssignedDeliveries() {
    const groups = await this.db.query<GroupRecord>(
      `SELECT * FROM groups
       WHERE status IN ('CONFIRMED', 'COMPLETED')
       ORDER BY created_at DESC`
    );

    const results = [];
    for (const group of groups) {
      const deliveries = await this.db.query<{
        order_id: string;
        user_id: string;
        member_name: string;
        member_phone: string;
        address_line: string;
        latitude: number;
        longitude: number;
        order_status: string;
        package_id: string;
        package_token: string;
        packing_status: string;
        delivery_status: string;
        delivered_at: string | null;
        otp_verified_at: string | null;
      }>(
        `SELECT o.id as order_id, o.user_id, u.full_name as member_name, u.phone as member_phone,
                a.address_line, a.latitude, a.longitude, o.status as order_status,
                p.id as package_id, p.token as package_token, p.packing_status, p.delivery_status,
                p.delivered_at, d.verified_at as otp_verified_at
         FROM orders o
         JOIN users u ON u.id = o.user_id
         JOIN addresses a ON a.id = o.address_id
         JOIN packages p ON p.order_id = o.id
         LEFT JOIN delivery_otps d ON d.order_id = o.id
         WHERE o.group_id = $1
         ORDER BY o.created_at ASC`,
        [group.id]
      );

      results.push({
        group_id: group.id,
        title: group.title,
        group_status: group.status,
        total_orders: deliveries.length,
        delivered_count: deliveries.filter((d) => d.delivery_status === 'DELIVERED').length,
        awaiting_count: deliveries.filter((d) => d.delivery_status !== 'DELIVERED').length,
        deliveries: deliveries.map((d) => ({
          ...d,
          otp_verified: Boolean(d.otp_verified_at),
        })),
      });
    }

    return results;
  }

  async verifyOtp(orderId: string, otp: string, packageToken?: string) {
    return this.db.withTransaction(async (tx) => {
      const order = await tx.queryOne<OrderRecord>(
        `SELECT * FROM orders WHERE id = $1${tx.forUpdate()}`,
        [orderId]
      );
      if (!order) {
        throw new AppError(404, 'Order not found', 'NOT_FOUND');
      }

      const pkg = await tx.queryOne<PackageRecord>(
        `SELECT * FROM packages WHERE order_id = $1${tx.forUpdate()}`,
        [orderId]
      );
      if (!pkg) {
        throw new AppError(404, 'Package not found for order', 'NOT_FOUND');
      }

      if (packageToken !== undefined && packageToken.trim().toUpperCase() !== pkg.token) {
        throw new AppError(
          400,
          `Package token mismatch. Expected sealed package token ${pkg.token}`,
          'PACKAGE_TOKEN_MISMATCH'
        );
      }

      const otpRow = await tx.queryOne<DeliveryOtpRecord>(
        `SELECT * FROM delivery_otps WHERE order_id = $1${tx.forUpdate()}`,
        [orderId]
      );
      if (!otpRow) {
        throw new AppError(404, 'Delivery OTP record not found', 'OTP_NOT_FOUND');
      }

      if (new Date(otpRow.expires_at).getTime() <= Date.now()) {
        throw new AppError(400, 'Delivery OTP has expired', 'OTP_EXPIRED');
      }

      const valid = verifyOtpHash(otp.trim(), orderId, otpRow.otp_hash);
      if (!valid) {
        throw new AppError(400, 'Incorrect delivery OTP', 'INVALID_OTP');
      }

      const nowIso = new Date().toISOString();
      await tx.execute('UPDATE delivery_otps SET verified_at = $1 WHERE id = $2', [
        nowIso,
        otpRow.id,
      ]);

      return {
        order_id: orderId,
        package_token: pkg.token,
        verified: true,
        verified_at: nowIso,
      };
    });
  }

  async completeDelivery(
    orderId: string,
    input?: { otp?: string; package_token?: string }
  ) {
    const result = await this.db.withTransaction(async (tx) => {
      const order = await tx.queryOne<OrderRecord>(
        `SELECT * FROM orders WHERE id = $1${tx.forUpdate()}`,
        [orderId]
      );
      if (!order) {
        throw new AppError(404, 'Order not found', 'NOT_FOUND');
      }

      const pkg = await tx.queryOne<PackageRecord>(
        `SELECT * FROM packages WHERE order_id = $1${tx.forUpdate()}`,
        [orderId]
      );
      if (!pkg) {
        throw new AppError(404, 'Package not found', 'NOT_FOUND');
      }

      if (
        input?.package_token !== undefined &&
        input.package_token.trim().toUpperCase() !== pkg.token
      ) {
        throw new AppError(
          400,
          'Package token does not match this member order',
          'PACKAGE_TOKEN_MISMATCH'
        );
      }

      const otpRow = await tx.queryOne<DeliveryOtpRecord>(
        `SELECT * FROM delivery_otps WHERE order_id = $1${tx.forUpdate()}`,
        [orderId]
      );
      if (!otpRow) {
        throw new AppError(400, 'Delivery OTP missing for this order', 'OTP_MISSING');
      }

      const nowIso = new Date().toISOString();

      if (!otpRow.verified_at) {
        if (!input?.otp) {
          throw new AppError(
            400,
            'OTP must be verified before completing delivery',
            'OTP_VERIFICATION_REQUIRED'
          );
        }
        const valid = verifyOtpHash(input.otp.trim(), orderId, otpRow.otp_hash);
        if (!valid) {
          throw new AppError(400, 'Incorrect delivery OTP', 'INVALID_OTP');
        }
        await tx.execute('UPDATE delivery_otps SET verified_at = $1 WHERE id = $2', [
          nowIso,
          otpRow.id,
        ]);
      }

      if (pkg.delivery_status !== 'DELIVERED') {
        await tx.execute(
          `UPDATE packages SET delivery_status = 'DELIVERED', delivered_at = $1 WHERE id = $2`,
          [nowIso, pkg.id]
        );
        await tx.execute(`UPDATE orders SET status = 'DELIVERED' WHERE id = $1`, [orderId]);

        const existingNotif = await tx.queryOne<{ id: string }>(
          `SELECT id FROM notifications WHERE user_id = $1 AND type = 'DELIVERY_COMPLETED' AND CAST(metadata AS TEXT) LIKE $2`,
          [order.user_id, `%${orderId}%`]
        );
        if (!existingNotif) {
          await this.notifications.create(tx, {
            userId: order.user_id,
            type: 'DELIVERY_COMPLETED',
            title: 'Delivered',
            message: `Your package (${pkg.token}) has been delivered and verified with your OTP.`,
            metadata: {
              group_id: order.group_id,
              order_id: orderId,
              package_token: pkg.token,
              order_status: 'DELIVERED',
            },
          });
        }
      }

      // Check if ALL active orders in the group are now DELIVERED (when part of a group)
      const groupOrders = order.group_id
        ? await tx.query<{
            id: string;
            user_id: string;
            delivery_status: string;
          }>(
            `SELECT o.id, o.user_id, p.delivery_status
             FROM orders o
             JOIN packages p ON p.order_id = o.id
             WHERE o.group_id = $1 AND o.status <> 'CANCELLED'`,
            [order.group_id]
          )
        : [];

      const allDelivered =
        Boolean(order.group_id) &&
        groupOrders.length > 0 &&
        groupOrders.every((go) => go.delivery_status === 'DELIVERED');

      if (allDelivered && order.group_id) {
        await tx.execute(`UPDATE groups SET status = 'COMPLETED' WHERE id = $1`, [
          order.group_id,
        ]);
      }

      return {
        orderId,
        groupId: order.group_id,
        userId: order.user_id,
        packageToken: pkg.token,
        groupCompleted: allDelivered,
        deliveredCount: groupOrders.filter((g) => g.delivery_status === 'DELIVERED').length,
        totalCount: groupOrders.length,
      };
    });

    this.emitter.emitToUser(result.userId, 'delivery:updated', {
      group_id: result.groupId,
      order_id: result.orderId,
      delivery_status: 'DELIVERED',
    });

    if (result.groupId) {
      this.emitter.emitToGroup(result.groupId, 'delivery:updated', {
        group_id: result.groupId,
        order_id: result.orderId,
        delivered_count: result.deliveredCount,
        total_count: result.totalCount,
      });

      if (result.groupCompleted) {
        this.emitter.emitToGroup(result.groupId, 'delivery:completed', {
          group_id: result.groupId,
          status: 'COMPLETED',
        });
        this.emitter.emitToGroup(result.groupId, 'chat:closed', {
          group_id: result.groupId,
          reason: 'All group deliveries have been completed.',
        });
      }
    }

    return {
      order_id: result.orderId,
      group_id: result.groupId,
      delivery_status: 'DELIVERED',
      group_status: result.groupCompleted ? 'COMPLETED' : 'CONFIRMED',
      group_completed: result.groupCompleted,
    };
  }
}
