import crypto from 'node:crypto';
import { DbClient } from '../db/dbClient.js';
import { AddressRecord, UserRecord, UserRole } from '../db/types.js';
import { AppError } from '../middleware/errorHandler.js';
import { getSupabaseAdminClient, signLocalJwt } from '../middleware/auth.js';
import { hashPassword, verifyPassword } from '../utils/tokens.js';
import { sanitizeText } from '../utils/sanitize.js';

export interface RegisterInput {
  full_name: string;
  email: string;
  password: string;
  phone: string;
  address_line: string;
  latitude: number;
  longitude: number;
  role?: UserRole;
}

export interface LoginInput {
  email: string;
  password: string;
}

export class AuthService {
  constructor(private readonly db: DbClient) {}

  async register(input: RegisterInput) {
    const email = input.email.trim().toLowerCase();
    const fullName = sanitizeText(input.full_name, 120);
    const phone = sanitizeText(input.phone, 20);
    const addressLine = sanitizeText(input.address_line, 300);
    const role: UserRole = 'student';
    const now = new Date().toISOString();

    const existing = await this.db.queryOne<UserRecord>(
      'SELECT id FROM users WHERE email = $1',
      [email]
    );
    if (existing) {
      throw new AppError(409, 'An account with this email already exists', 'EMAIL_EXISTS');
    }

    const supabase = getSupabaseAdminClient();
    let userId: string = crypto.randomUUID();
    let token: string;

    if (supabase && this.db.mode === 'supabase-postgres') {
      const { data, error } = await supabase.auth.admin.createUser({
        email,
        password: input.password,
        email_confirm: true,
        user_metadata: { full_name: fullName, role },
      });
      if (error || !data.user) {
        throw new AppError(400, error?.message ?? 'Failed to create auth user', 'AUTH_ERROR');
      }
      userId = data.user.id;

      await this.db.withTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO users (id, full_name, email, phone, role, created_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [userId, fullName, email, phone, role, now]
        );
        await tx.execute(
          `INSERT INTO addresses (id, user_id, address_line, latitude, longitude, is_default, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [crypto.randomUUID(), userId, addressLine, input.latitude, input.longitude, true, now]
        );
      });

      const { data: signInData, error: signInErr } = await supabase.auth.signInWithPassword({
        email,
        password: input.password,
      });
      if (signInErr || !signInData.session) {
        throw new AppError(500, 'User created but failed to start session', 'AUTH_SESSION_ERROR');
      }
      token = signInData.session.access_token;
    } else {
      const passwordHash = hashPassword(input.password);
      await this.db.withTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO users (id, full_name, email, phone, role, password_hash, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [userId, fullName, email, phone, role, passwordHash, now]
        );
        await tx.execute(
          `INSERT INTO addresses (id, user_id, address_line, latitude, longitude, is_default, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [crypto.randomUUID(), userId, addressLine, input.latitude, input.longitude, true, now]
        );
      });
      token = signLocalJwt({ id: userId, email, role, full_name: fullName });
    }

