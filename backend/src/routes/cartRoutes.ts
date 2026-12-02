import { Router } from 'express';
import { z } from 'zod';
import { CartService } from '../services/cartService.js';
import { asyncHandler } from './asyncHandler.js';

const addItemSchema = z.object({
  product_id: z.string().min(1),
  quantity: z.number().int().min(1).max(99).default(1),
});

const updateItemSchema = z.object({
  quantity: z.number().int().min(0).max(99),
});

export function createCartRoutes(
  cartService: CartService,
  requireAuth: ReturnType<typeof import('../middleware/auth.js').createAuthMiddleware>
) {
  const router = Router();

  router.get(
    '/cart',
    requireAuth,
    asyncHandler(async (req, res) => {
      const data = await cartService.getCart(req.user!.id);
      res.json(data);
    })
  );

  router.post(
    '/cart/items',
    requireAuth,
    asyncHandler(async (req, res) => {
      const input = addItemSchema.parse(req.body);
      const data = await cartService.addItem(req.user!.id, input.product_id, input.quantity);
      res.status(201).json(data);
    })
  );

  router.patch(
    '/cart/items/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const input = updateItemSchema.parse(req.body);
      const data = await cartService.updateItemQuantity(
        req.user!.id,
        String(req.params.id),
        input.quantity
      );
      res.json(data);
    })
  );

  router.delete(
    '/cart/items/:id',
    requireAuth,
    asyncHandler(async (req, res) => {
      const data = await cartService.removeItem(req.user!.id, String(req.params.id));
      res.json(data);
    })
  );

  return router;
}
