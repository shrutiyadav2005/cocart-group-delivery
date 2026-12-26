import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  LogOut,
  MessageSquare,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { GroupChatPanel } from '../components/GroupChatPanel';
import { CountdownTimer } from '../components/ui/CountdownTimer';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useSocket } from '../context/SocketContext';
import { api, extractErrorMessage } from '../lib/api';
import { formatCurrency } from '../lib/format';
import { PaymentSummary } from '../types';

export const FinalPaymentPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { refreshMe } = useAuth();
  const { refreshCart } = useCart();
  const { socket, pushToast } = useSocket();
  const navigate = useNavigate();

  const [summary, setSummary] = useState<PaymentSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState<'SUCCESS' | 'FAILED' | 'LEAVE' | null>(null);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);

  const loadSummary = useCallback(async () => {
    if (!id) return;
    try {
      setError(null);
      const res = await api.get<PaymentSummary>(`/groups/${id}/payment-summary`);
      setSummary(res.data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    if (!socket || !id) return;
    socket.emit('group:join-room', id);

    const refresh = () => void loadSummary();
    const onOrderConfirmed = () => {
      void loadSummary();
      void refreshCart();
      void refreshMe();
    };

    socket.on('payment:updated', refresh);
    socket.on('payment:completed', refresh);
    socket.on('group:updated', refresh);
    socket.on('order:confirmed', onOrderConfirmed);

    return () => {
      socket.off('payment:updated', refresh);
      socket.off('payment:completed', refresh);
      socket.off('group:updated', refresh);
      socket.off('order:confirmed', onOrderConfirmed);
    };
  }, [socket, id, loadSummary, refreshCart, refreshMe]);

  const handleSimulatePayment = async (outcome: 'SUCCESS' | 'FAILED') => {
    if (!id) return;
    setPaying(outcome);
    try {
      const idempotencyKey = `${id}-${outcome}-${summary?.payment?.id ?? 'pay'}`;
      const res = await api.post<{
        payment: { payment_status: string; payment_reference: string | null };
        group_cancelled: boolean;
        order_confirmed: boolean;
      }>('/payments/simulate', {
        group_id: id,
        simulate_outcome: outcome,
        idempotency_key: idempotencyKey,
      });

      await Promise.all([loadSummary(), refreshMe(), refreshCart()]);

      if (outcome === 'SUCCESS') {
        pushToast({
          title: 'Simulated Payment Successful!',
          message: `Ref: ${res.data.payment.payment_reference ?? 'Recorded'}`,
          variant: 'success',
        });
        if (res.data.order_confirmed) {
          navigate(`/orders/confirmation/${id}`);
        }
      } else {
        pushToast({
          title: 'Simulated Payment Failed',
          message: res.data.group_cancelled
            ? 'Group cancelled (< 2 paying members). Paid members refunded.'
            : 'You were removed from the payment process with no cancellation fee.',
          variant: 'info',
        });
      }
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
      void loadSummary();
    } finally {
      setPaying(null);
    }
  };

  const handleWithdrawAfterDeadline = async () => {
    if (!id) return;
    setPaying('LEAVE');
    try {
      const res = await api.post<{ cancellation_fee_charged: number }>(`/groups/${id}/leave`);
      await refreshMe();
      setConfirmWithdraw(false);
      pushToast({
        title: 'Withdrew from group',
        message: `Cancellation fee of ${formatCurrency(res.data.cancellation_fee_charged)} saved as PENDING for your next order.`,
        variant: 'info',
      });
      await loadSummary();
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setPaying(null);
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12">
        <div className="h-72 rounded-3xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-3">
        <p className="text-base font-bold text-slate-900">{error ?? 'Payment summary not found'}</p>
        <Link to="/groups/discover" className="text-sm font-semibold text-brand-600">
          Back to Groups
        </Link>
      </div>
    );
  }

  const paymentStatus = summary.payment?.payment_status ?? 'PENDING';
  const canPay =
    summary.group_status === 'PAYMENT_PENDING' &&
    summary.membership_status === 'ACTIVE' &&
    paymentStatus === 'PENDING';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      {/* Header + 5-Minute Countdown */}
      <div className="bg-white rounded-3xl border border-instamart-100 p-6 shadow-card flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <StatusBadge status={summary.group_status} />
            <span className="text-xs font-semibold text-slate-500">
              Individual Payment Stage • Simulated Gateway
            </span>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            Final Individual Payment — {summary.member_name}
          </h1>
          <p className="text-xs text-slate-500">
            All participating members must pay within the fixed 5-minute window to confirm the
            group order.
          </p>
        </div>

        <div className="flex flex-col sm:items-end gap-2">
          {summary.group_status === 'PAYMENT_PENDING' && summary.payment_deadline && (
            <CountdownTimer
              targetIso={summary.payment_deadline}
              serverTimeIso={summary.server_time}
              label="Payment closes in"
              urgentBelowSeconds={90}
              size="lg"
              onExpire={() => void loadSummary()}
            />
          )}

          {(summary.group_status === 'CONFIRMED' || summary.group_status === 'COMPLETED') && (
            <Link
              to={`/orders/confirmation/${summary.group_id}`}
              className="inline-flex items-center gap-2 bg-fresh-600 hover:bg-fresh-700 text-white font-bold text-sm px-5 py-3 rounded-2xl shadow-sm"
            >
              View Order Confirmation, Token & OTP
              <ArrowRight className="w-4 h-4" />
            </Link>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Individual Breakdown + Simulated Payment Actions */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Your Individual Payment Breakdown</h2>
              <StatusBadge status={paymentStatus} />
            </div>

            <div className="space-y-2.5 text-sm">
              <div className="flex justify-between text-slate-700">
                <span>Your Product Subtotal (Private)</span>
                <span className="font-bold text-slate-900">
                  {formatCurrency(summary.individual_product_subtotal)}
                </span>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5 text-xs text-slate-600">
                <p className="font-bold text-slate-800">
                  Group Shared Charges Pool ({formatCurrency(summary.applicable_charges.total_shared_charges)})
                </p>
                <div className="flex justify-between">
                  <span>Delivery Fee</span>
                  <span>{formatCurrency(summary.applicable_charges.delivery_fee)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Handling Charge</span>
                  <span>{formatCurrency(summary.applicable_charges.handling_charge)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Surge Charge</span>
                  <span>{formatCurrency(summary.applicable_charges.surge_charge)}</span>
                </div>
              </div>

              <div className="flex justify-between text-slate-700">
                <span>Your Equal Share of Shared Charges</span>
                <span className="font-bold text-fresh-700">
                  +{formatCurrency(summary.shared_charge_share)}
                </span>
              </div>

              {summary.cancellation_liability > 0 && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 space-y-1">
                  <div className="flex justify-between text-xs font-bold text-red-800">
                    <span>Pending Cancellation Fee Liability</span>
                    <span>+{formatCurrency(summary.cancellation_liability)}</span>
                  </div>
                  {summary.pending_cancellation_fees.map((f) => (
                    <div key={f.id} className="flex justify-between text-[11px] text-red-700">
                      <span>Unpaid withdrawal fee</span>
                      <span>{formatCurrency(f.amount)}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex justify-between items-baseline">
                <span className="text-base font-extrabold text-slate-900">
                  Final Payable Amount
                </span>
                <span className="text-2xl font-extrabold text-brand-600">
                  {formatCurrency(summary.final_payable_amount)}
                </span>
              </div>
            </div>

            {/* Simulated Payment Confirmation Receipt */}
            {paymentStatus === 'PAID' && summary.payment?.payment_reference && (
              <div className="p-4 rounded-2xl bg-fresh-50 border border-fresh-500/30 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-fresh-600 shrink-0 mt-0.5" />
                <div className="text-xs text-fresh-700">
                  <p className="font-bold text-sm">Simulated Payment Confirmed</p>
                  <p className="mt-0.5">
                    Transaction Ref: <strong>{summary.payment.payment_reference}</strong>
                  </p>
                  <p className="mt-0.5 opacity-85">
                    (Prototype simulation — not a real financial transaction)
                  </p>
                </div>
              </div>
            )}

            {paymentStatus === 'REFUNDED' && (
              <div className="p-4 rounded-2xl bg-sky-50 border border-sky-200 text-xs text-sky-900">
                <p className="font-bold">Simulated Refund Issued</p>
                <p className="mt-0.5">
                  Fewer than 2 members completed payment, so your simulated payment has been marked{' '}
                  <strong>REFUNDED</strong>.
                </p>
              </div>
            )}

            {(paymentStatus === 'FAILED' || paymentStatus === 'EXPIRED') && (
              <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-900">
                <p className="font-bold">Payment {paymentStatus}</p>
                <p className="mt-0.5">
                  You were removed from this payment round. No cancellation fee was created for
                  payment failure or timeout.
                </p>
              </div>
            )}

            {/* Payment Action Buttons */}
            {canPay && (
              <div className="space-y-3 pt-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    onClick={() => void handleSimulatePayment('SUCCESS')}
                    disabled={paying !== null}
                    className="flex items-center justify-center gap-2 bg-fresh-600 hover:bg-fresh-700 text-white font-bold py-3.5 px-4 rounded-2xl shadow-sm transition disabled:opacity-60"
                  >
                    <CreditCard className="w-4 h-4" />
                    {paying === 'SUCCESS'
                      ? 'Processing...'
                      : `Pay Now (${formatCurrency(summary.final_payable_amount)})`}
                  </button>

                  <button
                    onClick={() => void handleSimulatePayment('FAILED')}
                    disabled={paying !== null}
                    className="flex items-center justify-center gap-2 bg-white border border-red-200 hover:bg-red-50 text-red-600 font-bold py-3.5 px-4 rounded-2xl transition disabled:opacity-60"
                  >
                    <XCircle className="w-4 h-4" />
                    {paying === 'FAILED' ? 'Simulating...' : 'Simulate Payment Failure'}
                  </button>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <span className="text-[11px] text-slate-500 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-fresh-600" />
                    Simulated prototype payment (no real card charged)
                  </span>

                  {(() => {
                    const activeCount = summary.members_payment_progress.filter(
                      (m) => m.membership_status === 'ACTIVE'
                    ).length;
                    const feeWillApply = activeCount >= 3;
                    return !confirmWithdraw ? (
                      <button
                        onClick={() => setConfirmWithdraw(true)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-red-600 hover:text-red-700"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        {feeWillApply ? 'Withdraw (Fee applies)' : 'Withdraw (No fee)'}
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setConfirmWithdraw(false)}
                          className="text-xs font-semibold text-slate-500"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={() => void handleWithdrawAfterDeadline()}
                          disabled={paying === 'LEAVE'}
                          className="px-3 py-1 rounded-lg bg-red-600 text-white text-xs font-bold"
                        >
                          {feeWillApply
                            ? `Confirm (${formatCurrency(summary.shared_charge_share)} fee)`
                            : 'Confirm Withdraw (₹0 fee)'}
                        </button>
                      </div>
                    );
                  })()}
                </div>

                {confirmWithdraw && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>
                      {summary.members_payment_progress.filter(
                        (m) => m.membership_status === 'ACTIVE'
                      ).length >= 3 ? (
                        <>
                          Leaving a 3-member group after the joining deadline while the remaining
                          members continue records{' '}
                          <strong>{formatCurrency(summary.shared_charge_share)}</strong> as a
                          PENDING cancellation fee on your next order.
                        </>
                      ) : (
                        <>
                          Because only 2 members are in this group, leaving will cancel the group
                          and refund any paid member with <strong>₹0 cancellation fee</strong>.
                        </>
                      )}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Members Payment Status (No combined cart value) */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Group Payment Progress</h3>
            <div className="divide-y divide-slate-100">
              {summary.members_payment_progress.map((m) => (
                <div key={m.user_id} className="py-2.5 flex items-center justify-between text-sm">
                  <div>
                    <span className="font-semibold text-slate-800">{m.full_name}</span>
                    {m.membership_status !== 'ACTIVE' && (
                      <span className="ml-2 text-[11px] text-slate-400">
                        ({m.membership_status.replace(/_/g, ' ')})
                      </span>
                    )}
                  </div>
                  <StatusBadge status={m.payment_status} />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Embedded Real-Time Group Chat */}
        <div className="lg:col-span-5 space-y-3">
          <GroupChatPanel groupId={summary.group_id} />
          <div className="text-right">
            <Link
              to={`/groups/${summary.group_id}/chat`}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-600 hover:text-brand-700"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Open Full-Screen Group Chat
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
