import { createRequire } from 'node:module';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DbClient, SqlRunner } from './dbClient.js';
import { SEED_PRODUCTS } from './seed.js';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: typeof DatabaseSyncType };

const SQLITE_SCHEMA_SQL = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin', 'delivery_partner')),
  password_hash TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS addresses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  address_line TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_addresses_user_id ON addresses(user_id);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  price REAL NOT NULL,
  image_url TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '1 unit',
  available INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);

CREATE TABLE IF NOT EXISTS carts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CONVERTED', 'ABANDONED')),
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_carts_one_active_per_user
  ON carts(user_id) WHERE status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS cart_items (
  id TEXT PRIMARY KEY,
  cart_id TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price REAL NOT NULL CHECK (unit_price >= 0),
  UNIQUE (cart_id, product_id)
);
CREATE INDEX IF NOT EXISTS idx_cart_items_cart_id ON cart_items(cart_id);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN (
    'OPEN', 'EXPIRED', 'PAYMENT_PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED'
  )),
  selected_duration_minutes INTEGER NOT NULL CHECK (selected_duration_minutes IN (10, 20, 30)),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  payment_deadline TEXT,
  search_radius INTEGER NOT NULL DEFAULT 100 CHECK (search_radius >= 100 AND search_radius <= 500),
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  creator_address_line TEXT
);
CREATE INDEX IF NOT EXISTS idx_groups_status_expires_at ON groups(status, expires_at);

CREATE TABLE IF NOT EXISTS group_members (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  membership_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (membership_status IN (
    'ACTIVE', 'LEFT', 'CANCELLED_BY_USER', 'PAYMENT_FAILED', 'EXPIRED'
  )),
  joined_at TEXT NOT NULL,
  individual_cart_value REAL NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (payment_status IN (
    'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDED'
  )),
  cancellation_status TEXT NOT NULL DEFAULT 'NONE' CHECK (cancellation_status IN (
    'NONE', 'LEFT_FREE', 'FEE_PENDING', 'FEE_PAID'
  )),
  UNIQUE (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_group_members_group_id ON group_members(group_id);
CREATE INDEX IF NOT EXISTS idx_group_members_user_id ON group_members(user_id);

CREATE TABLE IF NOT EXISTS join_requests (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN (
    'PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CANCELLED'
  )),
  requester_cart_value REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_join_requests_one_pending
  ON join_requests(group_id, requester_id) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS idx_join_requests_group_id ON join_requests(group_id);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_subtotal REAL NOT NULL DEFAULT 0,
  shared_charge_share REAL NOT NULL DEFAULT 0,
  cancellation_fee_amount REAL NOT NULL DEFAULT 0,
  amount REAL NOT NULL CHECK (amount >= 0),
  payment_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (payment_status IN (
    'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDED'
  )),
  payment_reference TEXT,
  idempotency_key TEXT UNIQUE,
  created_at TEXT NOT NULL,
  paid_at TEXT,
  UNIQUE (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_payments_group_id ON payments(group_id);

CREATE TABLE IF NOT EXISTS shared_charges (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  charge_type TEXT NOT NULL CHECK (charge_type IN ('DELIVERY_FEE', 'HANDLING_CHARGE', 'SURGE_CHARGE')),
  total_amount REAL NOT NULL CHECK (total_amount >= 0),
  description TEXT NOT NULL,
  UNIQUE (group_id, charge_type)
);

CREATE TABLE IF NOT EXISTS cancellation_fees (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  amount REAL NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'WAIVED')),
  created_at TEXT NOT NULL,
  paid_at TEXT,
  payment_reference TEXT,
  UNIQUE (user_id, group_id)
);
CREATE INDEX IF NOT EXISTS idx_cancellation_fees_user_status ON cancellation_fees(user_id, status);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_group_created ON messages(group_id, created_at);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  group_id TEXT REFERENCES groups(id) ON DELETE CASCADE,
  delivery_type TEXT NOT NULL DEFAULT 'GROUP' CHECK (delivery_type IN ('INDIVIDUAL', 'GROUP')),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  address_id TEXT NOT NULL REFERENCES addresses(id) ON DELETE RESTRICT,
  product_subtotal REAL NOT NULL DEFAULT 0,
  shared_charge_share REAL NOT NULL DEFAULT 0,
  cancellation_fee_paid REAL NOT NULL DEFAULT 0,
  individual_total REAL NOT NULL CHECK (individual_total >= 0),
  payment_reference TEXT,
  status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN (
    'CONFIRMED', 'PACKING', 'PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'
  )),
  created_at TEXT NOT NULL,
  UNIQUE (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price REAL NOT NULL CHECK (unit_price >= 0)
);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);

CREATE TABLE IF NOT EXISTS packages (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  packing_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (packing_status IN ('PENDING', 'PACKING', 'PACKED')),
  delivery_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (delivery_status IN ('PENDING', 'OUT_FOR_DELIVERY', 'DELIVERED')),
  packed_at TEXT,
  delivered_at TEXT
);

CREATE TABLE IF NOT EXISTS delivery_otps (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  otp_hash TEXT NOT NULL,
  otp_preview_encrypted TEXT,
  verified_at TEXT,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read, created_at DESC);
