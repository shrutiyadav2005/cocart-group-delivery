import crypto from 'node:crypto';
import { DbClient, SqlRunner } from '../db/dbClient.js';
import {
  AddressRecord,
  GroupMemberRecord,
  GroupRecord,
  JoinRequestRecord,
  PaymentRecord,
} from '../db/types.js';
import { AppError } from '../middleware/errorHandler.js';
import { RealtimeEmitter } from '../socket/socketServer.js';
import { haversineDistanceMetres } from '../utils/geo.js';
import { roundRupees } from '../utils/money.js';
import { sanitizeText } from '../utils/sanitize.js';
import { CartService } from './cartService.js';
import { ExpiryWorker } from './expiryWorker.js';
import { NotificationService } from './notificationService.js';
import { OrderService } from './orderService.js';
import { PaymentService } from './paymentService.js';

export const MAX_GROUP_CAPACITY = 3;
export const MIN_GROUP_SIZE = 2;

export class GroupService {
  constructor(
    private readonly db: DbClient,
    private readonly emitter: RealtimeEmitter,
    private readonly notifications: NotificationService,
    private readonly cartService: CartService,
    private readonly paymentService: PaymentService,
    private readonly orderService: OrderService,
    private readonly expiryWorker: ExpiryWorker
  ) {}

  private async ensureNoOtherActiveGroupInTx(
    tx: SqlRunner,
    userId: string,
    excludeGroupId?: string
  ): Promise<void> {
    const active = await tx.queryOne<{ group_id: string; status: string }>(
      `SELECT gm.group_id, g.status
       FROM group_members gm
       JOIN groups g ON g.id = gm.group_id
       WHERE gm.user_id = $1
         AND gm.membership_status = 'ACTIVE'
         AND g.status IN ('OPEN', 'PAYMENT_PENDING', 'CONFIRMED')
         ${excludeGroupId ? 'AND g.id <> $2' : ''}`,
      excludeGroupId ? [userId, excludeGroupId] : [userId]
    );
    if (active) {
      throw new AppError(
        409,
        'You are already part of an active group. Complete or leave your current group first.',
        'ALREADY_IN_ACTIVE_GROUP',
        { active_group_id: active.group_id }
      );
    }
  }

  async createGroup(
    userId: string,
    input: {
      title?: string;
      address_line?: string;
      latitude?: number;
      longitude?: number;
      search_radius?: number;
      selected_duration_minutes: 10 | 20 | 30;
    }
  ) {
    await this.expiryWorker.processDueTransitions();

    if (![10, 20, 30].includes(input.selected_duration_minutes)) {
      throw new AppError(
        400,
        'Joining duration must be exactly 10, 20, or 30 minutes',
        'INVALID_DURATION'
      );
    }

    const searchRadius = input.search_radius ?? 100;
    if (searchRadius < 100 || searchRadius > 500) {
      throw new AppError(
        400,
        'Search radius must be between 100 and 500 metres',
        'INVALID_RADIUS'
      );
    }

    const groupId = crypto.randomUUID();
    const createdAt = new Date();
    const createdAtIso = createdAt.toISOString();
    const expiresAtIso = new Date(
      createdAt.getTime() + input.selected_duration_minutes * 60 * 1000
    ).toISOString();

    await this.db.withTransaction(async (tx) => {
      await this.ensureNoOtherActiveGroupInTx(tx, userId);

      let lat = input.latitude;
      let lon = input.longitude;
      let addrLine = input.address_line ? sanitizeText(input.address_line, 300) : undefined;

      if (lat === undefined || lon === undefined || !addrLine) {
        const defaultAddr = await tx.queryOne<AddressRecord>(
          `SELECT * FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, created_at DESC LIMIT 1`,
          [userId]
        );
        if (!defaultAddr) {
          throw new AppError(
            400,
            'Delivery address and coordinates are required to create a group',
            'ADDRESS_REQUIRED'
          );
        }
        lat = lat ?? defaultAddr.latitude;
        lon = lon ?? defaultAddr.longitude;
        addrLine = addrLine ?? defaultAddr.address_line;
      }

      const title = input.title ? sanitizeText(input.title, 100) : null;
      const creatorCartValue = await this.cartService.getCartSubtotalInTx(tx, userId);

      await tx.execute(
        `INSERT INTO groups (
          id, creator_id, title, status, selected_duration_minutes,
          created_at, expires_at, search_radius, latitude, longitude, creator_address_line
        ) VALUES ($1, $2, $3, 'OPEN', $4, $5, $6, $7, $8, $9, $10)`,
        [
          groupId,
          userId,
          title,
          input.selected_duration_minutes,
          createdAtIso,
          expiresAtIso,
          searchRadius,
          lat,
          lon,
          addrLine,
        ]
      );

      await tx.execute(
        `INSERT INTO group_members (
          id, group_id, user_id, membership_status, joined_at,
          individual_cart_value, payment_status, cancellation_status
        ) VALUES ($1, $2, $3, 'ACTIVE', $4, $5, 'PENDING', 'NONE')`,
        [crypto.randomUUID(), groupId, userId, createdAtIso, creatorCartValue]
      );
    });

    const created = await this.getGroupById(userId, groupId);
    this.emitter.emitToAll('group:created', {
      group_id: groupId,
      expires_at: expiresAtIso,
      selected_duration_minutes: input.selected_duration_minutes,
    });
    return created;
  }

