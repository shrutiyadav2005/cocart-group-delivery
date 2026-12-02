import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Package } from 'lucide-react';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useSocket } from '../context/SocketContext';
import { api } from '../lib/api';
import { formatCurrency, formatDateTime } from '../lib/format';
import { OrderDetail } from '../types';

export const OrderHistoryPage: React.FC = () => {
  const { socket } = useSocket();
  const [orders, setOrders] = useState<OrderDetail[]>([]);
  const [loading, setLoading] = useState(true);

  const loadOrders = useCallback(async () => {
    try {
      const res = await api.get<{ orders: OrderDetail[] }>('/orders');
      setOrders(res.data.orders);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    const hasInProgress = orders.some((o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED');
    if (!hasInProgress) return;
    const id = setInterval(() => {
      void loadOrders();
    }, 3000);
    return () => clearInterval(id);
  }, [orders, loadOrders]);

  useEffect(() => {
    if (!socket) return;
    const refresh = () => void loadOrders();
    socket.on('delivery:updated', refresh);
    socket.on('delivery:completed', refresh);
    return () => {
      socket.off('delivery:updated', refresh);
      socket.off('delivery:completed', refresh);
    };
  }, [socket, loadOrders]);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Order History</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Track active group deliveries, view your package tokens, and inspect past receipts
        </p>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((n) => (
            <div key={n} className="h-36 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-3 shadow-xs">
          <Package className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-700">No confirmed orders yet</p>
          <Link
            to="/"
            className="inline-block px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold"
          >
            Start Shopping
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((o) => (
            <div
              key={o.id}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-slate-900">
                      Token: {o.package_token ?? 'Pending'}
                    </span>
                    <StatusBadge status={o.status} />
                    <span className="px-2 py-0.5 rounded-full bg-instamart-50 text-instamart-700 border border-instamart-100 text-[10px] font-bold">
                      {o.delivery_type === 'INDIVIDUAL' || !o.group_id
                        ? 'Individual Delivery'
                        : 'Group Delivery'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {o.delivery_type === 'INDIVIDUAL' || !o.group_id
                      ? 'Individual Order'
                      : o.group_title ?? 'Group Delivery'}{' '}
                    • {formatDateTime(o.created_at)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-base font-extrabold text-slate-900">
                    {formatCurrency(o.individual_total)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {o.items.length} {o.items.length === 1 ? 'item' : 'items'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
                <span className="text-slate-600 truncate max-w-md">{o.address_line}</span>
                <div className="flex items-center gap-3">
                  {o.group_id && (
                    <Link
                      to={`/groups/${o.group_id}/chat`}
                      className="font-bold text-slate-700 hover:text-slate-900"
                    >
                      Group Chat
                    </Link>
                  )}
                  <Link
                    to={`/tracking/${o.id}`}
                    className="inline-flex items-center gap-1 font-bold text-brand-600 hover:text-brand-700"
                  >
                    Track & View OTP
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