    const me = await this.getMe(userId);
    return { token, ...me };
  }

  async login(input: LoginInput) {
    const email = input.email.trim().toLowerCase();
    const supabase = getSupabaseAdminClient();

    if (supabase && this.db.mode === 'supabase-postgres') {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password: input.password,
      });
      if (error || !data.user || !data.session) {
        throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
      }
      const me = await this.getMe(data.user.id);
      return { token: data.session.access_token, ...me };
    }

    const user = await this.db.queryOne<UserRecord>(
      'SELECT id, full_name, email, phone, role, password_hash, created_at FROM users WHERE email = $1',
      [email]
    );
    if (!user || !user.password_hash || !verifyPassword(input.password, user.password_hash)) {
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const token = signLocalJwt(user);
    const me = await this.getMe(user.id);
    return { token, ...me };
  }

  async getMe(userId: string) {
    const user = await this.db.queryOne<Omit<UserRecord, 'password_hash'>>(
      'SELECT id, full_name, email, phone, role, created_at FROM users WHERE id = $1',
      [userId]
    );
    if (!user) {
      throw new AppError(404, 'User not found', 'NOT_FOUND');
    }

    const addresses = await this.db.query<AddressRecord>(
      `SELECT id, user_id, address_line, latitude, longitude, is_default, created_at
       FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, created_at DESC`,
      [userId]
    );

    const pendingFees = await this.db.queryOne<{ total: number; count: number }>(
      `SELECT COALESCE(SUM(amount), 0) as total, COUNT(*) as count
       FROM cancellation_fees WHERE user_id = $1 AND status = 'PENDING'`,
      [userId]
    );

    return {
      user,
      addresses,
      pending_cancellation_fee_total: Number(pendingFees?.total ?? 0),
      pending_cancellation_fee_count: Number(pendingFees?.count ?? 0),
    };
  }

  async updateProfile(
    userId: string,
    input: {
      full_name?: string;
      phone?: string;
      address_line?: string;
      latitude?: number;
      longitude?: number;
    }
  ) {
    const now = new Date().toISOString();
    await this.db.withTransaction(async (tx) => {
      const existing = await tx.queryOne<UserRecord>(
        'SELECT id, full_name, phone FROM users WHERE id = $1',
        [userId]
      );
      if (!existing) {
        throw new AppError(404, 'User not found', 'NOT_FOUND');
      }

      const nextName = input.full_name ? sanitizeText(input.full_name, 120) : existing.full_name;
      const nextPhone = input.phone ? sanitizeText(input.phone, 20) : existing.phone;

      await tx.execute('UPDATE users SET full_name = $1, phone = $2 WHERE id = $3', [
        nextName,
        nextPhone,
        userId,
      ]);

      if (
        input.address_line !== undefined &&
        input.latitude !== undefined &&
        input.longitude !== undefined
      ) {
        const cleanAddr = sanitizeText(input.address_line, 300);
        const defaultAddr = await tx.queryOne<AddressRecord>(
          'SELECT id FROM addresses WHERE user_id = $1 AND is_default = $2',
          [userId, true]
        );
        if (defaultAddr) {
          await tx.execute(
            'UPDATE addresses SET address_line = $1, latitude = $2, longitude = $3 WHERE id = $4',
            [cleanAddr, input.latitude, input.longitude, defaultAddr.id]
          );
        } else {
          await tx.execute(
            `INSERT INTO addresses (id, user_id, address_line, latitude, longitude, is_default, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [crypto.randomUUID(), userId, cleanAddr, input.latitude, input.longitude, true, now]
          );
        }
      }
    });

    return this.getMe(userId);
  }

  async addAddress(
    userId: string,
    input: { address_line: string; latitude: number; longitude: number; is_default?: boolean }
  ) {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const cleanAddr = sanitizeText(input.address_line, 300);

    await this.db.withTransaction(async (tx) => {
      if (input.is_default) {
        await tx.execute('UPDATE addresses SET is_default = $1 WHERE user_id = $2', [
          false,
          userId,
        ]);
      }
      await tx.execute(
        `INSERT INTO addresses (id, user_id, address_line, latitude, longitude, is_default, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, userId, cleanAddr, input.latitude, input.longitude, Boolean(input.is_default), now]
      );
    });

    return this.getMe(userId);
  }

  async resetPassword(emailInput: string, newPassword: string) {
    const email = emailInput.trim().toLowerCase();
    const user = await this.db.queryOne<UserRecord>(
      'SELECT id, email FROM users WHERE email = $1',
      [email]
    );
    if (!user) {
      throw new AppError(404, 'No account found for that email address', 'NOT_FOUND');
    }

    const supabase = getSupabaseAdminClient();
    if (supabase && this.db.mode === 'supabase-postgres') {
      const { error } = await supabase.auth.resetPasswordForEmail(email);
      if (error) {
        throw new AppError(400, error.message, 'RESET_FAILED');
      }
      return {
        message: 'Password reset email sent via Supabase Auth.',
        mode: 'supabase',
      };
    }

    const passwordHash = hashPassword(newPassword);
    await this.db.execute('UPDATE users SET password_hash = $1 WHERE id = $2', [
      passwordHash,
      user.id,
    ]);
    return {
      message: 'Password updated successfully (local development mode).',
      mode: 'development-simulation',
    };
  }
}