  async getNearbyGroups(
    userId: string,
    query: { radius?: number; latitude?: number; longitude?: number }
  ) {
    await this.expiryWorker.processDueTransitions();

    const radius = Math.min(500, Math.max(100, Number(query.radius ?? 100)));

    let userLat = query.latitude;
    let userLon = query.longitude;

    if (userLat === undefined || userLon === undefined) {
      const addr = await this.db.queryOne<AddressRecord>(
        `SELECT * FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, created_at DESC LIMIT 1`,
        [userId]
      );
      if (!addr) {
        throw new AppError(
          400,
          'Please set your delivery location to discover nearby groups',
          'LOCATION_REQUIRED'
        );
      }
      userLat = addr.latitude;
      userLon = addr.longitude;
    }

    const nowIso = new Date().toISOString();
    const openGroups = await this.db.query<
      GroupRecord & { creator_name: string }
    >(
      `SELECT g.*, u.full_name as creator_name
       FROM groups g
       JOIN users u ON u.id = g.creator_id
       WHERE g.status = 'OPEN' AND g.expires_at > $1
       ORDER BY g.created_at DESC`,
      [nowIso]
    );

    const results = [];
    for (const g of openGroups) {
      const distanceMetres = haversineDistanceMetres(userLat, userLon, g.latitude, g.longitude);
      if (distanceMetres > radius) continue;

      const activeMembers = await this.db.query<{
        user_id: string;
        full_name: string;
        individual_cart_value: number;
      }>(
        `SELECT gm.user_id, u.full_name, gm.individual_cart_value
         FROM group_members gm
         JOIN users u ON u.id = gm.user_id
         WHERE gm.group_id = $1 AND gm.membership_status = 'ACTIVE'
         ORDER BY gm.joined_at ASC`,
        [g.id]
      );

      const approvedCount = activeMembers.length;
      if (approvedCount >= MAX_GROUP_CAPACITY) continue;

      const viewerIsApproved = activeMembers.some((m) => m.user_id === userId);
      const pendingReq = await this.db.queryOne<{ id: string; status: string }>(
        `SELECT id, status FROM join_requests
         WHERE group_id = $1 AND requester_id = $2 AND status = 'PENDING'`,
        [g.id, userId]
      );

      results.push({
        id: g.id,
        title: g.title,
        creator_id: g.creator_id,
        creator_name: g.creator_name,
        status: g.status,
        selected_duration_minutes: g.selected_duration_minutes,
        created_at: g.created_at,
        expires_at: g.expires_at,
        server_time: nowIso,
        approved_members_count: approvedCount,
        max_capacity: MAX_GROUP_CAPACITY,
        available_slots: MAX_GROUP_CAPACITY - approvedCount,
        distance_metres: Math.round(distanceMetres),
        viewer_is_member: viewerIsApproved,
        viewer_has_pending_request: Boolean(pendingReq),
        // Individual cart values ONLY if viewer is an approved member; NEVER combined cart total
        member_cart_values: viewerIsApproved
          ? activeMembers.map((m) => ({
              user_id: m.user_id,
              full_name: m.full_name,
              individual_cart_value: Number(m.individual_cart_value),
            }))
          : undefined,
      });
    }

    results.sort((a, b) => a.distance_metres - b.distance_metres);

    return {
      radius_metres: radius,
      user_location: { latitude: userLat, longitude: userLon },
      server_time: nowIso,
      groups: results,
    };
  }

