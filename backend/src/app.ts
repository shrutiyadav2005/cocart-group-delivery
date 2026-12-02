import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { DbClient } from './db/dbClient.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { NoopRealtimeEmitter, RealtimeEmitter } from './socket/socketServer.js';
import { AuthService } from './services/authService.js';
import { CancellationService } from './services/cancellationService.js';
import { CartService } from './services/cartService.js';
import { ChatService } from './services/chatService.js';
import { DeliveryService } from './services/deliveryService.js';
import { ExpiryWorker } from './services/expiryWorker.js';
import { GroupService } from './services/groupService.js';
import { NotificationService } from './services/notificationService.js';
import { OrderService } from './services/orderService.js';
import { PackagingService } from './services/packagingService.js';
import { PaymentService } from './services/paymentService.js';
import { createAdminRoutes } from './routes/adminRoutes.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createCancellationRoutes } from './routes/cancellationRoutes.js';
import { createCartRoutes } from './routes/cartRoutes.js';
import { createChatRoutes } from './routes/chatRoutes.js';
import { createDeliveryRoutes } from './routes/deliveryRoutes.js';
import { createGroupRoutes } from './routes/groupRoutes.js';
import { createJoinRequestRoutes } from './routes/joinRequestRoutes.js';
import { createOrderRoutes } from './routes/orderRoutes.js';
import { createPaymentRoutes } from './routes/paymentRoutes.js';
import { createProductRoutes } from './routes/productRoutes.js';

export interface AppContext {
  app: express.Express;
  db: DbClient;
  expiryWorker: ExpiryWorker;
  services: {
    authService: AuthService;
    cartService: CartService;
    groupService: GroupService;
    paymentService: PaymentService;
    cancellationService: CancellationService;
    chatService: ChatService;
    orderService: OrderService;
    packagingService: PackagingService;
    deliveryService: DeliveryService;
    notificationService: NotificationService;
  };
}

export function createApp(options: {
  db: DbClient;
  emitter?: RealtimeEmitter;
}): AppContext {
  const { db } = options;
  const emitter = options.emitter ?? new NoopRealtimeEmitter();
  const app = express();

  const allowedOrigins = env.CORS_ORIGIN.split(',').map((s) => s.trim());

  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins.includes('*') ? true : allowedOrigins,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  const requireAuth = createAuthMiddleware(db);

  const notificationService = new NotificationService(db, emitter);
  const authService = new AuthService(db);
  const cartService = new CartService(db, emitter);
  const orderService = new OrderService(db, emitter, notificationService);
  const paymentService = new PaymentService(db, emitter, notificationService, orderService);
  const expiryWorker = new ExpiryWorker(
    db,
    emitter,
    notificationService,
    paymentService,
    orderService
  );
  const groupService = new GroupService(
    db,
    emitter,
    notificationService,
    cartService,
    paymentService,
    orderService,
    expiryWorker
  );
  const cancellationService = new CancellationService(db);
  const chatService = new ChatService(db, emitter);
  const packagingService = new PackagingService(db, emitter, notificationService);
  const deliveryService = new DeliveryService(db, emitter, notificationService);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'cocart-backend',
      mode: db.mode,
      timestamp: new Date().toISOString(),
      charges: paymentService.getConfiguredCharges(),
    });
  });

  app.use('/api', createAuthRoutes(authService, notificationService, requireAuth));
  app.use('/api', createProductRoutes(db));
  app.use('/api', createCartRoutes(cartService, requireAuth));
  app.use('/api', createGroupRoutes(groupService, requireAuth));
  app.use('/api', createJoinRequestRoutes(groupService, requireAuth));
  app.use('/api', createPaymentRoutes(paymentService, expiryWorker, requireAuth));
  app.use('/api', createCancellationRoutes(cancellationService, requireAuth));
  app.use('/api', createChatRoutes(chatService, expiryWorker, requireAuth));
  app.use('/api', createOrderRoutes(orderService, expiryWorker, requireAuth));
  app.use('/api', createAdminRoutes(packagingService, requireAuth));
  app.use('/api', createDeliveryRoutes(deliveryService, requireAuth));

  app.use((_req, res) => {
    res.status(404).json({ error: 'API route not found', code: 'NOT_FOUND' });
  });

  app.use(errorHandler);

  return {
    app,
    db,
    expiryWorker,
    services: {
      authService,
      cartService,
      groupService,
      paymentService,
      cancellationService,
      chatService,
      orderService,
      packagingService,
      deliveryService,
      notificationService,
    },
  };
}
