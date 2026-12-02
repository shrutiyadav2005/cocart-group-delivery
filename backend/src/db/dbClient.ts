export interface SqlRunner {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  execute(sql: string, params?: unknown[]): Promise<{ rowCount: number }>;
  forUpdate(): string;
  isPostgres: boolean;
}

export interface DbClient extends SqlRunner {
  withTransaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T>;
  init(): Promise<void>;
  close(): Promise<void>;
  mode: 'sqlite-simulation' | 'supabase-postgres';
}