  async getMyActiveGroup(userId: string) {
    await this.expiryWorker.processDueTransitions();

    const row = await this.db.queryOne<{ group_id: string }>(
      `SELECT gm.group_id
       FROM group_members gm
       JOIN groups g ON g.id = gm.group_id
       WHERE gm.user_id = $1
         AND gm.membership_status = 'ACTIVE'
         AND g.status IN ('OPEN', 'PAYMENT_PENDING', 'CONFIRMED')
       ORDER BY g.created_at DESC
       LIMIT 1`,
      [userId]
    );

    if (!row) return null;
    return this.getGroupById(userId, row.group_id);
  }

  async getMyGroupHistory(userId: string) {
    await this.expiryWorker.processDueTransitions();

    return this.db.query<
      GroupRecord & {
        creator_name: string;
        membership_status: string;
        payment_status: string;
      }
    >(
      `SELECT g.*, u.full_name as creator_name, gm.membership_status, gm.payment_status
       FROM group_members gm
       JOIN groups g ON g.id = gm.group_id
       JOIN users u ON u.id = g.creator_id
       WHERE gm.user_id = $1
       ORDER BY g.created_at DESC
       LIMIT 30`,
      [userId]
    );
  }

  async getGroupById(userId: string, groupId: string) {
    await this.expiryWorker.processDueTransitions(groupId);

    const group = await this.db.queryOne<GroupRecord & { creator_name: string }>(
      `SELECT g.*, u.full_name as creator_name
       FROM groups g
       JOIN users u ON u.id = g.creator_id
       WHERE g.id = $1`,
      [groupId]
    );
    if (!group) {
      throw new AppError(404, 'Group not found', 'NOT_FOUND');
    }

    const activeMembers = await this.db.query<
      GroupMemberRecord & { full_name: string }
    >(
      `SELECT gm.*, u.full_name
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = $1 AND gm.membership_status = 'ACTIVE'
       ORDER BY gm.joined_at ASC, gm.user_id ASC`,
      [groupId]
    );

    const viewerMembership = await this.db.queryOne<GroupMemberRecord>(
      `SELECT * FROM group_members WHERE group_id = $1 AND user_id = $2`,
      [groupId, userId]
    );

    const isApprovedMember = viewerMembership?.membership_status === 'ACTIVE';
    const isCreator = group.creator_id === userId;

    const pendingRequests = isCreator
      ? await this.db.query<JoinRequestRecord & { requester_name: string }>(
          `SELECT jr.*, u.full_name as requester_name
           FROM join_requests jr
           JOIN users u ON u.id = jr.requester_id
           WHERE jr.group_id = $1 AND jr.status = 'PENDING'
           ORDER BY jr.created_at ASC`,
          [groupId]
        )
      : [];

    const viewerPendingRequest = await this.db.queryOne<JoinRequestRecord>(
      `SELECT * FROM join_requests
       WHERE group_id = $1 AND requester_id = $2 AND status = 'PENDING'`,
      [groupId, userId]
    );

    const approvedCount = activeMembers.length;
    const isFull = approvedCount >= MAX_GROUP_CAPACITY;

    // IMPORTANT CART VISIBILITY RULE:
    // - Individual cart values are ONLY exposed to approved members of this group.
    // - Combined cart total is NEVER computed or returned.
    const visibleMembers = activeMembers.map((m) => ({
      user_id: m.user_id,
      full_name: m.full_name,
      is_creator: m.user_id === group.creator_id,
      membership_status: m.membership_status,
      joined_at: m.joined_at,
      payment_status: isApprovedMember ? m.payment_status : undefined,
      individual_cart_value: isApprovedMember ? Number(m.individual_cart_value) : null,
    }));

    return {
      id: group.id,
      title: group.title,
      creator_id: group.creator_id,
      creator_name: group.creator_name,
      status: group.status,
      display_status: group.status === 'OPEN' && isFull ? 'GROUP_FULL' : group.status,
      selected_duration_minutes: group.selected_duration_minutes,
      created_at: group.created_at,
      expires_at: group.expires_at,
      payment_deadline: group.payment_deadline,
      server_time: new Date().toISOString(),
      search_radius: group.search_radius,
      latitude: isApprovedMember ? group.latitude : undefined,
      longitude: isApprovedMember ? group.longitude : undefined,
      max_capacity: MAX_GROUP_CAPACITY,
      min_members: MIN_GROUP_SIZE,
      approved_members_count: approvedCount,
      available_slots: Math.max(0, MAX_GROUP_CAPACITY - approvedCount),
      is_full: isFull,
      viewer_is_creator: isCreator,
      viewer_is_approved_member: isApprovedMember,
      viewer_membership_status: viewerMembership?.membership_status ?? null,
      viewer_has_pending_request: Boolean(viewerPendingRequest),
      members: visibleMembers,
      pending_requests: pendingRequests.map((r) => ({
        id: r.id,
        group_id: r.group_id,
        requester_id: r.requester_id,
        requester_name: r.requester_name,
        requester_cart_value: Number(r.requester_cart_value),
        status: r.status,
        created_at: r.created_at,
      })),
    };
  }

