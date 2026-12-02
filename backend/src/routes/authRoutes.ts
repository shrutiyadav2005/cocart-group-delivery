import { Router } from 'express';
import { z } from 'zod';
import { AuthService } from '../services/authService.js';
import { NotificationService } from '../services/notificationService.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { asyncHandler } from './asyncHandler.js';

const registerSchema = z.object({
  full_name: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(6).max(128),
  phone: z.string().min(8).max(20),
  address_line: z.string().min(4).max(300),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const resetPasswordSchema = z.object({
  email: z.string().email(),
  new_password: z.string().min(6).max(128),
});

const updateProfileSchema = z.object({
  full_name: z.string().min(2).max(120).optional(),
  phone: z.string().min(8).max(20).optional(),
  address_line: z.string().min(4).max(300).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});

const addAddressSchema = z.object({
  address_line: z.string().min(4).max(300),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  is_default: z.boolean().optional(),
});

export function createAuthRoutes(
  authService: AuthService,
  notificationService: NotificationService,
  requireAuth: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();
  const authLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 25, keyPrefix: 'auth' });

  router.post(
    '/auth/register',
    authLimiter,
    asyncHandler(async (req, res) => {
      const input = registerSchema.parse(req.body);
      const data = await authService.register(input);
      res.status(201).json(data);
    })
  );

  router.post(
    '/auth/login',
    authLimiter,
    asyncHandler(async (req, res) => {
      const input = loginSchema.parse(req.body);
      const data = await authService.login(input);
      res.json(data);
    })
  );

  router.post(
    '/auth/reset-password',
    authLimiter,
    asyncHandler(async (req, res) => {
      const input = resetPasswordSchema.parse(req.body);
      const data = await authService.resetPassword(input.email, input.new_password);
      res.json(data);
    })
  );

  router.get(
    '/auth/me',
    requireAuth,
    asyncHandler(async (req, res) => {
      const data = await authService.getMe(req.user!.id);
      res.json(data);
    })
  );

  router.patch(
    '/auth/profile',
    requireAuth,
    asyncHandler(async (req, res) => {
      const input = updateProfileSchema.parse(req.body);
      const data = await authService.updateProfile(req.user!.id, input);
      res.json(data);
    })
  );

  router.post(
    '/auth/addresses',
    requireAuth,
    asyncHandler(async (req, res) => {
      const input = addAddressSchema.parse(req.body);
      const data = await authService.addAddress(req.user!.id, input);
      res.status(201).json(data);
    })
  );

  router.get(
    '/notifications',
    requireAuth,
    asyncHandler(async (req, res) => {
      const notifications = await notificationService.listForUser(req.user!.id);
      res.json({ notifications });
    })
  );

  router.patch(
    '/notifications/read-all',
    requireAuth,
    asyncHandler(async (req, res) => {
      await notificationService.markAllRead(req.user!.id);
      res.json({ ok: true });
    })
  );

  router.patch(
    '/notifications/:id/read',
    requireAuth,
    asyncHandler(async (req, res) => {
      await notificationService.markRead(req.user!.id, String(req.params.id));
      res.json({ ok: true });
    })
  );

  return router;
}
