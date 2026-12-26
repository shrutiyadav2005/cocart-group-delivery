import dotenv from 'dotenv';
import path from 'node:path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  JWT_SECRET: z.string().min(16).default('cocart-local-dev-secret-key-2026-prototype'),
  SQLITE_PATH: z.string().default('./data/cocart.db'),
  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_ANON_KEY: z.string().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),
  DATABASE_URL: z.string().optional().default(''),
  DELIVERY_FEE: z.coerce.number().nonnegative().default(40),
  HANDLING_CHARGE: z.coerce.number().nonnegative().default(20),
  SURGE_CHARGE: z.coerce.number().nonnegative().default(30),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function loadEnv(): EnvConfig {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
  }
  return parsed.data;
}

export const env = loadEnv();

export function isSupabaseConfigured(cfg: EnvConfig = env): boolean {
  return Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_SERVICE_ROLE_KEY && cfg.DATABASE_URL);
}

const VERCEL_PROJECT_ORIGIN_RE = /^https:\/\/cocart-group-delivery(?:-[a-z0-9-]+)?\.vercel\.app$/i;

/**
 * Builds a shared origin validator for Express and Socket.IO CORS middleware.
 * Normalizes trailing slashes and allows Vercel preview deployments of this
 * project whenever a Vercel origin is configured in CORS_ORIGIN.
 */
export function createCorsOriginValidator(
  corsOriginConfig: string = env.CORS_ORIGIN
): (origin: string | undefined) => boolean {
  const entries = corsOriginConfig
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const allowAll = entries.includes('*');
  const exactOrigins = new Set(entries.map((entry) => entry.toLowerCase()));
  const allowProjectVercelPreviews = entries.some((entry) => VERCEL_PROJECT_ORIGIN_RE.test(entry));

  return (origin: string | undefined): boolean => {
    if (!origin || allowAll) return true;
    const normalized = origin.trim().replace(/\/+$/, '').toLowerCase();
    if (exactOrigins.has(normalized)) return true;
    if (allowProjectVercelPreviews && VERCEL_PROJECT_ORIGIN_RE.test(normalized)) {
      return true;
    }
    return false;
  };
}
