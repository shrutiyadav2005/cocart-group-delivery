import { Router } from 'express';
import { z } from 'zod';
import { GroupService } from '../services/groupService.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { asyncHandler } from './asyncHandler.js';

const createGroupSchema = z.object({
  title: z.string().max(100).optional(),
  address_line: z.string().min(4).max(300).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  search_radius: z.number().int().min(100).max(500).optional(),
  selected_duration_minutes: z.union([z.literal(10), z.literal(20), z.literal(30)]),
});

export function createGroupRoutes(
  groupService: GroupService,
  requireAuth: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();
  const joinLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30, keyPrefix: 'join' });

  router.post(
    '/groups',
    requireAuth,
    asyncHandler(async (req, res) => {
      const input = createGroupSchema.parse(req.body);
      const group = await groupService.createGroup(req.user!.id, input);
      res.status(201).json({ group });
    })
  );

  router.get(
    '/groups/nearby',
    requireAuth,
    asyncHandler(async (req, res) => {
      const radius = req.query.radius ? Number(req.query.radius) : undefined;
      const latitude = req.query.latitude ? Number(req.query.latitude) : undefined;
      const longitude = req.query.longitude ? Number(req.query.longitude) : undefined;

      const data = await groupService.getNearbyGroups(req.user!.id, {
        radius: Number.isFinite(radius) ? radius : undefined,
        latitude: Number.isFinite(latitude) ? latitude : undefined,
        longitude: Number.isFinite(longitude) ? longitude : undefined,
      });
      res.json(data);
    })
  );

  router.get(
    '/groups/my-active',
    requireAuth,
    asyncHandler(async (req, res) => {
      const group = await groupService.getMyActiveGroup(req.user!.id);
      res.json({ group });
    })
  );

  router.get(
    '/groups/history',
    requireAuth,
    asyncHandler(async (req, res) => {
      const groups = await groupService.getMyGroupHistory(req.user!.id);
      res.json({ groups });
    })
  );

  router.get(
    '/groups/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const group = await groupService.getGroupById(req.user!.id, String(req.params.id));
      res.json({ group });
    })
  );

  router.post(
    '/groups/:id/join-request',
    requireAuth,
    joinLimiter,
    asyncHandler(async (req, res) => {
      const request = await groupService.requestToJoin(req.user!.id, String(req.params.id));
      res.status(201).json({ request });
    })
  );

  router.post(
    '/groups/:id/leave',
    requireAuth,
    asyncHandler(async (req, res) => {
      const result = await groupService.leaveGroup(req.user!.id, String(req.params.id));
      res.json(result);
    })
  );

  router.post(
    '/groups/:id/close-joining',
    requireAuth,
    asyncHandler(async (req, res) => {
      const group = await groupService.closeJoiningEarly(req.user!.id, String(req.params.id));
      res.json({ group });
    })
  );

  return router;
}
