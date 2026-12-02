import { Router } from 'express';
import { z } from 'zod';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { ExpiryWorker } from '../services/expiryWorker.js';
import { OrderService } from '../services/orderService.js';
import { asyncHandler } from './asyncHandler.js';

const confirmSchema = z.object({
  group_id: z.string().min(1),
});

const individualOrderSchema = z.object({
  simulate_outcome: z.enum(['SUCCESS', 'FAILED']).default('SUCCESS'),
});

export function createOrderRoutes(
  orderService: OrderService,
  expiryWorker: ExpiryWorker,
  requireAuth: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();
  const payLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 25, keyPrefix: 'ind-pay' });

  router.post(
    '/orders/individual',
    requireAuth,
    payLimiter,
    asyncHandler(async (req, res) => {
      const input = individualOrderSchema.parse(req.body ?? {});
      const result = await orderService.placeIndividualOrder(req.user!.id, input);
      res.status(result.payment_status === 'PAID' ? 201 : 200).json(result);
    })
  );

  router.post(
    '/orders/confirm',
    requireAuth,
    asyncHandler(async (req, res) => {
      const input = confirmSchema.parse(req.body);
      const orders = await orderService.confirmGroupOrderManually(req.user!.id, input.group_id);
      res.status(201).json({ orders });
    })
  );

  router.get(
    '/orders',
    requireAuth,
    asyncHandler(async (req, res) => {
      await expiryWorker.processDueTransitions();
      const orders = await orderService.getOrdersForUser(req.user!.id);
      res.json({ orders });
    })
  );

  router.get(
    '/orders/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      await expiryWorker.processDueTransitions();
      const order = await orderService.getOrderById(req.user!.id, String(req.params.id));
      res.json({ order });
    })
  );

  return router;
}
