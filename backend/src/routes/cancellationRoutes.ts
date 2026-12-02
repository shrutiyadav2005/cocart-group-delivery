import { Router } from 'express';
import { z } from 'zod';
import { CancellationService } from '../services/cancellationService.js';
import { asyncHandler } from './asyncHandler.js';

const collectSchema = z.object({
  simulate_success: z.boolean().default(true),
});

export function createCancellationRoutes(
  cancellationService: CancellationService,
  requireAuth: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();

  router.get(
    '/cancellation-fees',
    requireAuth,
    asyncHandler(async (req, res) => {
      const data = await cancellationService.getFeesForUser(req.user!.id);
      res.json(data);
    })
  );

  router.post(
    '/cancellation-fees/collect',
    requireAuth,
    asyncHandler(async (req, res) => {
      const input = collectSchema.parse(req.body ?? {});
      const data = await cancellationService.collectPendingFees(
        req.user!.id,
        input.simulate_success
      );
      res.json(data);
    })
  );

  return router;
}
