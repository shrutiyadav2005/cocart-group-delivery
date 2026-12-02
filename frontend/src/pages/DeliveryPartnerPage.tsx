import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, MapPin, Phone, RefreshCw, Truck } from 'lucide-react';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useSocket } from '../context/SocketContext';
import { api, extractErrorMessage } from '../lib/api';

interface DeliveryTask {
  order_id: string;
  user_id: string;
  member_name: string;
  member_phone: string;
  address_line: string;
  latitude: number;
  longitude: number;
  order_status: string;
  package_id: string;
  package_token: string;
  packing_status: string;
  delivery_status: string;
  delivered_at: string | null;
  otp_verified: boolean;
}

interface AssignedGroupDelivery {
  group_id: string;
  title: string | null;
  group_status: string;
  total_orders: number;
  delivered_count: number;
  awaiting_count: number;
  deliveries: DeliveryTask[];
}

export const DeliveryPartnerPage: React.FC = () => {
  const { socket, pushToast } = useSocket();
  const [groups, setGroups] = useState<AssignedGroupDelivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [tokenInputs, setTokenInputs] = useState<Record<string, string>>({});
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const loadAssigned = useCallback(async () => {
    try {
      const res = await api.get<{ groups: AssignedGroupDelivery[] }>('/delivery/assigned');
      setGroups(res.data.groups);
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadAssigned();
  }, [loadAssigned]);

  useEffect(() => {
    if (!socket) return;
    const refresh = () => void loadAssigned();
    socket.on('package:packed', refresh);
    socket.on('order:confirmed', refresh);
    return () => {
      socket.off('package:packed', refresh);
      socket.off('order:confirmed', refresh);
    };
  }, [socket, loadAssigned]);

  const handleVerifyAndDeliver = async (task: DeliveryTask) => {
    const otp = (otpInputs[task.order_id] ?? '').trim();
    const token = (tokenInputs[task.order_id] ?? task.package_token).trim();

    if (!task.otp_verified && !otp) {
      pushToast({ title: 'Enter customer 6-digit OTP first', variant: 'error' });
      return;
    }

    setBusyOrderId(task.order_id);
    try {
      if (!task.otp_verified) {
        await api.post(`/delivery/${task.order_id}/verify-otp`, {
          otp,
          package_token: token,
        });
      }

      const res = await api.patch<{ group_completed: boolean }>(
        `/delivery/${task.order_id}/complete`,
        { package_token: token }
      );

      pushToast({
        title: `Delivered ${task.package_token} to ${task.member_name}!`,
        message: res.data.group_completed
          ? 'All group deliveries complete! Group marked COMPLETED.'
          : 'Remaining members are still awaiting delivery.',
        variant: 'success',
      });
      await loadAssigned();
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-instamart-900 via-instamart-700 to-instamart-600 text-white rounded-3xl p-6 shadow-md">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-brand-500 text-white flex items-center justify-center shadow-sm">
            <Truck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-white">Delivery Partner Dashboard</h1>
            <p className="text-xs text-instamart-100">
              Deliver each sealed package to its member&apos;s address and verify their private OTP
            </p>
          </div>
        </div>
        <button
          onClick={() => void loadAssigned()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-bold text-white transition"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="h-64 rounded-3xl bg-white border border-slate-200 animate-pulse" />
      ) : groups.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-sm text-slate-500">
          No assigned group deliveries yet.
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <div
              key={g.group_id}
              className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden"
            >
              <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-extrabold text-slate-900">
                      {g.title ?? `Group #${g.group_id.slice(0, 8)}`}
                    </h2>
                    <StatusBadge status={g.group_status} />
                  </div>
                  <p className="text-xs text-slate-500">Group ID: {g.group_id}</p>
                </div>

                <div className="flex items-center gap-2 text-xs font-bold">
                  <span className="px-2.5 py-1 rounded-lg bg-fresh-50 text-fresh-700 border border-fresh-500/20">
                    Delivered: {g.delivered_count}/{g.total_orders}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
                    Awaiting: {g.awaiting_count}
                  </span>
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                {g.deliveries.map((task) => {
                  const isDelivered = task.delivery_status === 'DELIVERED';
                  return (
                    <div
                      key={task.order_id}
                      className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-bold text-slate-900">
                            {task.member_name}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-lg bg-slate-900 text-white text-xs font-extrabold tracking-wider">
                            TOKEN: {task.package_token}
                          </span>
                          <StatusBadge status={task.packing_status} />
                          <StatusBadge status={task.delivery_status} />
                        </div>

                        <p className="text-sm text-slate-700 flex items-center gap-1.5">
                          <MapPin className="w-4 h-4 text-brand-600 shrink-0" />
                          {task.address_line}
                        </p>
                        <p className="text-xs text-slate-500 flex items-center gap-3">
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3.5 h-3.5" />
                            {task.member_phone}
                          </span>
                          <span>Order #{task.order_id.slice(0, 8)}</span>
                          <span>
                            GPS: {task.latitude.toFixed(4)}, {task.longitude.toFixed(4)}
                          </span>
                        </p>
                      </div>

                      {isDelivered ? (
                        <div className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-fresh-50 text-fresh-700 border border-fresh-500/30 text-xs font-bold shrink-0">
                          <CheckCircle2 className="w-4 h-4" />
                          Delivered & OTP Verified
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 p-3 rounded-2xl">
                          <input
                            type="text"
                            placeholder="Token"
                            value={tokenInputs[task.order_id] ?? task.package_token}
                            onChange={(e) =>
                              setTokenInputs((p) => ({
                                ...p,
                                [task.order_id]: e.target.value.toUpperCase(),
                              }))
                            }
                            className="w-24 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold uppercase"
                          />
                          {!task.otp_verified && (
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              placeholder="Customer OTP"
                              value={otpInputs[task.order_id] ?? ''}
                              onChange={(e) =>
                                setOtpInputs((p) => ({
                                  ...p,
                                  [task.order_id]: e.target.value,
                                }))
                              }
                              className="w-32 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold tracking-widest"
                            />
                          )}
                          <button
                            onClick={() => void handleVerifyAndDeliver(task)}
                            disabled={busyOrderId === task.order_id}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-fresh-600 hover:bg-fresh-700 text-white text-xs font-bold shadow-xs disabled:opacity-60"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            {busyOrderId === task.order_id
                              ? 'Verifying...'
                              : 'Verify OTP & Complete'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