  async requestToJoin(userId: string, groupId: string) {
    await this.expiryWorker.processDueTransitions(groupId);

    const created = await this.db.withTransaction(async (tx) => {
      const group = await tx.queryOne<GroupRecord>(
        `SELECT * FROM groups WHERE id = $1${tx.forUpdate()}`,
        [groupId]
      );
      if (!group) {
        throw new AppError(404, 'Group not found', 'NOT_FOUND');
      }

      const now = new Date();
      if (group.status !== 'OPEN' || new Date(group.expires_at).getTime() <= now.getTime()) {
        throw new AppError(400, 'This group is no longer accepting join requests', 'GROUP_CLOSED');
      }

      await this.ensureNoOtherActiveGroupInTx(tx, userId);

      const activeCountRow = await tx.queryOne<{ cnt: number }>(
        `SELECT COUNT(*) as cnt FROM group_members
         WHERE group_id = $1 AND membership_status = 'ACTIVE'`,
        [groupId]
      );
      if (Number(activeCountRow?.cnt ?? 0) >= MAX_GROUP_CAPACITY) {
        throw new AppError(409, 'GROUP FULL: Maximum 3 members already approved', 'GROUP_FULL');
      }

      const existingPending = await tx.queryOne<JoinRequestRecord>(
        `SELECT * FROM join_requests
         WHERE group_id = $1 AND requester_id = $2 AND status = 'PENDING'`,
        [groupId, userId]
      );
      if (existingPending) {
        throw new AppError(
          409,
          'You already have a pending join request for this group',
          'DUPLICATE_REQUEST'
        );
      }

      const requester = await tx.queryOne<{ full_name: string }>(
        'SELECT full_name FROM users WHERE id = $1',
        [userId]
      );
      const cartValue = await this.cartService.getCartSubtotalInTx(tx, userId);
      const reqId = crypto.randomUUID();
      const nowIso = now.toISOString();

      await tx.execute(
        `INSERT INTO join_requests (
          id, group_id, requester_id, status, requester_cart_value, created_at, updated_at
        ) VALUES ($1, $2, $3, 'PENDING', $4, $5, $6)`,
        [reqId, groupId, userId, cartValue, nowIso, nowIso]
      );

      await this.notifications.create(tx, {
        userId: group.creator_id,
        type: 'JOIN_REQUEST',
        title: 'New Group Join Request',
        message: `${requester?.full_name ?? 'A student'} requested to join your group (Cart: ₹${cartValue.toFixed(2)}).`,
        metadata: {
          group_id: groupId,
          request_id: reqId,
          requester_id: userId,
          requester_name: requester?.full_name ?? 'Student',
          requester_cart_value: cartValue,
        },
      });

      return {
        request: {
          id: reqId,
          group_id: groupId,
          requester_id: userId,
          requester_name: requester?.full_name ?? 'Student',
          requester_cart_value: cartValue,
          status: 'PENDING' as const,
          created_at: nowIso,
        },
        creatorId: group.creator_id,
      };
    });

    this.emitter.emitToUser(created.creatorId, 'join:requested', created.request);
    return created.request;
  }

