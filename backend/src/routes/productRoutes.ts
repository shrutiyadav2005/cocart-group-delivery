import { Router } from 'express';
import { DbClient } from '../db/dbClient.js';
import { ProductRecord } from '../db/types.js';
import { PRODUCT_CATEGORIES } from '../db/seed.js';
import { AppError } from '../middleware/errorHandler.js';
import { asyncHandler } from './asyncHandler.js';

export function createProductRoutes(db: DbClient) {
  const router = Router();

  router.get(
    '/products',
    asyncHandler(async (req, res) => {
      const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

      let products = await db.query<ProductRecord>(
        'SELECT * FROM products WHERE available = $1 ORDER BY category ASC, name ASC',
        [true]
      );

      if (category && category !== 'All') {
        products = products.filter((p) => p.category === category);
      }
      if (search) {
        products = products.filter(
          (p) =>
            p.name.toLowerCase().includes(search) ||
            p.description.toLowerCase().includes(search) ||
            p.category.toLowerCase().includes(search)
        );
      }

      res.json({
        categories: PRODUCT_CATEGORIES,
        products: products.map((p) => ({ ...p, price: Number(p.price) })),
      });
    })
  );

  router.get(
    '/products/:id',
    asyncHandler(async (req, res) => {
      const product = await db.queryOne<ProductRecord>(
        'SELECT * FROM products WHERE id = $1',
        [String(req.params.id)]
      );
      if (!product) {
        throw new AppError(404, 'Product not found', 'NOT_FOUND');
      }
      res.json({ product: { ...product, price: Number(product.price) } });
    })
  );

  return router;
}
