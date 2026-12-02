import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  CheckCircle2,
  KeyRound,
  MapPin,
  MessageSquare,
  Package,
  Truck,
} from 'lucide-react';
import { DeliveryTimeline } from '../components/DeliveryTimeline';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useSocket } from '../context/SocketContext';
import { api } from '../lib/api';
import { formatCurrency, formatDateTime } from '../lib/format';
import { OrderDetail } from '../types';

export const OrderConfirmationPage: React.FC = () => {
  const { groupId } = useParams<{ groupId: string }>();
  const { socket, refreshNotifications } = useSocket();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);

  const loadOrder = useCallback(async () => {
    try {
      const res = await api.get<{ orders: OrderDetail[] }>('/orders');
      const match = groupId
        ? res.data.orders.find((o) => o.group_id === groupId || o.id === groupId)
        : res.data.orders[0];
      setOrder(match ?? null);
      void refreshNotifications();
    } finally {
      setLoading(false);
    }
  }, [groupId, refreshNotifications]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  useEffect(() => {
    if (!order || order.status === 'DELIVERED') return;
    const id = setInterval(() => {
      void loadOrder();
    }, 3000);
    return () => clearInterval(id);
  }, [order, loadOrder]);

  useEffect(() => {
    if (!socket) return;
    const refresh = () => void loadOrder();
    socket.on('delivery:updated', refresh);
    socket.on('delivery:completed', refresh);
    return () => {
      socket.off('delivery:updated', refresh);
      socket.off('delivery:completed', refresh);
    };
  }, [socket, loadOrder]);

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <div className="h-72 rounded-3xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-3">
        <p className="text-base font-bold text-slate-900">Order confirmation not available yet</p>
        <Link to="/orders" className="text-sm font-semibold text-brand-600">
          Go to Order History
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      <div className="bg-gradient-to-br from-fresh-600 to-emerald-600 text-white rounded-3xl p-6 sm:p-8 shadow-sm space-y-3">
        <div className="flex items-center gap-3">
          <CheckCircle2 className="w-9 h-9 shrink-0" />
          <div>
            <h1 className="text-2xl font-extrabold">Order Confirmed!</h1>
            <p className="text-xs text-fresh-100">
              Placed on {formatDateTime(order.created_at)} • Order ID #{order.id.slice(0, 8)}
            </p>
          </div>
        </div>
        <p className="text-sm text-white/95">
          Your groceries are being packed separately with your unique package token. Share your
          private OTP only with the delivery partner when your package arrives.
        </p>
      </div>

      {/* Live Delivery Progress Timeline */}
      <DeliveryTimeline status={order.status} createdAt={order.created_at} />

      {/* Private Token & Private OTP Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
            <Package className="w-4 h-4 text-brand-600" />
            Your Unique Package Token
          </div>
          <p className="text-3xl font-extrabold tracking-widest text-slate-900">
            {order.package_token ?? 'Pending'}
          </p>
          <p className="text-xs text-slate-500">
            Printed on your sealed package so it stays separate from group members.
          </p>
        </div>

        <div className="bg-brand-50/70 rounded-3xl border border-brand-200 p-5 shadow-xs space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-brand-700">
            <KeyRound className="w-4 h-4" />
            Private Delivery OTP
          </div>
          <p className="text-3xl font-extrabold tracking-widest text-brand-700 tabular-nums">
            {order.delivery_otp ?? '••••••'}
          </p>
          <p className="text-xs text-brand-800/80">
            Private to you only. Never shared with other group members.
          </p>
        </div>
      </div>

      {/* Order Details */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <MapPin className="w-4 h-4 text-brand-600" />
            {order.address_line}
          </div>
          <StatusBadge status={order.status} />
        </div>

        <div className="divide-y divide-slate-100 border-t border-b border-slate-100 py-2">
          {order.items.map((it) => (
            <div key={it.id} className="py-2 flex justify-between text-sm">
              <span>
                <span className="font-semibold text-slate-800">{it.product_name}</span>{' '}
                <span className="text-xs text-slate-500">× {it.quantity}</span>
              </span>
              <span className="font-bold text-slate-900">
                {formatCurrency(Number(it.unit_price) * Number(it.quantity))}
              </span>
            </div>
          ))}
        </div>

        <div className="space-y-1.5 text-xs text-slate-600">
          <div className="flex justify-between">
            <span>Products Subtotal</span>
            <span>{formatCurrency(order.product_subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>
              {order.delivery_type === 'INDIVIDUAL' || !order.group_id
                ? 'Individual Delivery Charges'
                : 'Shared Delivery Charges Share'}
            </span>
            <span>{formatCurrency(order.shared_charge_share)}</span>
          </div>
          {order.cancellation_fee_paid > 0 && (
            <div className="flex justify-between text-red-700">
              <span>Prior Cancellation Fee Settled</span>
              <span>{formatCurrency(order.cancellation_fee_paid)}</span>
            </div>
          )}
          <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-1">
            <span>Total Paid (Simulated)</span>
            <span>{formatCurrency(order.individual_total)}</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 pt-2">
          <Link
            to={`/tracking/${order.id}`}
            className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm py-3 rounded-2xl"
          >
            <Truck className="w-4 h-4" />
            Track Delivery
          </Link>
          {order.group_id && (
            <Link
              to={`/groups/${order.group_id}/chat`}
              className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm py-3 rounded-2xl"
            >
              <MessageSquare className="w-4 h-4" />
              Group Chat
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};
