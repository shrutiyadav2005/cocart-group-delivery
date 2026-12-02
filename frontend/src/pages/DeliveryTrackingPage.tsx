import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, MapPin, MessageSquare } from 'lucide-react';
import { DeliveryTimeline } from '../components/DeliveryTimeline';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useSocket } from '../context/SocketContext';
import { api, extractErrorMessage } from '../lib/api';
import { formatCurrency, formatDateTime } from '../lib/format';
import { OrderDetail } from '../types';

export const DeliveryTrackingPage: React.FC = () => {
  const { orderId } = useParams<{ orderId: string }>();
  const { socket, refreshNotifications } = useSocket();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOrder = useCallback(async () => {
    if (!orderId) return;
    try {
      setError(null);
      const res = await api.get<{ order: OrderDetail }>(`/orders/${orderId}`);
      setOrder(res.data.order);
      void refreshNotifications();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [orderId, refreshNotifications]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  useEffect(() => {
    if (!order || order.status === 'DELIVERED') return;
    const id = setInterval(() => {
      void loadOrder();
    }, 2000);
    return () => clearInterval(id);
  }, [order, loadOrder]);

  useEffect(() => {
    if (!socket || !order) return;
    if (order.group_id) {
      socket.emit('group:join-room', order.group_id);
    }
    const refresh = () => void loadOrder();
    socket.on('package:packed', refresh);
    socket.on('delivery:updated', refresh);
    socket.on('delivery:completed', refresh);
    return () => {
      socket.off('package:packed', refresh);
      socket.off('delivery:updated', refresh);
      socket.off('delivery:completed', refresh);
    };
  }, [socket, order, loadOrder]);

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <div className="h-72 rounded-3xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-3">
        <p className="text-base font-bold text-slate-900">{error ?? 'Order not found'}</p>
        <Link to="/orders" className="text-sm font-semibold text-brand-600">
          Back to Order History
        </Link>
      </div>
    );
  }

  const isDelivered =
    order.status === 'DELIVERED' || order.delivery_status === 'DELIVERED';
  const isOtpVerified = Boolean(order.otp_verified_at);
  const isIndividual = order.delivery_type === 'INDIVIDUAL' || !order.group_id;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      <div className="flex items-center justify-between">
        <Link
          to="/orders"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Orders
        </Link>
        {order.group_id && (
          <Link
            to={`/groups/${order.group_id}/chat`}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-600"
          >
            <MessageSquare className="w-4 h-4" />
            Group Chat
          </Link>
        )}
      </div>

      {/* Main Tracking Card */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              {isIndividual ? 'Individual Delivery Tracking' : 'Group Order Delivery Tracking'}
            </p>
            <h1 className="text-2xl font-extrabold text-slate-900 mt-0.5">
              Package Token: {order.package_token ?? 'Pending'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Order #{order.id.slice(0, 8)}
              {order.group_status ? ` • Group Status: ${order.group_status}` : ' • Individual Order'}
            </p>
          </div>
          <StatusBadge status={order.status} />
        </div>

        {!isDelivered && (
          <div className="p-3.5 rounded-2xl bg-instamart-50/70 border border-instamart-100 text-xs text-slate-700">
            <strong>Simulated Delivery Active:</strong> Your order automatically progresses from{' '}
            <strong>Order Confirmed</strong> → <strong>Preparing Your Order</strong> (5s) →{' '}
            <strong>Out for Delivery</strong> (+10s) → <strong>Delivered</strong> (+15s), after
            which you can immediately place a new order.
          </div>
        )}

        {/* Interactive Delivery Timeline */}
        <DeliveryTimeline status={order.status} createdAt={order.created_at} />

        {/* Token + Private OTP */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <p className="text-xs font-semibold text-slate-500">Delivery Address</p>
            <p className="text-sm font-bold text-slate-900 mt-1 flex items-start gap-1.5">
              <MapPin className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />
              {order.address_line}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-brand-50 border border-brand-200">
            <p className="text-xs font-semibold text-brand-700">Your Private Delivery OTP</p>
            <p className="text-2xl font-extrabold tracking-widest text-brand-700 mt-0.5 tabular-nums">
              {order.delivery_otp ?? '••••••'}
            </p>
            <p className="text-[11px] text-brand-800/80 mt-0.5">
              {isOtpVerified
                ? `Verified at ${formatDateTime(order.otp_verified_at)}`
                : 'Show this OTP only to the delivery partner at handoff'}
            </p>
          </div>
        </div>

        {order.group_status === 'COMPLETED' && (
          <div className="p-4 rounded-2xl bg-fresh-50 border border-fresh-500/30 text-sm text-fresh-700 font-semibold">
            All members in your group have received their packages! Group delivery is completed and
            chat is now read-only.
          </div>
        )}

        {/* Items */}
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Package Contents ({formatCurrency(order.individual_total)} total)
          </p>
          <div className="divide-y divide-slate-100">
            {order.items.map((it) => (
              <div key={it.id} className="py-2 flex justify-between text-sm">
                <span className="text-slate-700">
                  {it.product_name} × {it.quantity}
                </span>
                <span className="font-semibold text-slate-900">
                  {formatCurrency(Number(it.unit_price) * Number(it.quantity))}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
