import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../middleware/roles.js';
import { PackagingService } from '../services/packagingService.js';
import { asyncHandler } from './asyncHandler.js';

const assignTokenSchema = z.object({
  order_id: z.string().min(1),
  token: z.string().min(3).max(12).optional(),
});

export function createAdminRoutes(
  packagingService: PackagingService,
  requireAuth: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();

  router.get(
    '/admin/group-orders',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (_req, res) => {
      const groups = await packagingService.listGroupOrders();
      res.json({ groups });
    })
  );

  router.post(
    '/admin/packages/assign-token',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const input = assignTokenSchema.parse(req.body);
      const result = await packagingService.assignOrRegenerateToken(
        input.order_id,
        input.token
      );
      res.json(result);
    })
  );

  router.patch(
    '/admin/packages/:id/packed',
    requireAuth,
    requireRole('admin'),
    asyncHandler(async (req, res) => {
      const result = await packagingService.markPacked(String(req.params.id));
      res.json(result);
    })
  );

  return router;
}
