import { DbClient } from '../db/dbClient.js';
import { GroupRecord, OrderItemRecord, PackageRecord } from '../db/types.js';
import { AppError } from '../middleware/errorHandler.js';
import { RealtimeEmitter } from '../socket/socketServer.js';
import { generatePackageToken } from '../utils/tokens.js';
import { NotificationService } from './notificationService.js';

export class PackagingService {
  constructor(
    private readonly db: DbClient,
    private readonly emitter: RealtimeEmitter,
    private readonly notifications: NotificationService
  ) {}

  async listGroupOrders() {
    const groups = await this.db.query<GroupRecord & { creator_name: string }>(
      `SELECT g.*, u.full_name as creator_name
       FROM groups g
       JOIN users u ON u.id = g.creator_id
       WHERE g.status IN ('CONFIRMED', 'COMPLETED')
       ORDER BY g.created_at DESC`
    );

    const results = [];
    for (const group of groups) {
      const orders = await this.db.query<{
        id: string;
        user_id: string;
        member_name: string;
        member_phone: string;
        address_line: string;
        individual_total: number;
        status: string;
        created_at: string;
        package_id: string | null;
        token: string | null;
        packing_status: string | null;
        delivery_status: string | null;
        packed_at: string | null;
        delivered_at: string | null;
      }>(
        `SELECT o.id, o.user_id, u.full_name as member_name, u.phone as member_phone,
                a.address_line, o.individual_total, o.status, o.created_at,
                p.id as package_id, p.token, p.packing_status, p.delivery_status,
                p.packed_at, p.delivered_at
         FROM orders o
         JOIN users u ON u.id = o.user_id
         JOIN addresses a ON a.id = o.address_id
         LEFT JOIN packages p ON p.order_id = o.id
         WHERE o.group_id = $1
         ORDER BY o.created_at ASC`,
        [group.id]
      );

      const enrichedOrders = await Promise.all(
        orders.map(async (ord) => {
          const items = await this.db.query<OrderItemRecord>(
            'SELECT * FROM order_items WHERE order_id = $1 ORDER BY product_name ASC',
            [ord.id]
          );
          return { ...ord, items };
        })
      );

      results.push({
        group_id: group.id,
        title: group.title,
        status: group.status,
        creator_name: group.creator_name,
        created_at: group.created_at,
        orders: enrichedOrders,
      });
    }

    return results;
  }

  async assignOrRegenerateToken(orderId: string, customToken?: string) {
    return this.db.withTransaction(async (tx) => {
      const order = await tx.queryOne<{ id: string; user_id: string; group_id: string }>(
        'SELECT id, user_id, group_id FROM orders WHERE id = $1',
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
        throw new AppError(404, 'Package record not found for this order', 'NOT_FOUND');
      }

      const user = await tx.queryOne<{ full_name: string }>(
        'SELECT full_name FROM users WHERE id = $1',
        [order.user_id]
      );

      const existingTokens = await tx.query<{ token: string }>(
        'SELECT token FROM packages WHERE id <> $1',
        [pkg.id]
      );
      const tokenSet = new Set(existingTokens.map((r) => r.token));

      let nextToken: string;
      if (customToken) {
        const clean = customToken.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
        if (clean.length < 3 || clean.length > 12) {
          throw new AppError(400, 'Token must be 3-12 alphanumeric characters', 'INVALID_TOKEN');
        }
        if (tokenSet.has(clean)) {
          throw new AppError(409, 'This package token is already in use', 'TOKEN_EXISTS');
        }
        nextToken = clean;
      } else {
        nextToken = generatePackageToken(user?.full_name ?? 'P', tokenSet);
      }

      await tx.execute('UPDATE packages SET token = $1 WHERE id = $2', [nextToken, pkg.id]);

      return {
        package_id: pkg.id,
        order_id: orderId,
        token: nextToken,
      };
    });
  }

  async markPacked(packageId: string) {
    const result = await this.db.withTransaction(async (tx) => {
      const pkg = await tx.queryOne<PackageRecord>(
        `SELECT * FROM packages WHERE id = $1${tx.forUpdate()}`,
        [packageId]
      );
      if (!pkg) {
        throw new AppError(404, 'Package not found', 'NOT_FOUND');
      }

      const order = await tx.queryOne<{ id: string; user_id: string; group_id: string }>(
        'SELECT id, user_id, group_id FROM orders WHERE id = $1',
        [pkg.order_id]
      );
      if (!order) {
        throw new AppError(404, 'Order not found', 'NOT_FOUND');
      }

      const nowIso = new Date().toISOString();
      await tx.execute(
        `UPDATE packages SET packing_status = 'PACKED', packed_at = $1 WHERE id = $2`,
        [nowIso, pkg.id]
      );
      await tx.execute(
        `UPDATE orders SET status = 'PACKED' WHERE id = $1 AND status IN ('CONFIRMED', 'PACKING')`,
        [order.id]
      );

      await this.notifications.create(tx, {
        userId: order.user_id,
        type: 'PACKAGE_PACKED',
        title: 'Package Sealed & Ready',
        message: `Your individual package (${pkg.token}) has been sealed and is ready for delivery.`,
        metadata: { group_id: order.group_id, order_id: order.id, package_token: pkg.token },
      });

      return {
        package_id: pkg.id,
        order_id: order.id,
        group_id: order.group_id,
        user_id: order.user_id,
        token: pkg.token,
        packing_status: 'PACKED',
        packed_at: nowIso,
      };
    });

    this.emitter.emitToUser(result.user_id, 'package:packed', result);
    this.emitter.emitToGroup(result.group_id, 'package:packed', {
      group_id: result.group_id,
      order_id: result.order_id,
      packing_status: 'PACKED',
    });
    this.emitter.emitToRole('delivery_partner', 'package:packed', result);

    return result;
  }
}
