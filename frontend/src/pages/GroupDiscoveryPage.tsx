import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Compass,
  MapPin,
  PlusCircle,
  RefreshCw,
  Send,
  Users,
} from 'lucide-react';
import { CountdownTimer } from '../components/ui/CountdownTimer';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useSocket } from '../context/SocketContext';
import { api, extractErrorMessage } from '../lib/api';
import { NearbyGroupCard, GroupDetail } from '../types';

const RADII = [100, 200, 300, 400, 500];

export const GroupDiscoveryPage: React.FC = () => {
  const { socket, pushToast } = useSocket();
  const navigate = useNavigate();

  const [radius, setRadius] = useState(100);
  const [groups, setGroups] = useState<NearbyGroupCard[]>([]);
  const [serverTime, setServerTime] = useState<string | null>(null);
  const [activeGroup, setActiveGroup] = useState<GroupDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [requestingId, setRequestingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [nearbyRes, activeRes] = await Promise.all([
        api.get<{ groups: NearbyGroupCard[]; server_time: string }>(
          `/groups/nearby?radius=${radius}`
        ),
        api.get<{ group: GroupDetail | null }>('/groups/my-active'),
      ]);
      setGroups(nearbyRes.data.groups);
      setServerTime(nearbyRes.data.server_time);
      setActiveGroup(activeRes.data.group);
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [radius, pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!socket) return;
    const refresh = () => void loadData();
    const onApproved = (payload: { group_id: string }) => {
      navigate(`/groups/${payload.group_id}`);
    };

    socket.on('group:created', refresh);
    socket.on('group:updated', refresh);
    socket.on('group:expired', refresh);
    socket.on('group:full', refresh);
    socket.on('join:declined', refresh);
    socket.on('join:approved', onApproved);

    return () => {
      socket.off('group:created', refresh);
      socket.off('group:updated', refresh);
      socket.off('group:expired', refresh);
      socket.off('group:full', refresh);
      socket.off('join:declined', refresh);
      socket.off('join:approved', onApproved);
    };
  }, [socket, loadData, navigate]);

  const handleRequestJoin = async (groupId: string) => {
    setRequestingId(groupId);
    try {
      await api.post(`/groups/${groupId}/join-request`);
      pushToast({
        title: 'Join Request Sent!',
        message: 'Waiting for the group creator to approve.',
        variant: 'success',
      });
      await loadData();
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setRequestingId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      {/* Header + Option B CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-gradient-to-r from-instamart-900 via-instamart-700 to-instamart-600 text-white rounded-3xl p-6 shadow-md">
        <div>
          <span className="text-xs font-extrabold uppercase tracking-wider text-brand-200">
            Group Delivery Hub
          </span>
          <h1 className="text-2xl font-extrabold text-white mt-0.5">
            Find or Start a Delivery Group
          </h1>
          <p className="text-xs text-instamart-100 mt-1">
            Option A: Request to join an active group near you • Option B: Create your own group
          </p>
        </div>
        <Link
          to="/groups/create"
          className="inline-flex items-center justify-center gap-2 bg-brand-500 hover:bg-brand-600 text-white font-extrabold text-sm px-5 py-3 rounded-2xl shadow-md transition shrink-0"
        >
          <PlusCircle className="w-4 h-4" />
          Create Your Own Group
        </Link>
      </div>

      {/* Active Group Shortcut */}
      {activeGroup && (
        <div className="bg-fresh-50 border border-fresh-500/30 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-fresh-700">
              You are already in an active group: {activeGroup.title ?? 'Campus Group'}
            </p>
            <p className="text-xs text-slate-600">
              {activeGroup.approved_members_count}/3 members • Status:{' '}
              {activeGroup.display_status.replace(/_/g, ' ')}
            </p>
          </div>
          <Link
            to={
              activeGroup.status === 'PAYMENT_PENDING'
                ? `/groups/${activeGroup.id}/payment`
                : `/groups/${activeGroup.id}`
            }
            className="inline-flex items-center gap-1.5 bg-fresh-600 hover:bg-fresh-700 text-white text-xs font-bold px-4 py-2 rounded-xl"
          >
            Open Group
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      )}

      {/* Option A: Radius Filter & Nearby Groups */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Compass className="w-5 h-5 text-brand-600" />
            <h2 className="text-base font-bold text-slate-900">
              Option A: Nearby Open Groups
            </h2>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-slate-500">Search radius:</span>
            <div className="inline-flex bg-white border border-slate-200 rounded-xl p-1 gap-1">
              {RADII.map((r) => (
                <button
                  key={r}
                  onClick={() => setRadius(r)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                    radius === r
                      ? 'bg-brand-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {r}m
                </button>
              ))}
            </div>
            <button
              onClick={() => void loadData()}
              className="p-2 rounded-xl bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
              title="Refresh nearby groups"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2].map((n) => (
              <div key={n} className="h-48 rounded-2xl bg-white border border-slate-200 animate-pulse" />
            ))}
          </div>
        ) : groups.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3 shadow-xs">
            <Users className="w-10 h-10 text-slate-300 mx-auto" />
            <h3 className="text-base font-bold text-slate-800">
              No open groups within {radius}m right now
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Try expanding your search radius up to 500m, or create your own group with a 10, 20,
              or 30-minute joining window so nearby students can join you!
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              {radius < 500 && (
                <button
                  onClick={() => setRadius(500)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Expand to 500m
                </button>
              )}
              <Link
                to="/groups/create"
                className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold hover:bg-brand-700"
              >
                Create Your Own Group
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {groups.map((g) => (
              <div
                key={g.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs hover:shadow-md transition flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        {g.title || `${g.creator_name.split(' ')[0]}'s Delivery Group`}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Created by <span className="font-semibold text-slate-700">{g.creator_name}</span>
                      </p>
                    </div>
                    <StatusBadge status={g.status} />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold">
                      <MapPin className="w-3.5 h-3.5 text-brand-600" />
                      {g.distance_metres}m away
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold">
                      <Users className="w-3.5 h-3.5 text-brand-600" />
                      {g.approved_members_count}/{g.max_capacity} members ({g.available_slots}{' '}
                      {g.available_slots === 1 ? 'slot' : 'slots'} left)
                    </span>
                  </div>

                  <div>
                    <CountdownTimer
                      targetIso={g.expires_at}
                      serverTimeIso={g.server_time ?? serverTime}
                      label="Closes in"
                      size="sm"
                      onExpire={() => void loadData()}
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-500">
                    Cart values stay private until creator approves
                  </span>

                  {g.viewer_is_member ? (
                    <Link
                      to={`/groups/${g.id}`}
                      className="px-4 py-2 rounded-xl bg-fresh-600 text-white text-xs font-bold"
                    >
                      Open Group
                    </Link>
                  ) : g.viewer_has_pending_request ? (
                    <span className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold">
                      Request Pending
                    </span>
                  ) : (
                    <button
                      onClick={() => void handleRequestJoin(g.id)}
                      disabled={requestingId === g.id || Boolean(activeGroup)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-bold transition"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {requestingId === g.id ? 'Sending...' : 'Request to Join'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