  async getGroupJoinRequests(userId: string, groupId: string) {
    await this.expiryWorker.processDueTransitions(groupId);

    const group = await this.db.queryOne<GroupRecord>('SELECT * FROM groups WHERE id = $1', [
      groupId,
    ]);
    if (!group) {
      throw new AppError(404, 'Group not found', 'NOT_FOUND');
    }
    if (group.creator_id !== userId) {
      throw new AppError(403, 'Only the group creator can view join requests', 'FORBIDDEN');
    }

    return this.db.query<JoinRequestRecord & { requester_name: string }>(
      `SELECT jr.*, u.full_name as requester_name
       FROM join_requests jr
       JOIN users u ON u.id = jr.requester_id
       WHERE jr.group_id = $1
       ORDER BY jr.created_at DESC`,
      [groupId]
    );
  }

  async approveJoinRequest(creatorId: string, requestId: string) {
    const reqMeta = await this.db.queryOne<{ group_id: string }>(
      'SELECT group_id FROM join_requests WHERE id = $1',
      [requestId]
    );
    if (!reqMeta) {
      throw new AppError(404, 'Join request not found', 'NOT_FOUND');
    }

    await this.expiryWorker.processDueTransitions(reqMeta.group_id);

    const outcome = await this.db.withTransaction(async (tx) => {
      const jr = await tx.queryOne<JoinRequestRecord>(
        `SELECT * FROM join_requests WHERE id = $1${tx.forUpdate()}`,
        [requestId]
      );
      if (!jr) {
        throw new AppError(404, 'Join request not found', 'NOT_FOUND');
      }

      const group = await tx.queryOne<GroupRecord>(
        `SELECT * FROM groups WHERE id = $1${tx.forUpdate()}`,
        [jr.group_id]
      );
      if (!group) {
        throw new AppError(404, 'Group not found', 'NOT_FOUND');
      }

      if (group.creator_id !== creatorId) {
        throw new AppError(403, 'Only the group creator can approve join requests', 'FORBIDDEN');
      }

      if (jr.status !== 'PENDING') {
        throw new AppError(400, `Join request is already ${jr.status}`, 'INVALID_REQUEST_STATE');
      }

      const now = new Date();
      const nowIso = now.toISOString();

      if (group.status !== 'OPEN' || new Date(group.expires_at).getTime() <= now.getTime()) {
        await tx.execute(
          `UPDATE join_requests SET status = 'EXPIRED', updated_at = $1 WHERE id = $2`,
          [nowIso, jr.id]
        );
        throw new AppError(
          400,
          'Joining deadline has expired; no new members can be approved',
          'GROUP_EXPIRED'
        );
      }

      const activeCountRow = await tx.queryOne<{ cnt: number }>(
        `SELECT COUNT(*) as cnt FROM group_members
         WHERE group_id = $1 AND membership_status = 'ACTIVE'`,
        [group.id]
      );
      const currentCount = Number(activeCountRow?.cnt ?? 0);
      if (currentCount >= MAX_GROUP_CAPACITY) {
        throw new AppError(
          409,
          'GROUP FULL: Maximum 3 members already approved in this group',
          'GROUP_FULL'
        );
      }

      await this.ensureNoOtherActiveGroupInTx(tx, jr.requester_id, group.id);

      const cartValue = await this.cartService.getCartSubtotalInTx(tx, jr.requester_id);

      const existingMembership = await tx.queryOne<GroupMemberRecord>(
        'SELECT * FROM group_members WHERE group_id = $1 AND user_id = $2',
        [group.id, jr.requester_id]
      );
      if (existingMembership) {
        await tx.execute(
          `UPDATE group_members
           SET membership_status = 'ACTIVE', joined_at = $1, individual_cart_value = $2,
               payment_status = 'PENDING', cancellation_status = 'NONE'
           WHERE id = $3`,
          [nowIso, cartValue, existingMembership.id]
        );
      } else {
        await tx.execute(
          `INSERT INTO group_members (
            id, group_id, user_id, membership_status, joined_at,
            individual_cart_value, payment_status, cancellation_status
          ) VALUES ($1, $2, $3, 'ACTIVE', $4, $5, 'PENDING', 'NONE')`,
          [crypto.randomUUID(), group.id, jr.requester_id, nowIso, cartValue]
        );
      }

      await tx.execute(
        `UPDATE join_requests SET status = 'ACCEPTED', updated_at = $1 WHERE id = $2`,
        [nowIso, jr.id]
      );

      // Cancel requester's other pending requests so they can't join two groups
      await tx.execute(
        `UPDATE join_requests SET status = 'CANCELLED', updated_at = $1
         WHERE requester_id = $2 AND status = 'PENDING' AND id <> $3`,
        [nowIso, jr.requester_id, jr.id]
      );

      const requester = await tx.queryOne<{ full_name: string }>(
        'SELECT full_name FROM users WHERE id = $1',
        [jr.requester_id]
      );

      await this.notifications.create(tx, {
        userId: jr.requester_id,
        type: 'JOIN_APPROVED',
        title: 'Join Request Approved!',
        message: `You were approved to join ${group.title ?? 'the group'}. Individual cart values are now visible.`,
        metadata: { group_id: group.id, request_id: jr.id },
      });

      return {
        groupId: group.id,
        requesterId: jr.requester_id,
        requesterName: requester?.full_name ?? 'Student',
        newMemberCount: currentCount + 1,
      };
    });

    this.emitter.emitToUser(outcome.requesterId, 'join:approved', {
      group_id: outcome.groupId,
      request_id: requestId,
    });
    this.emitter.emitToGroup(outcome.groupId, 'member:joined', {
      group_id: outcome.groupId,
      user_id: outcome.requesterId,
      full_name: outcome.requesterName,
      approved_members_count: outcome.newMemberCount,
    });
    this.emitter.emitToGroup(outcome.groupId, 'group:updated', {
      group_id: outcome.groupId,
      approved_members_count: outcome.newMemberCount,
    });

    if (outcome.newMemberCount >= MAX_GROUP_CAPACITY) {
      this.emitter.emitToGroup(outcome.groupId, 'group:full', {
        group_id: outcome.groupId,
      });
      this.emitter.emitToAll('group:full', { group_id: outcome.groupId });
    }

    return this.getGroupById(creatorId, outcome.groupId);
  }

