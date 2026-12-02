import crypto from 'node:crypto';
import { env } from '../config/env.js';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * Generates a 6-digit numeric OTP for delivery verification.
 */
export function generateOtpCode(): string {
  const num = crypto.randomInt(100000, 1000000);
  return String(num);
}

/**
 * Hashes an OTP with a per-OTP random salt using SHA-256 + scrypt-style HMAC.
 */
export function hashOtp(otp: string, orderId: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto
    .createHmac('sha256', env.JWT_SECRET)
    .update(`${salt}:${orderId}:${otp}`)
    .digest('hex');
  return `${salt}:${hash}`;
}

export function verifyOtpHash(otp: string, orderId: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const actualHex = crypto
    .createHmac('sha256', env.JWT_SECRET)
    .update(`${salt}:${orderId}:${otp}`)
    .digest('hex');
  const actualBuf = Buffer.from(actualHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function getAesKey(): Buffer {
  return crypto.createHash('sha256').update(env.JWT_SECRET).digest();
}

export function encryptOtpForOwner(otp: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getAesKey(), iv);
  const encrypted = Buffer.concat([cipher.update(otp, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptOtpForOwner(payload: string): string | null {
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, encHex] = parts;
  if (!ivHex || !tagHex || !encHex) return null;
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getAesKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Generates a unique package token like "A102", "S205", avoiding existing tokens.
 */
export function generatePackageToken(memberName: string, existingTokens: Set<string>): string {
  const cleaned = memberName.trim().toUpperCase().replace(/[^A-Z]/g, '');
  const prefix = cleaned.length > 0 ? cleaned[0]! : 'P';
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const digits = crypto.randomInt(100, 999);
    const candidate = `${prefix}${digits}`;
    if (!existingTokens.has(candidate)) {
      return candidate;
    }
  }
  const fallback = `${prefix}${crypto.randomInt(1000, 9999)}`;
  return fallback;
}

export function generatePaymentReference(): string {
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `SIM-PAY-${Date.now().toString(36).toUpperCase()}-${rand}`;
}
