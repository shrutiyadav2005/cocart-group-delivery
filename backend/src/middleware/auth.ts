import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { createClient } from '@supabase/supabase-js';
import { env, isSupabaseConfigured } from '../config/env.js';
import { DbClient } from '../db/dbClient.js';
import { UserRecord, UserRole } from '../db/types.js';
import { AppError } from './errorHandler.js';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  full_name: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function getSupabaseAdminClient() {
  if (!isSupabaseConfigured(env)) return null;
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function signLocalJwt(user: Pick<UserRecord, 'id' | 'email' | 'role' | 'full_name'>): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      full_name: user.full_name,
    },
    env.JWT_SECRET,
    { expiresIn: '7d' }
  );
}

export async function verifyAuthToken(db: DbClient, token: string): Promise<AuthUser> {
  if (!token) {
    throw new AppError(401, 'Authentication token required', 'UNAUTHORIZED');
  }

  let userId: string | null = null;
  const supabase = getSupabaseAdminClient();

  if (supabase && db.mode === 'supabase-postgres') {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      throw new AppError(401, 'Invalid or expired authentication token', 'UNAUTHORIZED');
    }
    userId = data.user.id;
  } else {
    try {
      const payload = jwt.verify(token, env.JWT_SECRET) as { sub?: string };
      userId = payload.sub ?? null;
    } catch {
      throw new AppError(401, 'Invalid or expired authentication token', 'UNAUTHORIZED');
    }
  }

  if (!userId) {
    throw new AppError(401, 'Invalid authentication payload', 'UNAUTHORIZED');
  }

  const user = await db.queryOne<UserRecord>(
    'SELECT id, full_name, email, phone, role, created_at FROM users WHERE id = $1',
    [userId]
  );

  if (!user) {
    throw new AppError(401, 'User account not found', 'UNAUTHORIZED');
  }

  return {
    id: user.id,
    email: user.email,
    role: user.role,
    full_name: user.full_name,
  };
}

export function createAuthMiddleware(db: DbClient) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw new AppError(401, 'Missing Bearer authorization header', 'UNAUTHORIZED');
      }
      const token = authHeader.slice('Bearer '.length).trim();
      req.user = await verifyAuthToken(db, token);
      next();
    } catch (err) {
      next(err);
    }
  };
}