  async declineJoinRequest(creatorId: string, requestId: string) {
    const outcome = await this.db.withTransaction(async (tx) => {
      const jr = await tx.queryOne<JoinRequestRecord>(
        `SELECT * FROM join_requests WHERE id = $1${tx.forUpdate()}`,
        [requestId]
      );
      if (!jr) {
        throw new AppError(404, 'Join request not found', 'NOT_FOUND');
      }

      const group = await tx.queryOne<GroupRecord>('SELECT * FROM groups WHERE id = $1', [
        jr.group_id,
      ]);
      if (!group) {
        throw new AppError(404, 'Group not found', 'NOT_FOUND');
      }
      if (group.creator_id !== creatorId) {
        throw new AppError(403, 'Only the group creator can decline join requests', 'FORBIDDEN');
      }
      if (jr.status !== 'PENDING') {
        throw new AppError(400, `Join request is already ${jr.status}`, 'INVALID_REQUEST_STATE');
      }

      const nowIso = new Date().toISOString();
      await tx.execute(
        `UPDATE join_requests SET status = 'DECLINED', updated_at = $1 WHERE id = $2`,
        [nowIso, jr.id]
      );

      await this.notifications.create(tx, {
        userId: jr.requester_id,
        type: 'JOIN_DECLINED',
        title: 'Join Request Declined',
        message: 'Your request to join the group was declined. You can discover and request another nearby group.',
        metadata: { group_id: group.id, request_id: jr.id },
      });

      return { groupId: group.id, requesterId: jr.requester_id };
    });

    this.emitter.emitToUser(outcome.requesterId, 'join:declined', {
      group_id: outcome.groupId,
      request_id: requestId,
      status: 'DECLINED',
    });

    return { status: 'DECLINED', request_id: requestId };
  }

