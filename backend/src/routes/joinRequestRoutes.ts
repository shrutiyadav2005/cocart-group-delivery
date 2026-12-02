import { Router } from 'express';
import { GroupService } from '../services/groupService.js';
import { asyncHandler } from './asyncHandler.js';

export function createJoinRequestRoutes(
  groupService: GroupService,
  requireAuth: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();

  router.get(
    '/groups/:id/requests',
    requireAuth,
    asyncHandler(async (req, res) => {
      const requests = await groupService.getGroupJoinRequests(
        req.user!.id,
        String(req.params.id)
      );
      res.json({ requests });
    })
  );

  router.patch(
    '/join-requests/:id/approve',
    requireAuth,
    asyncHandler(async (req, res) => {
      const group = await groupService.approveJoinRequest(
        req.user!.id,
        String(req.params.id)
      );
      res.json({ group });
    })
  );

  router.patch(
    '/join-requests/:id/decline',
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await groupService.declineJoinRequest(
        req.user!.id,
        String(req.params.id)
      );
      res.json(result);
    })
  );

  return router;
}
