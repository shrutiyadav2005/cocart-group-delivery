import http from 'node:http';
import { env } from './config/env.js';
import { createDb, seedDemoAccountsIfEmpty } from './db/index.js';
import { createApp } from './app.js';
import { attachSocketServer, RealtimeEmitter } from './socket/socketServer.js';

class MutableRealtimeEmitter implements RealtimeEmitter {
  private target: RealtimeEmitter | null = null;

  setTarget(target: RealtimeEmitter): void {
    this.target = target;
  }

  emitToUser(userId: string, event: string, payload: unknown): void {
    this.target?.emitToUser(userId, event, payload);
  }

  emitToGroup(groupId: string, event: string, payload: unknown): void {
    this.target?.emitToGroup(groupId, event, payload);
  }

  emitToAll(event: string, payload: unknown): void {
    this.target?.emitToAll(event, payload);
  }

  emitToRole(role: 'admin' | 'delivery_partner', event: string, payload: unknown): void {
    this.target?.emitToRole(role, event, payload);
  }
}

async function bootstrap() {
  const db = createDb();
  await db.init();

  if (env.NODE_ENV !== 'test') {
    await seedDemoAccountsIfEmpty(db);
  }

  const emitterProxy = new MutableRealtimeEmitter();
  const { app, expiryWorker } = createApp({ db, emitter: emitterProxy });

  const httpServer = http.createServer(app);
  const { emitter } = attachSocketServer(httpServer, db);
  emitterProxy.setTarget(emitter);

  expiryWorker.start(1000);

  httpServer.listen(env.PORT, () => {
    console.log(
      `[CoCart API] Listening on http://localhost:${env.PORT} (mode: ${db.mode})`
    );
  });

  const shutdown = async () => {
    expiryWorker.stop();
    httpServer.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

bootstrap().catch((err) => {
  console.error('[CoCart Fatal Startup Error]', err);
  process.exit(1);
});
