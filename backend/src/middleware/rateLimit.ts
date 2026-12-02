import { NextFunction, Request, Response } from 'express';
import { AppError } from './errorHandler.js';

interface WindowEntry {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: { windowMs: number; maxRequests: number; keyPrefix?: string }) {
  const store = new Map<string, WindowEntry>();
  const { windowMs, maxRequests, keyPrefix = 'rl' } = options;

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (process.env.NODE_ENV === 'test') {
      next();
      return;
    }

    const identity = req.user?.id ?? req.ip ?? 'anonymous';
    const key = `${keyPrefix}:${identity}`;
    const now = Date.now();
    const existing = store.get(key);

    if (!existing || existing.resetAt <= now) {
      store.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      next(new AppError(429, 'Too many requests. Please wait a moment and try again.', 'RATE_LIMITED'));
      return;
    }

    existing.count += 1;
    next();
  };
}