  async leaveGroup(userId: string, groupId: string) {
    await this.expiryWorker.processDueTransitions(groupId);

    const outcome = await this.db.withTransaction(async (tx) => {
      const group = await tx.queryOne<GroupRecord>(
        `SELECT * FROM groups WHERE id = $1${tx.forUpdate()}`,
        [groupId]
      );
      if (!group) {
        throw new AppError(404, 'Group not found', 'NOT_FOUND');
      }

      const member = await tx.queryOne<GroupMemberRecord>(
        `SELECT * FROM group_members
         WHERE group_id = $1 AND user_id = $2 AND membership_status = 'ACTIVE'${tx.forUpdate()}`,
        [groupId, userId]
      );
      if (!member) {
        throw new AppError(404, 'You are not an active member of this group', 'NOT_MEMBER');
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const isCreator = group.creator_id === userId;

      // Case 1: Before joining timer expires -> FREE cancellation, no fee
      if (group.status === 'OPEN' && new Date(group.expires_at).getTime() > now.getTime()) {
        if (isCreator) {
          await tx.execute(`UPDATE groups SET status = 'CANCELLED' WHERE id = $1`, [groupId]);
          const allActive = await tx.query<GroupMemberRecord>(
            `SELECT * FROM group_members WHERE group_id = $1 AND membership_status = 'ACTIVE'`,
            [groupId]
          );
          await tx.execute(
            `UPDATE group_members
             SET membership_status = 'LEFT', cancellation_status = 'LEFT_FREE'
             WHERE group_id = $1 AND membership_status = 'ACTIVE'`,
            [groupId]
          );
          await tx.execute(
            `UPDATE join_requests SET status = 'EXPIRED', updated_at = $1
             WHERE group_id = $2 AND status = 'PENDING'`,
            [nowIso, groupId]
          );
          for (const m of allActive) {
            if (m.user_id !== userId) {
              await this.notifications.create(tx, {
                userId: m.user_id,
                type: 'GROUP_CANCELLED',
                title: 'Group Cancelled by Creator',
                message: 'The creator left before the joining timer ended, so the group was closed with no cancellation fee.',
                metadata: { group_id: groupId },
              });
            }
          }
          return {
            feeCharged: 0,
            groupStatus: 'CANCELLED',
            refundedUserIds: [] as string[],
            confirmedOrders: [] as Awaited<
              ReturnType<OrderService['createConfirmedOrdersInTx']>
            >['orders'],
          };
        }

        await tx.execute(
          `UPDATE group_members
           SET membership_status = 'LEFT', cancellation_status = 'LEFT_FREE'
           WHERE id = $1`,
          [member.id]
        );
        return {
          feeCharged: 0,
          groupStatus: group.status,
          refundedUserIds: [],
          confirmedOrders: [],
        };
      }

      // Case 2: After joining timer expires (PAYMENT_PENDING) -> Cancellation fee applies
      if (group.status !== 'PAYMENT_PENDING') {
        throw new AppError(
          400,
          `Cannot leave group in ${group.status} status`,
          'CANNOT_LEAVE_GROUP'
        );
      }

      const payment = await tx.queryOne<PaymentRecord>(
        `SELECT * FROM payments WHERE group_id = $1 AND user_id = $2${tx.forUpdate()}`,
        [groupId, userId]
      );
      if (payment?.payment_status === 'PAID') {
        throw new AppError(
          400,
          'You have already paid for this order and cannot withdraw individually',
          'ALREADY_PAID'
        );
      }

      const remainingActive = await tx.query<GroupMemberRecord>(
        `SELECT * FROM group_members
         WHERE group_id = $1 AND membership_status = 'ACTIVE' AND user_id <> $2`,
        [groupId, userId]
      );

      const willCancelGroup = isCreator || remainingActive.length < MIN_GROUP_SIZE;
      const feeAmount = willCancelGroup
        ? 0
        : roundRupees(Number(payment?.shared_charge_share ?? 0));

      if (feeAmount > 0) {
        await tx.execute(
          `INSERT INTO cancellation_fees (id, user_id, group_id, amount, status, created_at)
           VALUES ($1, $2, $3, $4, 'PENDING', $5)
           ON CONFLICT (user_id, group_id) DO NOTHING`,
          [crypto.randomUUID(), userId, groupId, feeAmount, nowIso]
        );
      }

      await tx.execute(
        `UPDATE group_members
         SET membership_status = 'CANCELLED_BY_USER',
             cancellation_status = $1,
             payment_status = 'EXPIRED'
         WHERE id = $2`,
        [feeAmount > 0 ? 'FEE_PENDING' : 'LEFT_FREE', member.id]
      );

      if (payment) {
        await tx.execute(`UPDATE payments SET payment_status = 'EXPIRED' WHERE id = $1`, [
          payment.id,
        ]);
      }

      if (willCancelGroup) {
        await this.notifications.create(tx, {
          userId,
          type: 'LEFT_GROUP_NO_FEE',
          title: 'Left Group (No Cancellation Fee)',
          message:
            'You left the group. Because fewer than 2 members remained (or the host exited), the group was cancelled with ₹0 cancellation fee.',
          metadata: { group_id: groupId, amount: 0 },
        });

        const refundedUserIds = await this.paymentService.refundGroupPaidMembersInTx(
          tx,
          groupId,
          isCreator
            ? 'Group cancelled because the creator withdrew after the joining deadline.'
            : 'Group cancelled because fewer than 2 members remained after a member withdrew.'
        );
        return {
          feeCharged: 0,
          groupStatus: 'CANCELLED',
          refundedUserIds,
          confirmedOrders: [],
        };
      }

      await this.notifications.create(tx, {
        userId,
        type: 'CANCELLATION_FEE_RECORDED',
        title: 'Cancellation Fee Recorded',
        message: `You left the 3-member group after the joining deadline while the remaining members continued. A cancellation fee of ₹${feeAmount.toFixed(2)} has been added as PENDING for your next order.`,
        metadata: { group_id: groupId, amount: feeAmount },
      });

      await this.paymentService.recalculateUnpaidGroupSharesInTx(tx, groupId);

      const allRemainingPaid = remainingActive.every((m) => m.payment_status === 'PAID');
      let confirmedOrders: Awaited<
        ReturnType<OrderService['createConfirmedOrdersInTx']>
      >['orders'] = [];
      let nextGroupStatus: string = 'PAYMENT_PENDING';

      if (allRemainingPaid) {
        const res = await this.orderService.createConfirmedOrdersInTx(tx, groupId);
        confirmedOrders = res.orders;
        nextGroupStatus = 'CONFIRMED';
      }

      return {
        feeCharged: feeAmount,
        groupStatus: nextGroupStatus,
        refundedUserIds: [],
        confirmedOrders,
      };
    });

    this.emitter.emitToGroup(groupId, 'member:left', {
      group_id: groupId,
      user_id: userId,
    });
    this.emitter.emitToGroup(groupId, 'group:updated', {
      group_id: groupId,
      status: outcome.groupStatus,
    });
    this.emitter.emitToGroup(groupId, 'payment:updated', {
      group_id: groupId,
    });

    for (const uid of outcome.refundedUserIds) {
      this.emitter.emitToUser(uid, 'payment:updated', {
        group_id: groupId,
        user_id: uid,
        payment_status: 'REFUNDED',
      });
    }

    if (outcome.confirmedOrders.length > 0) {
      this.orderService.emitOrderConfirmations(groupId, outcome.confirmedOrders);
    }

    return {
      left: true,
      cancellation_fee_charged: outcome.feeCharged,
      group_status: outcome.groupStatus,
    };
  }

  async closeJoiningEarly(creatorId: string, groupId: string) {
    await this.expiryWorker.processDueTransitions(groupId);
    await this.expiryWorker.finalizeJoiningWindow(groupId, { forceByCreatorId: creatorId });
    return this.getGroupById(creatorId, groupId);
  }
}
