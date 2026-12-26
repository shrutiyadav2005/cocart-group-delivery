import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  Crown,
  LogOut,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { CountdownTimer } from '../components/ui/CountdownTimer';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { api, extractErrorMessage } from '../lib/api';
import { formatCurrency, formatDateTime } from '../lib/format';
import { GroupDetail } from '../types';

export const GroupDashboardPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { user, refreshMe } = useAuth();
  const { socket, pushToast } = useSocket();
  const navigate = useNavigate();

  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const loadGroup = useCallback(async () => {
    if (!id) return;
    try {
      setError(null);
      const res = await api.get<{ group: GroupDetail }>(`/groups/${id}`);
      setGroup(res.data.group);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadGroup();
  }, [loadGroup]);

  useEffect(() => {
    if (!socket || !id) return;
    socket.emit('group:join-room', id);

    const refresh = () => void loadGroup();
    const onGroupUpdated = (payload: { group_id?: string; status?: string }) => {
      if (payload.group_id === id && payload.status === 'PAYMENT_PENDING') {
        navigate(`/groups/${id}/payment`);
        return;
      }
      void loadGroup();
    };
    const onReq = (payload: { group_id?: string }) => {
      if (!payload.group_id || payload.group_id === id) {
        void loadGroup();
      }
    };

    socket.on('group:updated', onGroupUpdated);
    socket.on('group:full', refresh);
    socket.on('group:expired', refresh);
    socket.on('member:joined', refresh);
    socket.on('member:left', refresh);
    socket.on('join:requested', onReq);
    socket.on('join:approved', refresh);

    return () => {
      socket.off('group:updated', onGroupUpdated);
      socket.off('group:full', refresh);
      socket.off('group:expired', refresh);
      socket.off('member:joined', refresh);
      socket.off('member:left', refresh);
      socket.off('join:requested', onReq);
      socket.off('join:approved', refresh);
    };
  }, [socket, id, loadGroup, navigate]);

  const handleApprove = async (requestId: string) => {
    setBusyAction(requestId);
    try {
      const res = await api.patch<{ group: GroupDetail }>(`/join-requests/${requestId}/approve`);
      setGroup(res.data.group);
      pushToast({ title: 'Member approved!', variant: 'success' });
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
      void loadGroup();
    } finally {
      setBusyAction(null);
    }
  };

  const handleDecline = async (requestId: string) => {
    setBusyAction(requestId);
    try {
      await api.patch(`/join-requests/${requestId}/decline`);
      pushToast({ title: 'Join request declined', variant: 'info' });
      await loadGroup();
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleLeave = async () => {
    if (!id) return;
    setBusyAction('leave');
    try {
      const res = await api.post<{ cancellation_fee_charged: number; group_status: string }>(
        `/groups/${id}/leave`
      );
      await refreshMe();
      setConfirmLeave(false);
      if (res.data.cancellation_fee_charged > 0) {
        pushToast({
          title: 'Left group after deadline',
          message: `Cancellation fee of ${formatCurrency(res.data.cancellation_fee_charged)} recorded as PENDING.`,
          variant: 'info',
        });
      } else {
        pushToast({ title: 'Left group with ₹0 fee', variant: 'success' });
      }
      navigate('/groups/discover');
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCloseJoiningEarly = async () => {
    if (!id) return;
    setBusyAction('close-joining');
    try {
      await api.post(`/groups/${id}/close-joining`);
      pushToast({
        title: 'Joining closed early!',
        message: 'Moving everyone to the 5-minute payment window.',
        variant: 'success',
      });
      navigate(`/groups/${id}/payment`);
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
      void loadGroup();
    } finally {
      setBusyAction(null);
    }
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12">
        <div className="h-72 rounded-3xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (error || !group) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-3">
        <p className="text-base font-bold text-slate-900">{error ?? 'Group not found'}</p>
        <Link to="/groups/discover" className="text-sm font-semibold text-brand-600">
          Back to Group Discovery
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      {/* Top Status Card */}
      <div className="bg-white rounded-3xl border border-instamart-100 p-6 shadow-card flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={group.display_status} />
            <span className="text-xs font-semibold text-slate-500">
              Selected Duration: {group.selected_duration_minutes} mins (Fixed)
            </span>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            {group.title || `${group.creator_name.split(' ')[0]}'s Delivery Group`}
          </h1>
          <p className="text-xs text-slate-500">
            Creator: <span className="font-semibold text-slate-700">{group.creator_name}</span> •
            Approved Members: <span className="font-bold">{group.approved_members_count}/3</span> •
            Available Slots: <span className="font-bold">{group.available_slots}</span>
          </p>
        </div>

        <div className="flex flex-col sm:items-end gap-2">
          {group.status === 'OPEN' && (
            <>
              <CountdownTimer
                targetIso={group.expires_at}
                serverTimeIso={group.server_time}
                label="Joining ends in"
                size="lg"
                onExpire={() => void loadGroup()}
              />
              {group.viewer_is_creator && (
                <button
                  onClick={() => void handleCloseJoiningEarly()}
                  disabled={
                    busyAction === 'close-joining' || group.approved_members_count < 2
                  }
                  title={
                    group.approved_members_count < 2
                      ? 'Need at least 2 approved members to proceed to payment'
                      : 'Stop the joining timer now and proceed all approved members to payment'
                  }
                  className="inline-flex items-center justify-center gap-2 bg-fresh-600 hover:bg-fresh-700 disabled:bg-slate-200 disabled:text-slate-500 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xs transition"
                >
                  {busyAction === 'close-joining'
                    ? 'Closing Joining...'
                    : group.approved_members_count < 2
                      ? 'Need 2+ Members to Start Payment'
                      : 'Stop Timer & Proceed to Payment'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </>
          )}

          {group.status === 'PAYMENT_PENDING' && (
            <Link
              to={`/groups/${group.id}/payment`}
              className="inline-flex items-center gap-2 bg-fresh-600 hover:bg-fresh-700 text-white font-bold text-sm px-5 py-3 rounded-2xl shadow-sm transition"
            >
              Proceed to Final Payment (5m window)
              <ArrowRight className="w-4 h-4" />
            </Link>
          )}

          {(group.status === 'CONFIRMED' || group.status === 'COMPLETED') && (
            <div className="flex flex-wrap gap-2">
              <Link
                to={`/groups/${group.id}/chat`}
                className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs px-4 py-2.5 rounded-xl"
              >
                Open Group Chat
              </Link>
              <Link
                to="/orders"
                className="inline-flex items-center gap-1.5 bg-fresh-600 hover:bg-fresh-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl"
              >
                View Package Token & OTP
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Timer Rule Callout */}
      {group.status === 'OPEN' && (
        <div className="bg-brand-50/70 border border-brand-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-brand-900">
          <Clock className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />
          <div>
            {group.is_full ? (
              <p>
                <strong>GROUP FULL (3/3 members):</strong> No new members can join, and the{' '}
                {group.selected_duration_minutes}-minute timer continues running until expiry before
                moving to the 5-minute individual payment stage.
              </p>
            ) : (
              <p>
                The {group.selected_duration_minutes}-minute joining timer runs continuously until{' '}
                <strong>{formatDateTime(group.expires_at)}</strong>. At least{' '}
                <strong>2 approved members</strong> are needed for the group to proceed to payment.
              </p>
            )}
          </div>
        </div>
      )}

      {group.status === 'EXPIRED' && (
        <div className="bg-slate-100 border border-slate-200 rounded-2xl p-5 text-sm text-slate-700">
          This group expired because fewer than 2 members joined before the joining deadline. No
          charges were applied.{' '}
          <Link to="/groups/discover" className="font-bold text-brand-600 underline ml-1">
            Find or create another group
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left/Main: Approved Members (Individual Cart Values ONLY - NEVER Combined) */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-brand-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Approved Group Members ({group.approved_members_count}/3)
                </h2>
              </div>
              <span className="text-[11px] font-medium text-slate-500">
                Individual cart values only
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {group.members.map((m) => (
                <div
                  key={m.user_id}
                  className={`rounded-2xl border p-4 space-y-2 ${
                    m.user_id === user?.id
                      ? 'border-brand-300 bg-brand-50/40'
                      : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-sm font-bold text-slate-900 truncate">
                      {m.full_name}
                      {m.user_id === user?.id ? ' (You)' : ''}
                    </span>
                    {m.is_creator && (
                      <span
                        title="Group Creator"
                        className="inline-flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800"
                      >
                        <Crown className="w-3 h-3" />
                        Host
                      </span>
                    )}
                  </div>

                  <div className="pt-1 border-t border-slate-200/70">
                    <p className="text-[11px] text-slate-500">Individual Cart Value</p>
                    {group.viewer_is_approved_member && m.individual_cart_value !== null ? (
                      <p className="text-lg font-extrabold text-slate-900">
                        {formatCurrency(m.individual_cart_value)}
                      </p>
                    ) : (
                      <p className="text-xs font-semibold text-slate-400 italic">
                        Hidden until approved
                      </p>
                    )}
                  </div>

                  {m.payment_status && group.status !== 'OPEN' && (
                    <StatusBadge status={m.payment_status} />
                  )}
                </div>
              ))}

              {/* Empty Slot Placeholders */}
              {Array.from({ length: group.available_slots }).map((_, idx) => (
                <div
                  key={`slot-${idx}`}
                  className="rounded-2xl border border-dashed border-slate-300 p-4 flex flex-col items-center justify-center text-center min-h-[112px] text-slate-400"
                >
                  <Users className="w-5 h-5 mb-1" />
                  <span className="text-xs font-semibold">Open Slot</span>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
              <ShieldCheck className="w-4 h-4 text-fresh-600 shrink-0" />
              <span>
                Product items remain private to each member. Each member pays only their own cart
                plus an equal split of shared delivery charges.
              </span>
            </div>
          </div>

          {/* Leave Group Action */}
          {group.viewer_is_approved_member &&
            (group.status === 'OPEN' || group.status === 'PAYMENT_PENDING') && (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-600">
                  {group.status === 'OPEN' ? (
                    <span>
                      Need to exit? Leaving <strong>before</strong> the joining timer expires incurs{' '}
                      <strong className="text-fresh-700">₹0 cancellation fee</strong>.
                    </span>
                  ) : group.approved_members_count >= 3 ? (
                    <span className="text-red-700 font-medium">
                      Leaving a 3-member group <strong>after</strong> the joining deadline while the
                      other 2 continue adds your share of delivery charges as a PENDING cancellation
                      fee to your next order.
                    </span>
                  ) : (
                    <span>
                      Only 2 members are in this group. Leaving now cancels the group and refunds
                      any paid member with <strong className="text-fresh-700">₹0 penalty</strong>.
                    </span>
                  )}
                </div>

                {!confirmLeave ? (
                  <button
                    onClick={() => setConfirmLeave(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-bold transition"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Leave Group
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setConfirmLeave(false)}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={() => void handleLeave()}
                      disabled={busyAction === 'leave'}
                      className="px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                    >
                      {busyAction === 'leave' ? 'Leaving...' : 'Confirm Leave'}
                    </button>
                  </div>
                )}
              </div>
            )}
        </div>

        {/* Right: Creator Join Requests Panel */}
        <div className="space-y-4">
          {group.viewer_is_creator ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">Pending Join Requests</h2>
                <span className="px-2 py-0.5 rounded-full bg-brand-100 text-brand-700 text-xs font-bold">
                  {group.pending_requests.length}
                </span>
              </div>

              {group.pending_requests.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  No pending requests right now. Nearby students within {group.search_radius}m–500m
                  can discover and request to join.
                </p>
              ) : (
                <div className="space-y-3">
                  {group.pending_requests.map((req) => (
                    <div
                      key={req.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-slate-900">{req.requester_name}</p>
                          <p className="text-[11px] text-slate-500">
                            Requested {formatDateTime(req.created_at)}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[10px] text-slate-500">Cart Value</p>
                          <p className="text-sm font-extrabold text-brand-700">
                            {formatCurrency(req.requester_cart_value)}
                          </p>
                        </div>
                      </div>

                      <div className="flex gap-2">
                        <button
                          onClick={() => void handleApprove(req.id)}
                          disabled={busyAction === req.id || group.is_full || group.status !== 'OPEN'}
                          className="flex-1 inline-flex items-center justify-center gap-1 py-2 rounded-xl bg-fresh-600 hover:bg-fresh-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold transition"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Allow
                        </button>
                        <button
                          onClick={() => void handleDecline(req.id)}
                          disabled={busyAction === req.id}
                          className="flex-1 inline-flex items-center justify-center gap-1 py-2 rounded-xl bg-white border border-red-200 hover:bg-red-50 text-red-600 text-xs font-bold transition"
                        >
                          <X className="w-3.5 h-3.5" />
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {group.is_full && group.pending_requests.length > 0 && (
                <div className="flex items-start gap-2 text-[11px] text-amber-800 bg-amber-50 p-2.5 rounded-xl border border-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Group is at max capacity (3/3). Additional approvals are locked unless a member
                    leaves before deadline.
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-2">
              <h2 className="text-sm font-bold text-slate-900">Membership Status</h2>
              <p className="text-xs text-slate-600">
                {group.viewer_is_approved_member
                  ? 'You are an approved member of this group. Once the joining timer ends, you will proceed to the 5-minute individual payment screen.'
                  : group.viewer_has_pending_request
                    ? 'Your join request is awaiting approval from the creator.'
                    : 'View-only mode.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
