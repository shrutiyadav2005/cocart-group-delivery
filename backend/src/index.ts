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
  let dbReady = false;
  let shuttingDown = false;
  let retryTimer: NodeJS.Timeout | null = null;
  let inFlightInit: Promise<boolean> | null = null;

  const emitterProxy = new MutableRealtimeEmitter();
  const attemptDbInit = async (): Promise<boolean> => {
    if (dbReady) return true;
    if (inFlightInit) return inFlightInit;

    inFlightInit = (async () => {
      try {
        await db.init();
        if (env.NODE_ENV !== 'test') {
          await seedDemoAccountsIfEmpty(db);
        }
        dbReady = true;
        console.log(`[CoCart DB] Ready (mode: ${db.mode})`);
        return true;
      } catch (err) {
        console.error('[CoCart DB Init Error]', err);
        return false;
      } finally {
        inFlightInit = null;
      }
    })();

    return inFlightInit;
  };

  const waitForDb = async (): Promise<boolean> => {
    if (dbReady) return true;
    const timeoutPromise = new Promise<boolean>((resolve) => {
      setTimeout(() => resolve(false), 15_000);
    });
    return Promise.race([attemptDbInit(), timeoutPromise]);
  };

  const { app, expiryWorker } = createApp({
    db,
    emitter: emitterProxy,
    isDbReady: () => dbReady,
    waitForDb,
  });

  const httpServer = http.createServer(app);
  const { emitter } = attachSocketServer(httpServer, db);
  emitterProxy.setTarget(emitter);

  // Open the HTTP port immediately so Render health checks succeed during cold starts
  httpServer.listen(env.PORT, () => {
    console.log(
      `[CoCart API] Listening on http://localhost:${env.PORT} (mode: ${db.mode})`
    );
  });

  const initWithRetry = async (attempt = 0): Promise<void> => {
    if (shuttingDown || dbReady) return;
    const ok = await attemptDbInit();
    if (ok) {
      expiryWorker.start(5000);
      return;
    }
    const delayMs = Math.min(2000 * Math.pow(1.5, attempt), 10_000);
    retryTimer = setTimeout(() => {
      void initWithRetry(attempt + 1);
    }, delayMs);
    retryTimer.unref?.();
  };

  void initWithRetry();

  const shutdown = async () => {
    shuttingDown = true;
    if (retryTimer) clearTimeout(retryTimer);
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
