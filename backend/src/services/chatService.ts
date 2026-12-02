import crypto from 'node:crypto';
import { DbClient } from '../db/dbClient.js';
import { GroupMemberRecord, GroupRecord, MessageRecord } from '../db/types.js';
import { AppError } from '../middleware/errorHandler.js';
import { RealtimeEmitter } from '../socket/socketServer.js';
import { sanitizeText } from '../utils/sanitize.js';

export class ChatService {
  constructor(
    private readonly db: DbClient,
    private readonly emitter: RealtimeEmitter
  ) {}

  private async verifyMemberAccess(userId: string, groupId: string) {
    const group = await this.db.queryOne<GroupRecord>('SELECT * FROM groups WHERE id = $1', [
      groupId,
    ]);
    if (!group) {
      throw new AppError(404, 'Group not found', 'NOT_FOUND');
    }

    const member = await this.db.queryOne<GroupMemberRecord>(
      `SELECT * FROM group_members
       WHERE group_id = $1 AND user_id = $2 AND membership_status = 'ACTIVE'`,
      [groupId, userId]
    );
    if (!member) {
      throw new AppError(
        403,
        'Only approved group members can access group chat',
        'CHAT_FORBIDDEN'
      );
    }

    return group;
  }

  async getMessages(userId: string, groupId: string) {
    const group = await this.verifyMemberAccess(userId, groupId);

    if (group.status === 'OPEN') {
      return {
        group_id: groupId,
        group_status: group.status,
        chat_active: false,
        can_send: false,
        closed_reason: 'Group chat activates once the joining timer closes and payment begins.',
        messages: [],
      };
    }

    const messages = await this.db.query<MessageRecord & { sender_name: string }>(
      `SELECT m.*, u.full_name as sender_name
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.group_id = $1
       ORDER BY m.created_at ASC`,
      [groupId]
    );

    const canSend = group.status === 'PAYMENT_PENDING' || group.status === 'CONFIRMED';
    const isCompleted = group.status === 'COMPLETED';

    return {
      group_id: groupId,
      group_status: group.status,
      chat_active: true,
      can_send: canSend,
      is_read_only: !canSend,
      closed_reason: isCompleted
        ? 'All group deliveries are completed. Group chat is now closed and read-only.'
        : !canSend
          ? `Group chat is closed (${group.status}).`
          : null,
      messages,
    };
  }

  async sendMessage(userId: string, groupId: string, rawMessage: string) {
    const group = await this.verifyMemberAccess(userId, groupId);

    if (group.status === 'OPEN') {
      throw new AppError(
        400,
        'Group chat activates once the payment stage begins',
        'CHAT_NOT_STARTED'
      );
    }

    if (group.status === 'COMPLETED' || group.status === 'EXPIRED' || group.status === 'CANCELLED') {
      throw new AppError(
        403,
        'Group chat has been closed because the group delivery is finished or cancelled',
        'CHAT_CLOSED'
      );
    }

    const cleanMessage = sanitizeText(rawMessage, 1000);
    if (!cleanMessage) {
      throw new AppError(400, 'Message cannot be empty', 'EMPTY_MESSAGE');
    }

    const sender = await this.db.queryOne<{ full_name: string }>(
      'SELECT full_name FROM users WHERE id = $1',
      [userId]
    );

    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();

    await this.db.execute(
      `INSERT INTO messages (id, group_id, sender_id, message, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, groupId, userId, cleanMessage, nowIso]
    );

    const payload = {
      id,
      group_id: groupId,
      sender_id: userId,
      sender_name: sender?.full_name ?? 'Member',
      message: cleanMessage,
      created_at: nowIso,
    };

    this.emitter.emitToGroup(groupId, 'chat:message', payload);
    return payload;
  }
}
