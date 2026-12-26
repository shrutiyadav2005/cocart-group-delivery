import http from 'node:http';
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { io as ioc, Socket } from 'socket.io-client';
import { createApp } from '../app.js';
import { createCorsOriginValidator } from '../config/env.js';
import { DbClient } from '../db/dbClient.js';
import { SqliteStore } from '../db/sqliteStore.js';
import { SEED_PRODUCTS } from '../db/seed.js';
import { attachSocketServer, RealtimeEmitter } from '../socket/socketServer.js';
import { splitSharedCharges } from '../utils/money.js';
import { hashPassword } from '../utils/tokens.js';

class TestEmitterProxy implements RealtimeEmitter {
  public target: RealtimeEmitter | null = null;
  emitToUser(userId: string, event: string, payload: unknown): void {
    this.target?.emitToUser(userId, event, payload);
  }
  emitToGroup(groupId: string, event: string, payload: unknown): void {
    this.target?.emitToGroup(groupId, event, payload);
  }
  emitToAll(event: string, payload: unknown): void {
    this.target?.emitToAll(event, payload);
  }
  emitToRole(role: 'admin' | 'delivery_partner', event: string, payload: unknown): void {
    this.target?.emitToRole(role, event, payload);
  }
}

interface TestUser {
  id: string;
  token: string;
  email: string;
  full_name: string;
}