`;

function bindParamsForSqlite(sql: string, params: unknown[] = []): { sql: string; values: unknown[] } {
  const values: unknown[] = [];
  const transformed = sql.replace(/\$(\d+)/g, (_match, idxStr: string) => {
    const idx = Number(idxStr) - 1;
    const raw = params[idx];
    if (typeof raw === 'boolean') {
      values.push(raw ? 1 : 0);
    } else if (raw instanceof Date) {
      values.push(raw.toISOString());
    } else if (raw === undefined) {
      values.push(null);
    } else {
      values.push(raw);
    }
    return '?';
  });
  return { sql: transformed, values };
}

function normalizeRow<T = Record<string, unknown>>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (key === 'available' || key === 'is_default' || key === 'is_read') {
      out[key] = Boolean(value);
    } else if (key === 'metadata' && typeof value === 'string') {
      try {
        out[key] = JSON.parse(value);
      } catch {
        out[key] = {};
      }
    } else {
      out[key] = value;
    }
  }
  return out as T;
}

class SqliteRunner implements SqlRunner {
  public readonly isPostgres = false;

  constructor(private readonly db: DatabaseSyncType) {}

  forUpdate(): string {
    return '';
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const bound = bindParamsForSqlite(sql, params);
    const stmt = this.db.prepare(bound.sql);
    const rows = stmt.all(...(bound.values as never[]));
    return rows.map((r: Record<string, unknown>) => normalizeRow<T>(r));
  }

  async queryOne<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T | null> {
    const bound = bindParamsForSqlite(sql, params);
    const stmt = this.db.prepare(bound.sql);
    const row = stmt.get(...(bound.values as never[]));
    return row ? normalizeRow<T>(row) : null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ rowCount: number }> {
    const bound = bindParamsForSqlite(sql, params);
    const stmt = this.db.prepare(bound.sql);
    const res = stmt.run(...(bound.values as never[]));
    return { rowCount: Number(res.changes ?? 0) };
  }
}

export class SqliteStore implements DbClient {
  public readonly isPostgres = false;
  public readonly mode = 'sqlite-simulation' as const;
  private db: DatabaseSyncType;
  private runner: SqliteRunner;
  private txQueue: Promise<void> = Promise.resolve();
  private inTx = false;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      const resolved = path.resolve(dbPath);
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      this.db = new DatabaseSync(resolved);
    } else {
      this.db = new DatabaseSync(':memory:');
    }
    this.runner = new SqliteRunner(this.db);
  }

  forUpdate(): string {
    return '';
  }

  async init(): Promise<void> {
    this.db.exec(SQLITE_SCHEMA_SQL);
    this.migrateOrdersTableIfNeeded();
    const now = new Date().toISOString();
    const insertProduct = this.db.prepare(
      `INSERT INTO products (id, name, description, category, price, image_url, unit, available, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO NOTHING`
    );
    for (const p of SEED_PRODUCTS) {
      insertProduct.run(
        p.id,
        p.name,
        p.description,
        p.category,
        p.price,
        p.image_url,
        p.unit,
        p.available ? 1 : 0,
        now
      );
    }
  }

  private migrateOrdersTableIfNeeded(): void {
    const cols = this.db.prepare('PRAGMA table_info(orders)').all() as Array<{
      name: string;
      notnull: number;
    }>;
    const groupIdCol = cols.find((c) => c.name === 'group_id');
    const hasDeliveryType = cols.some((c) => c.name === 'delivery_type');
    if (groupIdCol && groupIdCol.notnull === 0 && hasDeliveryType) {
      return;
    }

    this.db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN IMMEDIATE;
      CREATE TABLE orders_migrated (
        id TEXT PRIMARY KEY,
        group_id TEXT REFERENCES groups(id) ON DELETE CASCADE,
        delivery_type TEXT NOT NULL DEFAULT 'GROUP' CHECK (delivery_type IN ('INDIVIDUAL', 'GROUP')),
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        address_id TEXT NOT NULL REFERENCES addresses(id) ON DELETE RESTRICT,
        product_subtotal REAL NOT NULL DEFAULT 0,
        shared_charge_share REAL NOT NULL DEFAULT 0,
        cancellation_fee_paid REAL NOT NULL DEFAULT 0,
        individual_total REAL NOT NULL CHECK (individual_total >= 0),
        payment_reference TEXT,
        status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN (
          'CONFIRMED', 'PACKING', 'PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'
        )),
        created_at TEXT NOT NULL,
        UNIQUE (group_id, user_id)
      );
      INSERT INTO orders_migrated (
        id, group_id, delivery_type, user_id, address_id, product_subtotal,
        shared_charge_share, cancellation_fee_paid, individual_total, status, created_at
      )
      SELECT id, group_id, 'GROUP', user_id, address_id, product_subtotal,
             shared_charge_share, cancellation_fee_paid, individual_total, status, created_at
      FROM orders;
      DROP TABLE orders;
      ALTER TABLE orders_migrated RENAME TO orders;
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }

  async close(): Promise<void> {
    this.db.close();
  }

  async query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> {
    return this.runner.query<T>(sql, params);
  }

  async queryOne<T = Record<string, unknown>>(
    sql: string,
    params?: unknown[]
  ): Promise<T | null> {
    return this.runner.queryOne<T>(sql, params);
  }

  async execute(sql: string, params?: unknown[]): Promise<{ rowCount: number }> {
    return this.runner.execute(sql, params);
  }

  async withTransaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
    if (this.inTx) {
      return fn(this.runner);
    }
    const prev = this.txQueue;
    let release!: () => void;
    this.txQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    this.inTx = true;
    try {
      this.db.exec('BEGIN IMMEDIATE');
      const result = await fn(this.runner);
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure if connection wasn't in transaction
      }
      throw err;
    } finally {
      this.inTx = false;
      release();
    }
  }
}
