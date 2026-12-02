import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { DbClient, SqlRunner } from '../db/dbClient.js';
import { CartItemWithProduct, CartRecord, ProductRecord } from '../db/types.js';
import { AppError } from '../middleware/errorHandler.js';
import { RealtimeEmitter } from '../socket/socketServer.js';
import { roundRupees } from '../utils/money.js';

export interface CartResponse {
  cart: CartRecord;
  items: CartItemWithProduct[];
  item_count: number;
  subtotal: number;
  applicable_charges: {
    delivery_fee: number;
    handling_charge: number;
    surge_charge: number;
    total_standard_charges: number;
  };
  pending_cancellation_fee_total: number;
}

export class CartService {
  constructor(
    private readonly db: DbClient,
    private readonly emitter: RealtimeEmitter
  ) {}

  async getOrCreateActiveCart(runner: SqlRunner, userId: string): Promise<CartRecord> {
    const existing = await runner.queryOne<CartRecord>(
      `SELECT id, user_id, status, updated_at FROM carts
       WHERE user_id = $1 AND status = 'ACTIVE'`,
      [userId]
    );
    if (existing) return existing;

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await runner.execute(
      `INSERT INTO carts (id, user_id, status, updated_at) VALUES ($1, $2, 'ACTIVE', $3)`,
      [id, userId, now]
    );
    return { id, user_id: userId, status: 'ACTIVE', updated_at: now };
  }

  async getCartSubtotalInTx(runner: SqlRunner, userId: string): Promise<number> {
    const row = await runner.queryOne<{ subtotal: number }>(
      `SELECT COALESCE(SUM(ci.quantity * p.price), 0) as subtotal
       FROM carts c
       JOIN cart_items ci ON ci.cart_id = c.id
       JOIN products p ON p.id = ci.product_id
       WHERE c.user_id = $1 AND c.status = 'ACTIVE'`,
      [userId]
    );
    return roundRupees(Number(row?.subtotal ?? 0));
  }

  private async syncOpenGroupCartValue(runner: SqlRunner, userId: string): Promise<string[]> {
    const subtotal = await this.getCartSubtotalInTx(runner, userId);
    const openGroups = await runner.query<{ group_id: string }>(
      `SELECT gm.group_id
       FROM group_members gm
       JOIN groups g ON g.id = gm.group_id
       WHERE gm.user_id = $1
         AND gm.membership_status = 'ACTIVE'
         AND g.status = 'OPEN'`,
      [userId]
    );

    for (const og of openGroups) {
      await runner.execute(
        `UPDATE group_members SET individual_cart_value = $1
         WHERE group_id = $2 AND user_id = $3 AND membership_status = 'ACTIVE'`,
        [subtotal, og.group_id, userId]
      );
    }

    // Also update any pending join request cart value
    await runner.execute(
      `UPDATE join_requests SET requester_cart_value = $1, updated_at = $2
       WHERE requester_id = $3 AND status = 'PENDING'`,
      [subtotal, new Date().toISOString(), userId]
    );

    return openGroups.map((g) => g.group_id);
  }

