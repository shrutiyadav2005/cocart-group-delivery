import React, { useCallback, useEffect, useState } from 'react';
import { Box, CheckCircle2, MapPin, PackageCheck, RefreshCw } from 'lucide-react';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useSocket } from '../context/SocketContext';
import { api, extractErrorMessage } from '../lib/api';
import { formatCurrency, formatDateTime } from '../lib/format';

interface AdminOrderRow {
  id: string;
  user_id: string;
  member_name: string;
  member_phone: string;
  address_line: string;
  individual_total: number;
  status: string;
  created_at: string;
  package_id: string | null;
  token: string | null;
  packing_status: string | null;
  delivery_status: string | null;
  items: Array<{ id: string; product_name: string; quantity: number; unit_price: number }>;
}

interface AdminGroupOrder {
  group_id: string;
  title: string | null;
  status: string;
  creator_name: string;
  created_at: string;
  orders: AdminOrderRow[];
}

export const PackagingAdminPage: React.FC = () => {
  const { socket, pushToast } = useSocket();
  const [groups, setGroups] = useState<AdminGroupOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    try {
      const res = await api.get<{ groups: AdminGroupOrder[] }>('/admin/group-orders');
      setGroups(res.data.groups);
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    if (!socket) return;
    const refresh = () => void loadOrders();
    socket.on('order:confirmed', refresh);
    socket.on('delivery:updated', refresh);
    socket.on('delivery:completed', refresh);
    return () => {
      socket.off('order:confirmed', refresh);
      socket.off('delivery:updated', refresh);
      socket.off('delivery:completed', refresh);
    };
  }, [socket, loadOrders]);

  const handleAssignToken = async (orderId: string) => {
    setBusyId(orderId);
    try {
      const res = await api.post<{ token: string }>('/admin/packages/assign-token', {
        order_id: orderId,
      });
      pushToast({ title: `Assigned Token ${res.data.token}`, variant: 'success' });
      await loadOrders();
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkPacked = async (packageId: string) => {
    setBusyId(packageId);
    try {
      const res = await api.patch<{ token: string }>(`/admin/packages/${packageId}/packed`);
      pushToast({ title: `Package ${res.data.token} marked PACKED!`, variant: 'success' });
      await loadOrders();
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-instamart-900 via-instamart-700 to-instamart-600 text-white rounded-3xl p-6 shadow-md">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-brand-500 text-white flex items-center justify-center shadow-sm">
            <Box className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-white">Packaging & Admin Dashboard</h1>
            <p className="text-xs text-instamart-100">
              Pack each group member&apos;s order separately and seal with their unique package token
            </p>
          </div>
        </div>
        <button
          onClick={() => void loadOrders()}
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
          No confirmed group orders waiting for packaging yet.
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
                    <StatusBadge status={g.status} />
                  </div>
                  <p className="text-xs text-slate-500">
                    Group ID: {g.group_id} • Host: {g.creator_name} • {formatDateTime(g.created_at)}
                  </p>
                </div>
                <span className="text-xs font-bold text-slate-600">
                  {g.orders.length} individual sealed packages
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {g.orders.map((ord) => (
                  <div key={ord.id} className="p-6 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-bold text-slate-900">
                            {ord.member_name}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-lg bg-slate-900 text-white text-xs font-extrabold tracking-wider">
                            TOKEN: {ord.token ?? 'UNASSIGNED'}
                          </span>
                          <StatusBadge status={ord.packing_status ?? 'PENDING'} />
                          <StatusBadge status={ord.delivery_status ?? 'PENDING'} />
                        </div>
                        <p className="text-xs text-slate-500 flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-brand-600" />
                          {ord.address_line} • Order #{ord.id.slice(0, 8)} • Phone: {ord.member_phone}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {ord.packing_status !== 'PACKED' && (
                          <button
                            onClick={() => void handleAssignToken(ord.id)}
                            disabled={busyId === ord.id}
                            className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700"
                          >
                            Regenerate Token
                          </button>
                        )}
                        {ord.package_id && ord.packing_status !== 'PACKED' ? (
                          <button
                            onClick={() => void handleMarkPacked(ord.package_id!)}
                            disabled={busyId === ord.package_id}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-fresh-600 hover:bg-fresh-700 text-white text-xs font-bold shadow-xs"
                          >
                            <PackageCheck className="w-4 h-4" />
                            Mark Packed
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-fresh-700">
                            <CheckCircle2 className="w-4 h-4" />
                            Sealed & Packed
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Member's Individual Products */}
                    <div className="bg-slate-50 rounded-2xl border border-slate-200/70 p-3.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                        Items to Pack ({formatCurrency(ord.individual_total)})
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {ord.items.map((it) => (
                          <div
                            key={it.id}
                            className="bg-white rounded-xl border border-slate-200 px-3 py-2 flex items-center justify-between text-xs"
                          >
                            <span className="font-semibold text-slate-800 truncate pr-2">
                              {it.product_name}
                            </span>
                            <span className="font-extrabold text-brand-700 shrink-0">
                              × {it.quantity}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
