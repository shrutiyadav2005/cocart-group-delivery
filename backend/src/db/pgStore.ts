import pg from 'pg';
import { DbClient, SqlRunner } from './dbClient.js';
import { SEED_PRODUCTS } from './seed.js';

// Parse PostgreSQL NUMERIC (OID 1700) directly into JS numbers
pg.types.setTypeParser(1700, (val: string) => parseFloat(val));

class PgRunner implements SqlRunner {
  public readonly isPostgres = true;

  constructor(private readonly client: pg.Pool | pg.PoolClient) {}

  forUpdate(): string {
    return ' FOR UPDATE';
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.client.query(sql, params);
    return res.rows as T[];
  }

  async queryOne<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T | null> {
    const res = await this.client.query(sql, params);
    return (res.rows[0] as T | undefined) ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<{ rowCount: number }> {
    const res = await this.client.query(sql, params);
    return { rowCount: res.rowCount ?? 0 };
  }
}

export class PgStore implements DbClient {
  public readonly isPostgres = true;
  public readonly mode = 'supabase-postgres' as const;
  private pool: pg.Pool;
  private runner: PgRunner;

  constructor(databaseUrl: string) {
    this.pool = new pg.Pool({
      connectionString: databaseUrl,
      ssl: databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1')
        ? undefined
        : { rejectUnauthorized: false },
      max: 15,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
    });
    this.pool.on('error', (err) => {
      console.error('[CoCart PG Pool Error]', err.message);
    });
    this.runner = new PgRunner(this.pool);
  }

  forUpdate(): string {
    return ' FOR UPDATE';
  }

  async init(): Promise<void> {
    // Skip redundant seed queries on fast restarts if products already exist
    const countRow = await this.queryOne<{ cnt: string | number }>(
      'SELECT COUNT(*) as cnt FROM products'
    );
    if (countRow && Number(countRow.cnt) > 0) {
      return;
    }

    // Ensure products are seeded if migrations were run without seed SQL
    const now = new Date().toISOString();
    for (const p of SEED_PRODUCTS) {
      await this.execute(
        `INSERT INTO products (id, name, description, category, price, image_url, unit, available, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO NOTHING`,
        [p.id, p.name, p.description, p.category, p.price, p.image_url, p.unit, p.available, now]
      );
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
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
    const client = await this.pool.connect();
    const txRunner = new PgRunner(client);
    try {
      await client.query('BEGIN');
      const result = await fn(txRunner);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback errors
      }
      throw err;
    } finally {
      client.release();
    }
  }
}