describe('Instamart Group Delivery System - Complete Business Rules & Concurrency Suite', () => {
  let db: DbClient;
  let httpServer: http.Server;
  let baseUrl: string;
  let app: ReturnType<typeof createApp>['app'];
  let expiryWorker: ReturnType<typeof createApp>['expiryWorker'];
  const socketsToClose: Socket[] = [];

  const prodA = SEED_PRODUCTS[0]!; // ₹45
  const prodB = SEED_PRODUCTS[1]!; // ₹160
  const prodC = SEED_PRODUCTS[4]!; // ₹32

  let adminToken = '';
  let deliveryToken = '';

  async function registerStudent(
    name: string,
    email: string,
    lat = 28.686273,
    lon = 77.221783
  ): Promise<TestUser> {
    const res = await request(app)
      .post('/api/auth/register')
      .send({
        full_name: name,
        email,
        password: 'Password123!',
        phone: '9876543210',
        address_line: `${name} Hostel Room`,
        latitude: lat,
        longitude: lon,
      });
    expect(res.status).toBe(201);
    return {
      id: res.body.user.id,
      token: res.body.token,
      email,
      full_name: name,
    };
  }

  function connectSocket(token: string): Promise<Socket> {
    return new Promise((resolve, reject) => {
      const sock = ioc(baseUrl, {
        auth: { token },
        transports: ['websocket'],
      });
      socketsToClose.push(sock);
      sock.on('connect', () => resolve(sock));
      sock.on('connect_error', (err) => reject(err));
    });
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    db = new SqliteStore(':memory:');
    await db.init();

    // Seed admin & delivery partner accounts for RBAC tests
    const now = new Date().toISOString();
    const pwHash = hashPassword('Password123!');
    const adminId = crypto.randomUUID();
    const delivId = crypto.randomUUID();

    await db.execute(
      `INSERT INTO users (id, full_name, email, phone, role, password_hash, created_at)
       VALUES ($1, 'Pack Admin', 'admin@test.local', '9000000001', 'admin', $2, $3)`,
      [adminId, pwHash, now]
    );
    await db.execute(
      `INSERT INTO users (id, full_name, email, phone, role, password_hash, created_at)
       VALUES ($1, 'Delivery Partner', 'delivery@test.local', '9000000002', 'delivery_partner', $2, $3)`,
      [delivId, pwHash, now]
    );

    const emitterProxy = new TestEmitterProxy();
    const created = createApp({ db, emitter: emitterProxy });
    app = created.app;
    expiryWorker = created.expiryWorker;

    httpServer = http.createServer(app);
    const { emitter } = attachSocketServer(httpServer, db);
    emitterProxy.target = emitter;

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address();
    if (typeof addr === 'object' && addr) {
      baseUrl = `http://127.0.0.1:${addr.port}`;
    }

    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@test.local', password: 'Password123!' });
    adminToken = adminLogin.body.token;

    const delivLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'delivery@test.local', password: 'Password123!' });
    deliveryToken = delivLogin.body.token;
  });

  afterAll(async () => {
    for (const s of socketsToClose) {
      s.disconnect();
    }
    expiryWorker.stop();
    httpServer.close();
    await db.close();
  });

  it('1-3. Registration, Login, Cart persistence, and Checkout charges summary', async () => {
    const anushka = await registerStudent('Anushka', 'anushka1@test.edu');

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'anushka1@test.edu', password: 'Password123!' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.token).toBeTruthy();

    const productsRes = await request(app).get('/api/products');
    expect(productsRes.status).toBe(200);
    expect(productsRes.body.products.length).toBeGreaterThanOrEqual(20);

    const add1 = await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${anushka.token}`)
      .send({ product_id: prodA.id, quantity: 2 }); // 2 * 45 = 90
    expect(add1.status).toBe(201);
    expect(add1.body.subtotal).toBe(90);
    expect(add1.body.applicable_charges.total_standard_charges).toBe(90);

    const cartRes = await request(app)
      .get('/api/cart')
      .set('Authorization', `Bearer ${anushka.token}`);
    expect(cartRes.status).toBe(200);
    expect(cartRes.body.item_count).toBe(2);
    expect(cartRes.body.subtotal).toBe(90);
  });

  it('4-7 & 18. Group creation with 10/20/30 min timers, invalid duration rejection, and 1-member expiry', async () => {
    const u10 = await registerStudent('Timer10', 't10@test.edu');
    const u20 = await registerStudent('Timer20', 't20@test.edu');
    const u30 = await registerStudent('Timer30', 't30@test.edu');

    // Invalid duration rejected
    const badRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${u10.token}`)
      .send({ selected_duration_minutes: 45 });
    expect(badRes.status).toBe(400);

    // 10-minute group
    const g10Res = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${u10.token}`)
      .send({ selected_duration_minutes: 10, title: '10m Group' });
    expect(g10Res.status).toBe(201);
    const g10 = g10Res.body.group;
    expect(g10.selected_duration_minutes).toBe(10);
    const diff10 = new Date(g10.expires_at).getTime() - new Date(g10.created_at).getTime();
    expect(diff10).toBe(10 * 60 * 1000);

    // 20-minute group
    const g20Res = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${u20.token}`)
      .send({ selected_duration_minutes: 20 });
    expect(g20Res.status).toBe(201);
    const diff20 =
      new Date(g20Res.body.group.expires_at).getTime() -
      new Date(g20Res.body.group.created_at).getTime();
    expect(diff20).toBe(20 * 60 * 1000);

    // 30-minute group
    const g30Res = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${u30.token}`)
      .send({ selected_duration_minutes: 30 });
    expect(g30Res.status).toBe(201);
    const diff30 =
      new Date(g30Res.body.group.expires_at).getTime() -
      new Date(g30Res.body.group.created_at).getTime();
    expect(diff30).toBe(30 * 60 * 1000);

    // Scenario 39: Re-fetching group does not reset timer
    const refetchRes = await request(app)
      .get(`/api/groups/${g10.id}`)
      .set('Authorization', `Bearer ${u10.token}`);
    expect(refetchRes.body.group.expires_at).toBe(g10.expires_at);

    // Scenario 18: 1-member group expires when timer ends
    const pastIso = new Date(Date.now() - 2000).toISOString();
    await db.execute('UPDATE groups SET expires_at = $1 WHERE id = $2', [pastIso, g10.id]);
    await expiryWorker.processDueTransitions(g10.id);

    const expiredRes = await request(app)
      .get(`/api/groups/${g10.id}`)
      .set('Authorization', `Bearer ${u10.token}`);
    expect(expiredRes.body.group.status).toBe('EXPIRED');

    // Clean up u20, u30 groups so they don't linger
    await db.execute('UPDATE groups SET expires_at = $1 WHERE id IN ($2, $3)', [
      pastIso,
      g20Res.body.group.id,
      g30Res.body.group.id,
    ]);
    await expiryWorker.processDueTransitions();
  });

  it('8-17 & 40. Nearby discovery (Haversine), join request, notification, approve/decline, cart visibility, max 3 capacity, timer unchanged, pending expiry, and concurrent approval lock', async () => {
    // Anushka at campus center; Shruti 50m away; Mahak 75m away; FarStudent 700m away; User4 & User5 nearby
    const anushka = await registerStudent('Anushka C', 'anu_c@test.edu', 28.686273, 77.221783);
    const shruti = await registerStudent('Shruti C', 'shr_c@test.edu', 28.686723, 77.221883);
    const mahak = await registerStudent('Mahak C', 'mah_c@test.edu', 28.686823, 77.222083);
    const rohan = await registerStudent('Rohan C', 'roh_c@test.edu', 28.6865, 77.2219);
    const farUser = await registerStudent('Far User', 'far@test.edu', 28.693, 77.221783); // >700m
    const pendingLate = await registerStudent('Late User', 'late@test.edu', 28.6864, 77.2218);

    // Add carts (Anushka ₹160, Shruti ₹90, Mahak ₹64)
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${anushka.token}`)
      .send({ product_id: prodB.id, quantity: 1 }); // 160
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${shruti.token}`)
      .send({ product_id: prodA.id, quantity: 2 }); // 90
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${mahak.token}`)
      .send({ product_id: prodC.id, quantity: 2 }); // 64

    const anuSocket = await connectSocket(anushka.token);
    const joinRequestedEvents: unknown[] = [];
    anuSocket.on('join:requested', (payload) => joinRequestedEvents.push(payload));

    const createRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${anushka.token}`)
      .send({ selected_duration_minutes: 20, title: 'Block A Evening' });
    expect(createRes.status).toBe(201);
    const group = createRes.body.group;
    const originalExpiresAt = group.expires_at;

    // Far user outside 500m radius does NOT see group
    const farDiscover = await request(app)
      .get('/api/groups/nearby?radius=500')
      .set('Authorization', `Bearer ${farUser.token}`);
    expect(farDiscover.body.groups.some((g: { id: string }) => g.id === group.id)).toBe(false);

    // Shruti within 100m discovers group, and CANNOT see Anushka's cart value before approval
    const shrutiDiscover = await request(app)
      .get('/api/groups/nearby?radius=100')
      .set('Authorization', `Bearer ${shruti.token}`);
    const discovered = shrutiDiscover.body.groups.find((g: { id: string }) => g.id === group.id);
    expect(discovered).toBeTruthy();
    expect(discovered.member_cart_values).toBeUndefined();
    expect(JSON.stringify(discovered)).not.toContain('combined_cart_value');

    const shrutiGroupViewBefore = await request(app)
      .get(`/api/groups/${group.id}`)
      .set('Authorization', `Bearer ${shruti.token}`);
    expect(shrutiGroupViewBefore.body.group.members[0].individual_cart_value).toBeNull();

    // Shruti sends join request -> Anushka receives notification + Socket event
    const reqShruti = await request(app)
      .post(`/api/groups/${group.id}/join-request`)
      .set('Authorization', `Bearer ${shruti.token}`);
    expect(reqShruti.status).toBe(201);

    // Duplicate join request blocked
    const dupReq = await request(app)
      .post(`/api/groups/${group.id}/join-request`)
      .set('Authorization', `Bearer ${shruti.token}`);
    expect(dupReq.status).toBe(409);

    await new Promise((r) => setTimeout(r, 50));
    expect(joinRequestedEvents.length).toBeGreaterThanOrEqual(1);

    const notifRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${anushka.token}`);
    expect(notifRes.body.notifications.some((n: { type: string }) => n.type === 'JOIN_REQUEST')).toBe(
      true
    );

    // Rohan sends join request -> Anushka declines it
    const reqRohan = await request(app)
      .post(`/api/groups/${group.id}/join-request`)
      .set('Authorization', `Bearer ${rohan.token}`);
    expect(reqRohan.status).toBe(201);

    const declineRes = await request(app)
      .patch(`/api/join-requests/${reqRohan.body.request.id}/decline`)
      .set('Authorization', `Bearer ${anushka.token}`);
    expect(declineRes.status).toBe(200);
    expect(declineRes.body.status).toBe('DECLINED');

    // Anushka approves Shruti -> individual cart values become visible, NO combined total, timer unchanged!
    const approveShruti = await request(app)
      .patch(`/api/join-requests/${reqShruti.body.request.id}/approve`)
      .set('Authorization', `Bearer ${anushka.token}`);
    expect(approveShruti.status).toBe(200);
    expect(approveShruti.body.group.approved_members_count).toBe(2);
    expect(approveShruti.body.group.expires_at).toBe(originalExpiresAt);

    const shrutiGroupViewAfter = await request(app)
      .get(`/api/groups/${group.id}`)
      .set('Authorization', `Bearer ${shruti.token}`);
    const membersAfter = shrutiGroupViewAfter.body.group.members;
    expect(membersAfter.find((m: { user_id: string }) => m.user_id === anushka.id).individual_cart_value).toBe(160);
    expect(membersAfter.find((m: { user_id: string }) => m.user_id === shruti.id).individual_cart_value).toBe(90);
    expect(JSON.stringify(shrutiGroupViewAfter.body)).not.toContain('combined');

    // Simultaneous approval race test (Scenario 40 + 15): Mahak and Rohan (re-requested) and LateUser try to fill the 3rd slot!
    const reqMahak = await request(app)
      .post(`/api/groups/${group.id}/join-request`)
      .set('Authorization', `Bearer ${mahak.token}`);
    const reqRohan2 = await request(app)
      .post(`/api/groups/${group.id}/join-request`)
      .set('Authorization', `Bearer ${rohan.token}`);
    const reqLate = await request(app)
      .post(`/api/groups/${group.id}/join-request`)
      .set('Authorization', `Bearer ${pendingLate.token}`);

    expect(reqMahak.status).toBe(201);
    expect(reqRohan2.status).toBe(201);
    expect(reqLate.status).toBe(201);

    // Concurrently approve Mahak and Rohan2 for slot #3
    const [app1, app2] = await Promise.all([
      request(app)
        .patch(`/api/join-requests/${reqMahak.body.request.id}/approve`)
        .set('Authorization', `Bearer ${anushka.token}`),
      request(app)
        .patch(`/api/join-requests/${reqRohan2.body.request.id}/approve`)
        .set('Authorization', `Bearer ${anushka.token}`),
    ]);

    const statuses = [app1.status, app2.status].sort();
    expect(statuses).toEqual([200, 409]);

    // Group is now FULL (3 members), timer STILL running and unchanged!
    const fullGroupRes = await request(app)
      .get(`/api/groups/${group.id}`)
      .set('Authorization', `Bearer ${anushka.token}`);
    expect(fullGroupRes.body.group.approved_members_count).toBe(3);
    expect(fullGroupRes.body.group.display_status).toBe('GROUP_FULL');
    expect(fullGroupRes.body.group.expires_at).toBe(originalExpiresAt);

    // 4th member cannot send join request while full
    const user4 = await registerStudent('Fourth Student', 'fourth@test.edu', 28.6863, 77.2218);
    const join4 = await request(app)
      .post(`/api/groups/${group.id}/join-request`)
      .set('Authorization', `Bearer ${user4.token}`);
    expect(join4.status).toBe(409);

    // Scenario 17 & 19: When joining timer expires, pending requests (LateUser) expire and group moves to PAYMENT_PENDING
    const pastIso = new Date(Date.now() - 1000).toISOString();
    await db.execute('UPDATE groups SET expires_at = $1 WHERE id = $2', [pastIso, group.id]);
    await expiryWorker.processDueTransitions(group.id);

    const paymentStageGroup = await request(app)
      .get(`/api/groups/${group.id}`)
      .set('Authorization', `Bearer ${anushka.token}`);
    expect(paymentStageGroup.body.group.status).toBe('PAYMENT_PENDING');
    expect(paymentStageGroup.body.group.payment_deadline).toBeTruthy();

    const lateReqRow = await db.queryOne<{ status: string }>(
      'SELECT status FROM join_requests WHERE id = $1',
      [reqLate.body.request.id]
    );
    expect(lateReqRow?.status).toBe('EXPIRED');
  });

  it('20-25. Charge splitting (incl. rounding), 5-min payment timer, simulated payment, idempotency, failure recalculation, and refund', async () => {
    // Deterministic rounding check: ₹100 split among 3 => 33.34 + 33.33 + 33.33 = 100.00
    const split = splitSharedCharges(100, ['m1', 'm2', 'm3']);
    expect(split.get('m1')).toBe(33.34);
    expect(split.get('m2')).toBe(33.33);
    expect(split.get('m3')).toBe(33.33);

    const u1 = await registerStudent('PayUser1', 'p1@test.edu');
    const u2 = await registerStudent('PayUser2', 'p2@test.edu');
    const u3 = await registerStudent('PayUser3', 'p3@test.edu');

    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({ product_id: prodB.id, quantity: 1 }); // 160
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${u2.token}`)
      .send({ product_id: prodA.id, quantity: 2 }); // 90
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${u3.token}`)
      .send({ product_id: prodC.id, quantity: 1 }); // 32

    const gRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({ selected_duration_minutes: 10 });
    const groupId = gRes.body.group.id;

    const r2 = await request(app)
      .post(`/api/groups/${groupId}/join-request`)
      .set('Authorization', `Bearer ${u2.token}`);
    const r3 = await request(app)
      .post(`/api/groups/${groupId}/join-request`)
      .set('Authorization', `Bearer ${u3.token}`);
    await request(app)
      .patch(`/api/join-requests/${r2.body.request.id}/approve`)
      .set('Authorization', `Bearer ${u1.token}`);
    await request(app)
      .patch(`/api/join-requests/${r3.body.request.id}/approve`)
      .set('Authorization', `Bearer ${u1.token}`);

    // Expire joining timer -> 5-min payment window
    await db.execute('UPDATE groups SET expires_at = $1 WHERE id = $2', [
      new Date(Date.now() - 1000).toISOString(),
      groupId,
    ]);
    await expiryWorker.processDueTransitions(groupId);

    // Check individual payment summary for u1: 160 + 30 (90/3) = 190
    const sumU1 = await request(app)
      .get(`/api/groups/${groupId}/payment-summary`)
      .set('Authorization', `Bearer ${u1.token}`);
    expect(sumU1.status).toBe(200);
    expect(sumU1.body.individual_product_subtotal).toBe(160);
    expect(sumU1.body.shared_charge_share).toBe(30);
    expect(sumU1.body.final_payable_amount).toBe(190);
    const deadlineMs =
      new Date(sumU1.body.payment_deadline).getTime() - new Date(sumU1.body.server_time).getTime();
    expect(deadlineMs).toBeGreaterThan(4 * 60 * 1000);
    expect(deadlineMs).toBeLessThanOrEqual(5 * 60 * 1000 + 5000);

    // u3 simulates FAILED payment -> removed from payment process, NO cancellation fee, u1 & u2 share becomes ₹45 each!
    const failU3 = await request(app)
      .post('/api/payments/simulate')
      .set('Authorization', `Bearer ${u3.token}`)
      .send({ group_id: groupId, simulate_outcome: 'FAILED' });
    expect(failU3.status).toBe(200);
    expect(failU3.body.payment.payment_status).toBe('FAILED');
    expect(failU3.body.group_cancelled).toBe(false);

    const feesU3 = await request(app)
      .get('/api/cancellation-fees')
      .set('Authorization', `Bearer ${u3.token}`);
    expect(feesU3.body.total_pending_amount).toBe(0);

    const sumU1AfterFail = await request(app)
      .get(`/api/groups/${groupId}/payment-summary`)
      .set('Authorization', `Bearer ${u1.token}`);
    expect(sumU1AfterFail.body.shared_charge_share).toBe(45);
    expect(sumU1AfterFail.body.final_payable_amount).toBe(205);

    // u1 pays successfully (idempotent!)
    const payU1a = await request(app)
      .post('/api/payments/simulate')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({ group_id: groupId, simulate_outcome: 'SUCCESS', idempotency_key: 'idem-u1-1' });
    expect(payU1a.status).toBe(200);
    expect(payU1a.body.payment.payment_status).toBe('PAID');

    const payU1b = await request(app)
      .post('/api/payments/simulate')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({ group_id: groupId, simulate_outcome: 'SUCCESS', idempotency_key: 'idem-u1-1' });
    expect(payU1b.body.payment.payment_reference).toBe(payU1a.body.payment.payment_reference);

    // u2 also fails payment -> fewer than 2 paying members remain -> group CANCELLED and u1 REFUNDED!
    const failU2 = await request(app)
      .post('/api/payments/simulate')
      .set('Authorization', `Bearer ${u2.token}`)
      .send({ group_id: groupId, simulate_outcome: 'FAILED' });
    expect(failU2.status).toBe(200);
    expect(failU2.body.group_cancelled).toBe(true);

    const payU1RefundCheck = await request(app)
      .get(`/api/payments/${payU1a.body.payment.id}`)
      .set('Authorization', `Bearer ${u1.token}`);
    expect(payU1RefundCheck.body.payment.payment_status).toBe('REFUNDED');
  });

  it('26-29. Cancellation policy: free before deadline, fee after deadline, added to next order, not collected twice', async () => {
    const c1 = await registerStudent('CancelCreator', 'cc1@test.edu');
    const c2 = await registerStudent('CancelMem2', 'cc2@test.edu');
    const c3 = await registerStudent('CancelMem3', 'cc3@test.edu');

    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${c1.token}`)
      .send({ product_id: prodA.id, quantity: 2 }); // 90
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${c2.token}`)
      .send({ product_id: prodB.id, quantity: 1 }); // 160
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${c3.token}`)
      .send({ product_id: prodB.id, quantity: 1 }); // 160

    const gRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${c1.token}`)
      .send({ selected_duration_minutes: 10 });
    const g1Id = gRes.body.group.id;

    // c2 joins then leaves BEFORE deadline -> 0 fee
    const req2 = await request(app)
      .post(`/api/groups/${g1Id}/join-request`)
      .set('Authorization', `Bearer ${c2.token}`);
    await request(app)
      .patch(`/api/join-requests/${req2.body.request.id}/approve`)
      .set('Authorization', `Bearer ${c1.token}`);

    const leaveBefore = await request(app)
      .post(`/api/groups/${g1Id}/leave`)
      .set('Authorization', `Bearer ${c2.token}`);
    expect(leaveBefore.status).toBe(200);
    expect(leaveBefore.body.cancellation_fee_charged).toBe(0);

    // c2 rejoins AND c3 joins, then joining deadline expires -> 3 members (₹30 shared charge each)
    const req2b = await request(app)
      .post(`/api/groups/${g1Id}/join-request`)
      .set('Authorization', `Bearer ${c2.token}`);
    const req3 = await request(app)
      .post(`/api/groups/${g1Id}/join-request`)
      .set('Authorization', `Bearer ${c3.token}`);
    await request(app)
      .patch(`/api/join-requests/${req2b.body.request.id}/approve`)
      .set('Authorization', `Bearer ${c1.token}`);
    await request(app)
      .patch(`/api/join-requests/${req3.body.request.id}/approve`)
      .set('Authorization', `Bearer ${c1.token}`);

    await db.execute('UPDATE groups SET expires_at = $1 WHERE id = $2', [
      new Date(Date.now() - 1000).toISOString(),
      g1Id,
    ]);
    await expiryWorker.processDueTransitions(g1Id);

    // c2 leaves AFTER joining deadline -> ₹30 cancellation fee recorded as PENDING!
    const leaveAfter = await request(app)
      .post(`/api/groups/${g1Id}/leave`)
      .set('Authorization', `Bearer ${c2.token}`);
    expect(leaveAfter.status).toBe(200);
    expect(leaveAfter.body.cancellation_fee_charged).toBe(30);

    const feesCheck = await request(app)
      .get('/api/cancellation-fees')
      .set('Authorization', `Bearer ${c2.token}`);
    expect(feesCheck.body.total_pending_amount).toBe(30);

    // Remaining 2 members (c1 & c3) pay their ₹45 shares and confirm g1Id -> c2's ₹30 fee remains PENDING!
    await request(app)
      .post('/api/payments/simulate')
      .set('Authorization', `Bearer ${c1.token}`)
      .send({ group_id: g1Id, simulate_outcome: 'SUCCESS' });
    const payC3 = await request(app)
      .post('/api/payments/simulate')
      .set('Authorization', `Bearer ${c3.token}`)
      .send({ group_id: g1Id, simulate_outcome: 'SUCCESS' });
    expect(payC3.body.order_confirmed).toBe(true);

    // Complete g1Id simulated delivery so c3 can create g2Id
    await db.execute('UPDATE orders SET created_at = $1 WHERE group_id = $2', [
      new Date(Date.now() - 31_000).toISOString(),
      g1Id,
    ]);
    await expiryWorker.processDueTransitions(g1Id);

    // Now c2 joins a NEW group with c3 and proceeds to payment -> ₹30 pending fee is added to c2's payable!
    const g2Res = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${c3.token}`)
      .send({ selected_duration_minutes: 10 });
    const g2Id = g2Res.body.group.id;

    const req2Next = await request(app)
      .post(`/api/groups/${g2Id}/join-request`)
      .set('Authorization', `Bearer ${c2.token}`);
    await request(app)
      .patch(`/api/join-requests/${req2Next.body.request.id}/approve`)
      .set('Authorization', `Bearer ${c3.token}`);

    await db.execute('UPDATE groups SET expires_at = $1 WHERE id = $2', [
      new Date(Date.now() - 1000).toISOString(),
      g2Id,
    ]);
    await expiryWorker.processDueTransitions(g2Id);

    // c2 has cart=160, shared_charge_share=45 (90/2), pending_cancellation=30 => 235
    const c2Summary = await request(app)
      .get(`/api/groups/${g2Id}/payment-summary`)
      .set('Authorization', `Bearer ${c2.token}`);
    expect(c2Summary.body.individual_product_subtotal).toBe(160);
    expect(c2Summary.body.shared_charge_share).toBe(45);
    expect(c2Summary.body.cancellation_liability).toBe(30);
    expect(c2Summary.body.final_payable_amount).toBe(235);

    // c2 pays -> cancellation fee becomes PAID and is NEVER collected again
    const payC2 = await request(app)
      .post('/api/payments/simulate')
      .set('Authorization', `Bearer ${c2.token}`)
      .send({ group_id: g2Id, simulate_outcome: 'SUCCESS' });
    expect(payC2.status).toBe(200);

    const feesAfterPay = await request(app)
      .get('/api/cancellation-fees')
      .set('Authorization', `Bearer ${c2.token}`);
    expect(feesAfterPay.body.total_pending_amount).toBe(0);
    expect(feesAfterPay.body.total_paid_amount).toBe(30);

    // Calling standalone collect does not charge again
    const collectAgain = await request(app)
      .post('/api/cancellation-fees/collect')
      .set('Authorization', `Bearer ${c2.token}`)
      .send({ simulate_success: true });
    expect(collectAgain.body.collected).toBe(false);
    expect(collectAgain.body.amount_paid).toBe(0);
  });

  it('30-38. End-to-end Group Chat, Packaging Tokens, RBAC, Individual OTP Verification, Partial vs Complete Group Delivery & Read-Only Chat', async () => {
    const m1 = await registerStudent('Alice M1', 'm1@test.edu', 28.6862, 77.2217);
    const m2 = await registerStudent('Bob M2', 'm2@test.edu', 28.6863, 77.2218);
    const outsider = await registerStudent('Outsider', 'out@test.edu', 28.6863, 77.2218);

    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${m1.token}`)
      .send({ product_id: prodA.id, quantity: 2 }); // 90
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${m2.token}`)
      .send({ product_id: prodB.id, quantity: 1 }); // 160

    const gRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${m1.token}`)
      .send({ selected_duration_minutes: 10, title: 'Delivery Test Group' });
    const groupId = gRes.body.group.id;

    const reqM2 = await request(app)
      .post(`/api/groups/${groupId}/join-request`)
      .set('Authorization', `Bearer ${m2.token}`);
    await request(app)
      .patch(`/api/join-requests/${reqM2.body.request.id}/approve`)
      .set('Authorization', `Bearer ${m1.token}`);

    await db.execute('UPDATE groups SET expires_at = $1 WHERE id = $2', [
      new Date(Date.now() - 1000).toISOString(),
      groupId,
    ]);
    await expiryWorker.processDueTransitions(groupId);

    // Chat: unauthorized user rejected via REST and Socket.IO
    const outChatRes = await request(app)
      .get(`/api/groups/${groupId}/messages`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(outChatRes.status).toBe(403);

    const outSocket = await connectSocket(outsider.token);
    const roomAck = await new Promise<{ ok: boolean }>((resolve) => {
      outSocket.emit('group:join-room', groupId, (res: { ok: boolean }) => resolve(res));
    });
    expect(roomAck.ok).toBe(false);

    // Approved members chat in real time
    const m1Socket = await connectSocket(m1.token);
    await new Promise<void>((resolve) => {
      m1Socket.emit('group:join-room', groupId, () => resolve());
    });
    const chatReceived: Array<{ message: string }> = [];
    m1Socket.on('chat:message', (msg) => chatReceived.push(msg));
    let chatClosedEvent = false;
    m1Socket.on('chat:closed', () => {
      chatClosedEvent = true;
    });

    const msgRes = await request(app)
      .post(`/api/groups/${groupId}/messages`)
      .set('Authorization', `Bearer ${m2.token}`)
      .send({ message: 'Meet at hostel main gate?' });
    expect(msgRes.status).toBe(201);

    await new Promise((r) => setTimeout(r, 50));
    expect(chatReceived.some((c) => c.message === 'Meet at hostel main gate?')).toBe(true);

    // Both members pay -> order confirmed, unique package tokens generated, OTPs created
    await request(app)
      .post('/api/payments/simulate')
      .set('Authorization', `Bearer ${m1.token}`)
      .send({ group_id: groupId, simulate_outcome: 'SUCCESS' });
    const payM2 = await request(app)
      .post('/api/payments/simulate')
      .set('Authorization', `Bearer ${m2.token}`)
      .send({ group_id: groupId, simulate_outcome: 'SUCCESS' });
    expect(payM2.body.order_confirmed).toBe(true);

    // Student cannot access admin or delivery routes (RBAC)
    const studentAdminTry = await request(app)
      .get('/api/admin/group-orders')
      .set('Authorization', `Bearer ${m1.token}`);
    expect(studentAdminTry.status).toBe(403);

    const studentDelivTry = await request(app)
      .get('/api/delivery/assigned')
      .set('Authorization', `Bearer ${m1.token}`);
    expect(studentDelivTry.status).toBe(403);

    // Each user fetches their own order + package token + personal OTP
    const m1Orders = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${m1.token}`);
    const m2Orders = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${m2.token}`);

    const order1 = m1Orders.body.orders[0];
    const order2 = m2Orders.body.orders[0];
    expect(order1.package_token).toBeTruthy();
    expect(order2.package_token).toBeTruthy();
    expect(order1.package_token).not.toBe(order2.package_token);
    expect(order1.delivery_otp).toMatch(/^\d{6}$/);
    expect(order2.delivery_otp).toMatch(/^\d{6}$/);

    // Admin packs both orders
    const adminList = await request(app)
      .get('/api/admin/group-orders')
      .set('Authorization', `Bearer ${adminToken}`);
    const adminGroup = adminList.body.groups.find((g: { group_id: string }) => g.group_id === groupId);
    expect(adminGroup.orders.length).toBe(2);

    for (const ord of adminGroup.orders) {
      const packRes = await request(app)
        .patch(`/api/admin/packages/${ord.package_id}/packed`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(packRes.status).toBe(200);
      expect(packRes.body.packing_status).toBe('PACKED');
    }

    // Delivery partner views assigned deliveries (OTPs never leaked in delivery response)
    const delivList = await request(app)
      .get('/api/delivery/assigned')
      .set('Authorization', `Bearer ${deliveryToken}`);
    expect(JSON.stringify(delivList.body)).not.toContain(order1.delivery_otp);

    // Wrong OTP is rejected
    const badOtp = await request(app)
      .post(`/api/delivery/${order1.id}/verify-otp`)
      .set('Authorization', `Bearer ${deliveryToken}`)
      .send({ otp: '000000', package_token: order1.package_token });
    expect(badOtp.status).toBe(400);

    // Wrong package token is rejected
    const badToken = await request(app)
      .post(`/api/delivery/${order1.id}/verify-otp`)
      .set('Authorization', `Bearer ${deliveryToken}`)
      .send({ otp: order1.delivery_otp, package_token: order2.package_token });
    expect(badToken.status).toBe(400);

    // Correct OTP + Token verifies & completes delivery 1 ONLY (group NOT completed yet, chat still active!)
    const goodOtp1 = await request(app)
      .post(`/api/delivery/${order1.id}/verify-otp`)
      .set('Authorization', `Bearer ${deliveryToken}`)
      .send({ otp: order1.delivery_otp, package_token: order1.package_token });
    expect(goodOtp1.status).toBe(200);

    const complete1 = await request(app)
      .patch(`/api/delivery/${order1.id}/complete`)
      .set('Authorization', `Bearer ${deliveryToken}`)
      .send({ package_token: order1.package_token });
    expect(complete1.status).toBe(200);
    expect(complete1.body.group_completed).toBe(false);
    expect(complete1.body.group_status).toBe('CONFIRMED');

    // Chat MUST STILL BE ACTIVE after first member's delivery!
    const midChat = await request(app)
      .post(`/api/groups/${groupId}/messages`)
      .set('Authorization', `Bearer ${m1.token}`)
      .send({ message: 'Got my package, partner heading to Bob next!' });
    expect(midChat.status).toBe(201);

    // Complete delivery 2 -> group becomes COMPLETED & chat becomes READ-ONLY!
    await request(app)
      .post(`/api/delivery/${order2.id}/verify-otp`)
      .set('Authorization', `Bearer ${deliveryToken}`)
      .send({ otp: order2.delivery_otp, package_token: order2.package_token });

    const complete2 = await request(app)
      .patch(`/api/delivery/${order2.id}/complete`)
      .set('Authorization', `Bearer ${deliveryToken}`)
      .send({ package_token: order2.package_token });
    expect(complete2.status).toBe(200);
    expect(complete2.body.group_completed).toBe(true);
    expect(complete2.body.group_status).toBe('COMPLETED');

    await new Promise((r) => setTimeout(r, 50));
    expect(chatClosedEvent).toBe(true);

    // Sending message now fails with 403 CHAT_CLOSED, while reading history still works
    const closedSend = await request(app)
      .post(`/api/groups/${groupId}/messages`)
      .set('Authorization', `Bearer ${m2.token}`)
      .send({ message: 'Thanks!' });
    expect(closedSend.status).toBe(403);

    const historyRead = await request(app)
      .get(`/api/groups/${groupId}/messages`)
      .set('Authorization', `Bearer ${m2.token}`);
    expect(historyRead.status).toBe(200);
    expect(historyRead.body.is_read_only).toBe(true);
    expect(historyRead.body.messages.length).toBe(2);
  });

  it('41. Host can stop joining timer early once >= 2 members are approved and proceed everyone to payment', async () => {
    const host = await registerStudent('EarlyHost', 'ehost@test.edu');
    const peer = await registerStudent('EarlyPeer', 'epeer@test.edu');
    const latePending = await registerStudent('EarlyLate', 'elate@test.edu');

    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${host.token}`)
      .send({ product_id: prodB.id, quantity: 1 }); // 160
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${peer.token}`)
      .send({ product_id: prodA.id, quantity: 2 }); // 90

    const createRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${host.token}`)
      .send({ selected_duration_minutes: 30, title: 'Early Close Group' });
    expect(createRes.status).toBe(201);
    const groupId = createRes.body.group.id;

    // Cannot close early with only 1 member
    const soloClose = await request(app)
      .post(`/api/groups/${groupId}/close-joining`)
      .set('Authorization', `Bearer ${host.token}`);
    expect(soloClose.status).toBe(400);

    // Peer joins and is approved; latePending leaves a pending request
    const reqPeer = await request(app)
      .post(`/api/groups/${groupId}/join-request`)
      .set('Authorization', `Bearer ${peer.token}`);
    await request(app)
      .patch(`/api/join-requests/${reqPeer.body.request.id}/approve`)
      .set('Authorization', `Bearer ${host.token}`);

    const reqLate = await request(app)
      .post(`/api/groups/${groupId}/join-request`)
      .set('Authorization', `Bearer ${latePending.token}`);

    // Non-host member cannot stop the timer early
    const peerTry = await request(app)
      .post(`/api/groups/${groupId}/close-joining`)
      .set('Authorization', `Bearer ${peer.token}`);
    expect(peerTry.status).toBe(403);

    // Connect peer socket to verify real-time PAYMENT_PENDING broadcast
    const peerSocket = await connectSocket(peer.token);
    await new Promise<void>((resolve) => {
      peerSocket.emit('group:join-room', groupId, () => resolve());
    });
    const groupUpdatedStatuses: string[] = [];
    peerSocket.on('group:updated', (p: { group_id?: string; status?: string }) => {
      if (p.group_id === groupId && p.status) groupUpdatedStatuses.push(p.status);
    });

    // Host closes joining early -> moves straight to PAYMENT_PENDING with 5-min window!
    const closeRes = await request(app)
      .post(`/api/groups/${groupId}/close-joining`)
      .set('Authorization', `Bearer ${host.token}`);
    expect(closeRes.status).toBe(200);
    expect(closeRes.body.group.status).toBe('PAYMENT_PENDING');
    expect(closeRes.body.group.payment_deadline).toBeTruthy();

    await new Promise((r) => setTimeout(r, 50));
    expect(groupUpdatedStatuses).toContain('PAYMENT_PENDING');

    // Pending request expired automatically
    const lateRow = await db.queryOne<{ status: string }>(
      'SELECT status FROM join_requests WHERE id = $1',
      [reqLate.body.request.id]
    );
    expect(lateRow?.status).toBe('EXPIRED');

    // Both host & peer have valid individual payment summaries ready (₹45 shared split each)
    const peerPaySum = await request(app)
      .get(`/api/groups/${groupId}/payment-summary`)
      .set('Authorization', `Bearer ${peer.token}`);
    expect(peerPaySum.status).toBe(200);
    expect(peerPaySum.body.shared_charge_share).toBe(45);
    expect(peerPaySum.body.final_payable_amount).toBe(135);
  });

  it('42. Simulated delivery lifecycle progresses CONFIRMED -> PACKING (5s) -> OUT_FOR_DELIVERY (+10s) -> DELIVERED (+15s), completes group, and allows placing a new order', async () => {
    const u1 = await registerStudent('AutoHost', 'autohost@test.edu');
    const u2 = await registerStudent('AutoPeer', 'autopeer@test.edu');

    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({ product_id: prodA.id, quantity: 2 });
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${u2.token}`)
      .send({ product_id: prodB.id, quantity: 1 });

    const gRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({ selected_duration_minutes: 10, title: 'Auto Lifecycle Group' });
    const groupId = gRes.body.group.id;

    const reqU2 = await request(app)
      .post(`/api/groups/${groupId}/join-request`)
      .set('Authorization', `Bearer ${u2.token}`);
    await request(app)
      .patch(`/api/join-requests/${reqU2.body.request.id}/approve`)
      .set('Authorization', `Bearer ${u1.token}`);
    await request(app)
      .post(`/api/groups/${groupId}/close-joining`)
      .set('Authorization', `Bearer ${u1.token}`);

    await request(app)
      .post('/api/payments/simulate')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({ group_id: groupId, simulate_outcome: 'SUCCESS' });
    await request(app)
      .post('/api/payments/simulate')
      .set('Authorization', `Bearer ${u2.token}`)
      .send({ group_id: groupId, simulate_outcome: 'SUCCESS' });

    // 1. Immediately after payment -> Order Confirmed (CONFIRMED)
    const ordersInit1 = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${u1.token}`);
    const ordersInit2 = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${u2.token}`);
    expect(ordersInit1.body.orders[0].status).toBe('CONFIRMED');
    expect(ordersInit2.body.orders[0].status).toBe('CONFIRMED');

    // 2. After 5 seconds -> Preparing Order (PACKING) for all group members
    await db.execute('UPDATE orders SET created_at = $1 WHERE group_id = $2', [
      new Date(Date.now() - 6_000).toISOString(),
      groupId,
    ]);
    const orders5s1 = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${u1.token}`);
    const orders5s2 = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${u2.token}`);
    expect(orders5s1.body.orders[0].status).toBe('PACKING');
    expect(orders5s2.body.orders[0].status).toBe('PACKING');

    // 3. After another 10 seconds (15s total) -> Out for Delivery (OUT_FOR_DELIVERY)
    await db.execute('UPDATE orders SET created_at = $1 WHERE group_id = $2', [
      new Date(Date.now() - 16_000).toISOString(),
      groupId,
    ]);
    const orders15s = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${u1.token}`);
    expect(orders15s.body.orders[0].status).toBe('OUT_FOR_DELIVERY');

    // 4. After another 15 seconds (30s total) -> Delivered (DELIVERED) & Group COMPLETED
    await db.execute('UPDATE orders SET created_at = $1 WHERE group_id = $2', [
      new Date(Date.now() - 31_000).toISOString(),
      groupId,
    ]);
    const orders30s1 = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${u1.token}`);
    const orders30s2 = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${u2.token}`);
    expect(orders30s1.body.orders[0].status).toBe('DELIVERED');
    expect(orders30s1.body.orders[0].group_status).toBe('COMPLETED');
    expect(orders30s2.body.orders[0].status).toBe('DELIVERED');

    // 5. Same user can immediately create a new group order while history remains intact
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({ product_id: prodC.id, quantity: 1 });
    const secondGroupRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${u1.token}`)
      .send({ selected_duration_minutes: 10, title: 'Second Order Group' });
    expect(secondGroupRes.status).toBe(201);

    const historyAfter = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${u1.token}`);
    expect(historyAfter.body.orders.length).toBe(1);
    expect(historyAfter.body.orders[0].status).toBe('DELIVERED');

    // Verify synchronized, non-duplicated order notifications for u1 & u2
    const notifsU1 = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${u1.token}`);
    const orderNotifTypes = notifsU1.body.notifications
      .filter((n: { type: string }) =>
        ['ORDER_CONFIRMED', 'ORDER_PREPARING', 'ORDER_OUT_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(
          n.type
        )
      )
      .map((n: { type: string }) => n.type);
    expect(orderNotifTypes).toContain('ORDER_CONFIRMED');
    expect(orderNotifTypes).toContain('ORDER_PREPARING');
    expect(orderNotifTypes).toContain('ORDER_OUT_FOR_DELIVERY');
    expect(orderNotifTypes).toContain('DELIVERY_COMPLETED');
    expect(orderNotifTypes.length).toBe(4);
  });

  it('43. Individual Delivery works independently of Group Delivery, supports simulated payment & full delivery lifecycle, and preserves separate order history', async () => {
    const solo = await registerStudent('Solo Shopper', 'solo@test.edu');

    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${solo.token}`)
      .send({ product_id: prodB.id, quantity: 1 }); // ₹160

    // Simulated payment failure preserves cart and creates no order
    const failInd = await request(app)
      .post('/api/orders/individual')
      .set('Authorization', `Bearer ${solo.token}`)
      .send({ simulate_outcome: 'FAILED' });
    expect(failInd.status).toBe(200);
    expect(failInd.body.payment_status).toBe('FAILED');
    expect(failInd.body.order).toBeNull();

    // Successful Individual Delivery order: ₹160 subtotal + ₹90 full charges = ₹250
    const okInd = await request(app)
      .post('/api/orders/individual')
      .set('Authorization', `Bearer ${solo.token}`)
      .send({ simulate_outcome: 'SUCCESS' });
    expect(okInd.status).toBe(201);
    expect(okInd.body.payment_status).toBe('PAID');
    expect(okInd.body.order.delivery_type).toBe('INDIVIDUAL');
    expect(okInd.body.order.group_id).toBeNull();
    expect(okInd.body.order.product_subtotal).toBe(160);
    expect(okInd.body.order.shared_charge_share).toBe(90);
    expect(okInd.body.order.individual_total).toBe(250);
    expect(okInd.body.order.status).toBe('CONFIRMED');
    expect(okInd.body.order.package_token).toBeTruthy();

    const indOrderId = okInd.body.order.id;

    // Cart should be cleared after successful order
    const cartAfter = await request(app)
      .get('/api/cart')
      .set('Authorization', `Bearer ${solo.token}`);
    expect(cartAfter.body.item_count).toBe(0);

    // Simulated delivery lifecycle for individual order: 5s -> PACKING, 15s -> OUT_FOR_DELIVERY, 30s -> DELIVERED
    await db.execute('UPDATE orders SET created_at = $1 WHERE id = $2', [
      new Date(Date.now() - 6_000).toISOString(),
      indOrderId,
    ]);
    const at5s = await request(app)
      .get(`/api/orders/${indOrderId}`)
      .set('Authorization', `Bearer ${solo.token}`);
    expect(at5s.body.order.status).toBe('PACKING');

    await db.execute('UPDATE orders SET created_at = $1 WHERE id = $2', [
      new Date(Date.now() - 16_000).toISOString(),
      indOrderId,
    ]);
    const at15s = await request(app)
      .get(`/api/orders/${indOrderId}`)
      .set('Authorization', `Bearer ${solo.token}`);
    expect(at15s.body.order.status).toBe('OUT_FOR_DELIVERY');

    await db.execute('UPDATE orders SET created_at = $1 WHERE id = $2', [
      new Date(Date.now() - 31_000).toISOString(),
      indOrderId,
    ]);
    const at30s = await request(app)
      .get(`/api/orders/${indOrderId}`)
      .set('Authorization', `Bearer ${solo.token}`);
    expect(at30s.body.order.status).toBe('DELIVERED');

    // Synchronized notifications for individual order (exactly 4 stages, no duplicates)
    const soloNotifs = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${solo.token}`);
    const stageTypes = soloNotifs.body.notifications.map((n: { type: string }) => n.type);
    expect(stageTypes).toEqual([
      'DELIVERY_COMPLETED',
      'ORDER_OUT_FOR_DELIVERY',
      'ORDER_PREPARING',
      'ORDER_CONFIRMED',
    ]);

    // Same user can place another Individual Delivery order after previous delivery
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${solo.token}`)
      .send({ product_id: prodA.id, quantity: 1 }); // ₹45
    const secondInd = await request(app)
      .post('/api/orders/individual')
      .set('Authorization', `Bearer ${solo.token}`)
      .send({ simulate_outcome: 'SUCCESS' });
    expect(secondInd.status).toBe(201);
    expect(secondInd.body.order.individual_total).toBe(135);

    const listOrders = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${solo.token}`);
    expect(listOrders.body.orders.length).toBe(2);
  });

  it('44. In a 2-member group, if one member leaves after joining deadline, the paid member is refunded and the leaving member gets NO penalty (and both can re-order)', async () => {
    const p1 = await registerStudent('TwoHost', 'two1@test.edu');
    const p2 = await registerStudent('TwoPeer', 'two2@test.edu');

    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${p1.token}`)
      .send({ product_id: prodB.id, quantity: 1 }); // 160
    await request(app)
      .post('/api/cart/items')
      .set('Authorization', `Bearer ${p2.token}`)
      .send({ product_id: prodA.id, quantity: 2 }); // 90

    const gRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${p1.token}`)
      .send({ selected_duration_minutes: 10, title: 'Two Member Group' });
    const groupId = gRes.body.group.id;

    const reqP2 = await request(app)
      .post(`/api/groups/${groupId}/join-request`)
      .set('Authorization', `Bearer ${p2.token}`);
    await request(app)
      .patch(`/api/join-requests/${reqP2.body.request.id}/approve`)
      .set('Authorization', `Bearer ${p1.token}`);
    await request(app)
      .post(`/api/groups/${groupId}/close-joining`)
      .set('Authorization', `Bearer ${p1.token}`);

    // p1 pays first
    const payP1 = await request(app)
      .post('/api/payments/simulate')
      .set('Authorization', `Bearer ${p1.token}`)
      .send({ group_id: groupId, simulate_outcome: 'SUCCESS' });
    expect(payP1.status).toBe(200);
    expect(payP1.body.payment.payment_status).toBe('PAID');

    // p2 leaves after joining deadline in this 2-member group -> group cancels, p1 refunded, p2 has ₹0 penalty!
    const leaveP2 = await request(app)
      .post(`/api/groups/${groupId}/leave`)
      .set('Authorization', `Bearer ${p2.token}`);
    expect(leaveP2.status).toBe(200);
    expect(leaveP2.body.cancellation_fee_charged).toBe(0);
    expect(leaveP2.body.group_status).toBe('CANCELLED');

    const p1PayCheck = await request(app)
      .get(`/api/payments/${payP1.body.payment.id}`)
      .set('Authorization', `Bearer ${p1.token}`);
    expect(p1PayCheck.body.payment.payment_status).toBe('REFUNDED');

    const p2Fees = await request(app)
      .get('/api/cancellation-fees')
      .set('Authorization', `Bearer ${p2.token}`);
    expect(p2Fees.body.total_pending_amount).toBe(0);

    // p1 can immediately form a new group or order individually
    const indRes = await request(app)
      .post('/api/orders/individual')
      .set('Authorization', `Bearer ${p1.token}`)
      .send({ simulate_outcome: 'SUCCESS' });
    expect(indRes.status).toBe(201);
  });

  it('45. CORS validator normalizes slashes/Vercel preview origins and readiness guard returns 503 while DB warms up', async () => {
    const validator = createCorsOriginValidator(
      'https://cocart-group-delivery.vercel.app/, http://localhost:5173'
    );
    expect(validator(undefined)).toBe(true);
    expect(validator('https://cocart-group-delivery.vercel.app')).toBe(true);
    expect(validator('https://cocart-group-delivery.vercel.app/')).toBe(true);
    expect(validator('https://cocart-group-delivery-git-main-shrutiyadav2005.vercel.app')).toBe(true);
    expect(validator('http://localhost:5173')).toBe(true);
    expect(validator('https://unrelated-app.vercel.app')).toBe(false);

    let ready = false;
    const warmingApp = createApp({
      db,
      isDbReady: () => ready,
      waitForDb: async () => ready,
    });

    const healthDuringWarmup = await request(warmingApp.app).get('/api/health');
    expect(healthDuringWarmup.status).toBe(200);
    expect(healthDuringWarmup.body.dbReady).toBe(false);

    const productsDuringWarmup = await request(warmingApp.app).get('/api/products');
    expect(productsDuringWarmup.status).toBe(503);
    expect(productsDuringWarmup.body.code).toBe('DB_WARMING_UP');

    ready = true;
    const productsAfterReady = await request(warmingApp.app).get('/api/products');
    expect(productsAfterReady.status).toBe(200);
  });
});
