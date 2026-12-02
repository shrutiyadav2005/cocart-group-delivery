import { Router } from 'express';
import { z } from 'zod';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { requireRole } from '../middleware/roles.js';
import { DeliveryService } from '../services/deliveryService.js';
import { asyncHandler } from './asyncHandler.js';

const verifyOtpSchema = z.object({
  otp: z.string().min(4).max(10),
  package_token: z.string().min(2).max(12).optional(),
});

const completeDeliverySchema = z
  .object({
    otp: z.string().min(4).max(10).optional(),
    package_token: z.string().min(2).max(12).optional(),
  })
  .optional();

export function createDeliveryRoutes(
  deliveryService: DeliveryService,
  requireAuth: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();
  const otpLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30, keyPrefix: 'otp' });

  router.get(
    '/delivery/assigned',
    requireAuth,
    requireRole('delivery_partner'),
    asyncHandler(async (_req, res) => {
      const groups = await deliveryService.listAssignedDeliveries();
      res.json({ groups });
    })
  );

  router.post(
    '/delivery/:orderId/verify-otp',
    requireAuth,
    requireRole('delivery_partner'),
    otpLimiter,
    asyncHandler(async (req, res) => {
      const input = verifyOtpSchema.parse(req.body);
      const result = await deliveryService.verifyOtp(
        String(req.params.orderId),
        input.otp,
        input.package_token
      );
      res.json(result);
    })
  );

  router.patch(
    '/delivery/:orderId/complete',
    requireAuth,
    requireRole('delivery_partner'),
    asyncHandler(async (req, res) => {
      const input = completeDeliverySchema.parse(req.body);
      const result = await deliveryService.completeDelivery(String(req.params.orderId), input);
      res.json(result);
    })
  );

  return router;
}
