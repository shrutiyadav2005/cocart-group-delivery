import crypto from 'node:crypto';
import { env, isSupabaseConfigured } from '../config/env.js';
import { DbClient } from './dbClient.js';
import { SqliteStore } from './sqliteStore.js';
import { PgStore } from './pgStore.js';
import { hashPassword } from '../utils/tokens.js';

export function createDb(sqlitePathOverride?: string): DbClient {
  if (!sqlitePathOverride && isSupabaseConfigured(env)) {
    return new PgStore(env.DATABASE_URL);
  }
  return new SqliteStore(sqlitePathOverride ?? env.SQLITE_PATH);
}

/**
 * Seeds realistic campus demo users in local development mode (non-test)
 * if no users exist yet. Never overwrites existing accounts.
 */
export async function seedDemoAccountsIfEmpty(db: DbClient): Promise<void> {
  const existing = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM users');
  if (existing && Number(existing.cnt) > 0) {
    return;
  }

  const demoPasswordHash = hashPassword('Password123!');
  const now = new Date().toISOString();

  const demoUsers = [
    {
      id: 'aaaa1111-1111-4111-8111-111111111101',
      full_name: 'Anushka Sharma',
      email: 'anushka@campus.edu',
      phone: '9876543210',
      role: 'student',
      address_line: 'Hostel Block A, Room 204, North Campus',
      latitude: 28.686273,
      longitude: 77.221783,
    },
    {
      id: 'aaaa1111-1111-4111-8111-111111111102',
      full_name: 'Shruti Yadav',
      email: 'shruti@campus.edu',
      phone: '9876543211',
      role: 'student',
      address_line: 'Hostel Block B, Room 112, North Campus',
      latitude: 28.686723, // ~50m away
      longitude: 77.221883,
    },
    {
      id: 'aaaa1111-1111-4111-8111-111111111103',
      full_name: 'Mahak Verma',
      email: 'mahak@campus.edu',
      phone: '9876543212',
      role: 'student',
      address_line: 'Hostel Block C, Room 308, North Campus',
      latitude: 28.686923, // ~75m away
      longitude: 77.222183,
    },
    {
      id: 'aaaa1111-1111-4111-8111-111111111104',
      full_name: 'Rohan Patel',
      email: 'rohan@campus.edu',
      phone: '9876543213',
      role: 'student',
      address_line: 'PG Residency Lane 2, North Campus',
      latitude: 28.68715, // ~110m away
      longitude: 77.22245,
    },
    {
      id: 'aaaa1111-1111-4111-8111-111111111190',
      full_name: 'CoCart Packaging Admin',
      email: 'admin@cocart.local',
      phone: '9000000001',
      role: 'admin',
      address_line: 'CoCart Campus Dark Store #1',
      latitude: 28.685,
      longitude: 77.22,
    },
    {
      id: 'aaaa1111-1111-4111-8111-111111111191',
      full_name: 'Vikram Delivery Partner',
      email: 'delivery@cocart.local',
      phone: '9000000002',
      role: 'delivery_partner',
      address_line: 'CoCart Campus Hub #1',
      latitude: 28.6855,
      longitude: 77.2205,
    },
  ];

  for (const u of demoUsers) {
    if (db.isPostgres) {
      await db.execute(
        `INSERT INTO users (id, full_name, email, phone, role, created_at)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (email) DO NOTHING`,
        [u.id, u.full_name, u.email, u.phone, u.role, now]
      );
    } else {
      await db.execute(
        `INSERT INTO users (id, full_name, email, phone, role, password_hash, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (email) DO NOTHING`,
        [u.id, u.full_name, u.email, u.phone, u.role, demoPasswordHash, now]
      );
    }

    await db.execute(
      `INSERT INTO addresses (id, user_id, address_line, latitude, longitude, is_default, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
      [crypto.randomUUID(), u.id, u.address_line, u.latitude, u.longitude, true, now]
    );
  }
}
