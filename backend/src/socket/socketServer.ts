import { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { DbClient } from '../db/dbClient.js';
import { AuthUser, verifyAuthToken } from '../middleware/auth.js';
import { createCorsOriginValidator } from '../config/env.js';

export interface RealtimeEmitter {
  emitToUser(userId: string, event: string, payload: unknown): void;
  emitToGroup(groupId: string, event: string, payload: unknown): void;
  emitToAll(event: string, payload: unknown): void;
  emitToRole(role: 'admin' | 'delivery_partner', event: string, payload: unknown): void;
}

export class NoopRealtimeEmitter implements RealtimeEmitter {
  emitToUser(): void {}
  emitToGroup(): void {}
  emitToAll(): void {}
  emitToRole(): void {}
}

export class SocketRealtimeEmitter implements RealtimeEmitter {
  constructor(private readonly io: SocketIOServer) {}

  emitToUser(userId: string, event: string, payload: unknown): void {
    this.io.to(`user:${userId}`).emit(event, payload);
  }

  emitToGroup(groupId: string, event: string, payload: unknown): void {
    this.io.to(`group:${groupId}`).emit(event, payload);
  }

  emitToAll(event: string, payload: unknown): void {
    this.io.emit(event, payload);
  }

  emitToRole(role: 'admin' | 'delivery_partner', event: string, payload: unknown): void {
    this.io.to(`role:${role}`).emit(event, payload);
  }
}

export function attachSocketServer(
  httpServer: HttpServer,
  db: DbClient
): { io: SocketIOServer; emitter: SocketRealtimeEmitter } {
  const isOriginAllowed = createCorsOriginValidator();

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        callback(null, isOriginAllowed(origin));
      },
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const authToken =
        (socket.handshake.auth?.token as string | undefined) ||
        (typeof socket.handshake.headers.authorization === 'string' &&
        socket.handshake.headers.authorization.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.slice(7)
          : '');

      if (!authToken) {
        return next(new Error('Unauthorized: missing socket token'));
      }

      const user = await verifyAuthToken(db, authToken);
      socket.data.user = user;
      next();
    } catch {
      next(new Error('Unauthorized: invalid socket token'));
    }
  });

  io.on('connection', async (socket: Socket) => {
    const user = socket.data.user as AuthUser;
    await socket.join(`user:${user.id}`);

    if (user.role === 'admin' || user.role === 'delivery_partner') {
      await socket.join(`role:${user.role}`);
    }

    // Automatically join rooms for groups where user is currently an active approved member
    const activeMemberships = await db.query<{ group_id: string }>(
      `SELECT group_id FROM group_members
       WHERE user_id = $1 AND membership_status = 'ACTIVE'`,
      [user.id]
    );
    for (const row of activeMemberships) {
      await socket.join(`group:${row.group_id}`);
    }

    // Allow approved group member to explicitly join a group room (never unauthorized users)
    socket.on(
      'group:join-room',
      async (groupId: string, ack?: (res: { ok: boolean; error?: string }) => void) => {
        if (!groupId || typeof groupId !== 'string') {
          ack?.({ ok: false, error: 'Invalid groupId' });
          return;
        }
        const member = await db.queryOne<{ id: string }>(
          `SELECT id FROM group_members
           WHERE group_id = $1 AND user_id = $2 AND membership_status = 'ACTIVE'`,
          [groupId, user.id]
        );
        if (!member) {
          ack?.({ ok: false, error: 'Forbidden: only approved group members can join this room' });
          return;
        }
        await socket.join(`group:${groupId}`);
        ack?.({ ok: true });
      }
    );

    socket.on('group:leave-room', async (groupId: string) => {
      if (groupId && typeof groupId === 'string') {
        await socket.leave(`group:${groupId}`);
      }
    });
  });

  return {
    io,
    emitter: new SocketRealtimeEmitter(io),
  };
}
