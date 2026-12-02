import { Router } from 'express';
import { z } from 'zod';
import { PaymentService } from '../services/paymentService.js';
import { ExpiryWorker } from '../services/expiryWorker.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { asyncHandler } from './asyncHandler.js';

const simulatePaymentSchema = z.object({
  group_id: z.string().min(1),
  simulate_outcome: z.enum(['SUCCESS', 'FAILED']).default('SUCCESS'),
  idempotency_key: z.string().min(4).max(128).optional(),
});

export function createPaymentRoutes(
  paymentService: PaymentService,
  expiryWorker: ExpiryWorker,
  requireAuth: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();
  const payLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 20, keyPrefix: 'pay' });

  router.get(
    '/groups/:id/payment-summary',
    requireAuth,
    asyncHandler(async (req, res) => {
      const groupId = String(req.params.id);
      await expiryWorker.processDueTransitions(groupId);
      const summary = await paymentService.getPaymentSummary(req.user!.id, groupId);
      res.json(summary);
    })
  );

  router.post(
    '/payments/simulate',
    requireAuth,
    payLimiter,
    asyncHandler(async (req, res) => {
      const input = simulatePaymentSchema.parse(req.body);
      await expiryWorker.processDueTransitions(input.group_id);
      const result = await paymentService.simulatePayment(req.user!.id, input);
      res.json(result);
    })
  );

  router.get(
    '/payments/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const payment = await paymentService.getPaymentById(req.user!.id, String(req.params.id));
      res.json({ payment });
    })
  );

  return router;
}