  async getCart(userId: string): Promise<CartResponse> {
    const cart = await this.getOrCreateActiveCart(this.db, userId);

    const rows = await this.db.query<{
      id: string;
      cart_id: string;
      product_id: string;
      quantity: number;
      unit_price: number;
      product_name: string;
      product_image_url: string;
      product_unit: string;
      product_category: string;
    }>(
      `SELECT ci.id, ci.cart_id, ci.product_id, ci.quantity, p.price as unit_price,
              p.name as product_name, p.image_url as product_image_url,
              p.unit as product_unit, p.category as product_category
       FROM cart_items ci
       JOIN products p ON p.id = ci.product_id
       WHERE ci.cart_id = $1
       ORDER BY p.name ASC`,
      [cart.id]
    );

    const items: CartItemWithProduct[] = rows.map((r) => ({
      ...r,
      quantity: Number(r.quantity),
      unit_price: Number(r.unit_price),
      line_total: roundRupees(Number(r.quantity) * Number(r.unit_price)),
    }));

    const item_count = items.reduce((acc, i) => acc + i.quantity, 0);
    const subtotal = roundRupees(items.reduce((acc, i) => acc + i.line_total, 0));

    const pendingFeesRow = await this.db.queryOne<{ total: number }>(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM cancellation_fees WHERE user_id = $1 AND status = 'PENDING'`,
      [userId]
    );

    const deliveryFee = env.DELIVERY_FEE;
    const handlingCharge = env.HANDLING_CHARGE;
    const surgeCharge = env.SURGE_CHARGE;

    return {
      cart,
      items,
      item_count,
      subtotal,
      applicable_charges: {
        delivery_fee: deliveryFee,
        handling_charge: handlingCharge,
        surge_charge: surgeCharge,
        total_standard_charges: roundRupees(deliveryFee + handlingCharge + surgeCharge),
      },
      pending_cancellation_fee_total: roundRupees(Number(pendingFeesRow?.total ?? 0)),
    };
  }

  async addItem(userId: string, productId: string, quantity: number): Promise<CartResponse> {
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 99) {
      throw new AppError(400, 'Quantity must be an integer between 1 and 99', 'INVALID_QUANTITY');
    }

    const affectedGroups = await this.db.withTransaction(async (tx) => {
      const product = await tx.queryOne<ProductRecord>(
        'SELECT id, price, available FROM products WHERE id = $1',
        [productId]
      );
      if (!product || !product.available) {
        throw new AppError(404, 'Product not found or unavailable', 'PRODUCT_UNAVAILABLE');
      }

      const cart = await this.getOrCreateActiveCart(tx, userId);
      const now = new Date().toISOString();

      const existingItem = await tx.queryOne<{ id: string; quantity: number }>(
        'SELECT id, quantity FROM cart_items WHERE cart_id = $1 AND product_id = $2',
        [cart.id, productId]
      );

      if (existingItem) {
        const nextQty = Math.min(99, Number(existingItem.quantity) + quantity);
        await tx.execute(
          'UPDATE cart_items SET quantity = $1, unit_price = $2 WHERE id = $3',
          [nextQty, Number(product.price), existingItem.id]
        );
      } else {
        await tx.execute(
          `INSERT INTO cart_items (id, cart_id, product_id, quantity, unit_price)
           VALUES ($1, $2, $3, $4, $5)`,
          [crypto.randomUUID(), cart.id, productId, quantity, Number(product.price)]
        );
      }

      await tx.execute('UPDATE carts SET updated_at = $1 WHERE id = $2', [now, cart.id]);
      return this.syncOpenGroupCartValue(tx, userId);
    });

    for (const gid of affectedGroups) {
      this.emitter.emitToGroup(gid, 'group:updated', { group_id: gid });
    }

    return this.getCart(userId);
  }

  async updateItemQuantity(
    userId: string,
    cartItemId: string,
    quantity: number
  ): Promise<CartResponse> {
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 99) {
      throw new AppError(400, 'Quantity must be between 0 and 99', 'INVALID_QUANTITY');
    }

    const affectedGroups = await this.db.withTransaction(async (tx) => {
      const cart = await this.getOrCreateActiveCart(tx, userId);
      const item = await tx.queryOne<{ id: string; product_id: string }>(
        'SELECT id, product_id FROM cart_items WHERE id = $1 AND cart_id = $2',
        [cartItemId, cart.id]
      );
      if (!item) {
        throw new AppError(404, 'Cart item not found', 'NOT_FOUND');
      }

      if (quantity === 0) {
        await tx.execute('DELETE FROM cart_items WHERE id = $1', [cartItemId]);
      } else {
        const product = await tx.queryOne<{ price: number }>(
          'SELECT price FROM products WHERE id = $1',
          [item.product_id]
        );
        await tx.execute(
          'UPDATE cart_items SET quantity = $1, unit_price = $2 WHERE id = $3',
          [quantity, Number(product?.price ?? 0), cartItemId]
        );
      }

      await tx.execute('UPDATE carts SET updated_at = $1 WHERE id = $2', [
        new Date().toISOString(),
        cart.id,
      ]);

      return this.syncOpenGroupCartValue(tx, userId);
    });

    for (const gid of affectedGroups) {
      this.emitter.emitToGroup(gid, 'group:updated', { group_id: gid });
    }

    return this.getCart(userId);
  }

  async removeItem(userId: string, cartItemId: string): Promise<CartResponse> {
    return this.updateItemQuantity(userId, cartItemId, 0);
  }
}
