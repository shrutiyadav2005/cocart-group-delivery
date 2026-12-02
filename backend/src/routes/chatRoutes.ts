import { Router } from 'express';
import { z } from 'zod';
import { ChatService } from '../services/chatService.js';
import { ExpiryWorker } from '../services/expiryWorker.js';
import { asyncHandler } from './asyncHandler.js';

const sendMessageSchema = z.object({
  message: z.string().min(1).max(1000),
});

export function createChatRoutes(
  chatService: ChatService,
  expiryWorker: ExpiryWorker,
  requireAuth: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();

  router.get(
    '/groups/:id/messages',
    requireAuth,
    asyncHandler(async (req, res) => {
      const groupId = String(req.params.id);
      await expiryWorker.processDueTransitions(groupId);
      const data = await chatService.getMessages(req.user!.id, groupId);
      res.json(data);
    })
  );

  router.post(
    '/groups/:id/messages',
    requireAuth,
    asyncHandler(async (req, res) => {
      const groupId = String(req.params.id);
      await expiryWorker.processDueTransitions(groupId);
      const input = sendMessageSchema.parse(req.body);
      const message = await chatService.sendMessage(req.user!.id, groupId, input.message);
      res.status(201).json({ message });
    })
  );

  return router;
}
