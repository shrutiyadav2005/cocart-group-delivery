import crypto from 'node:crypto';
import { DbClient, SqlRunner } from '../db/dbClient.js';
import { NotificationRecord } from '../db/types.js';
import { RealtimeEmitter } from '../socket/socketServer.js';

export class NotificationService {
  constructor(
    private readonly db: DbClient,
    private readonly emitter: RealtimeEmitter
  ) {}

  async create(
    runner: SqlRunner,
    input: {
      userId: string;
      type: string;
      title: string;
      message: string;
      metadata?: Record<string, unknown>;
    }
  ): Promise<NotificationRecord> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const metadata = input.metadata ?? {};
    const metadataParam = runner.isPostgres ? JSON.stringify(metadata) : JSON.stringify(metadata);

    await runner.execute(
      `INSERT INTO notifications (id, user_id, type, title, message, metadata, is_read, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, input.userId, input.type, input.title, input.message, metadataParam, false, now]
    );

    const record: NotificationRecord = {
      id,
      user_id: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      metadata,
      is_read: false,
      created_at: now,
    };

    this.emitter.emitToUser(input.userId, 'notification:new', record);
    return record;
  }

  async listForUser(userId: string): Promise<NotificationRecord[]> {
    return this.db.query<NotificationRecord>(
      `SELECT id, user_id, type, title, message, metadata, is_read, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 100`,
      [userId]
    );
  }

  async markRead(userId: string, notificationId: string): Promise<void> {
    await this.db.execute(
      'UPDATE notifications SET is_read = $1 WHERE id = $2 AND user_id = $3',
      [true, notificationId, userId]
    );
  }

  async markAllRead(userId: string): Promise<void> {
    await this.db.execute('UPDATE notifications SET is_read = $1 WHERE user_id = $2', [
      true,
      userId,
    ]);
  }
}
