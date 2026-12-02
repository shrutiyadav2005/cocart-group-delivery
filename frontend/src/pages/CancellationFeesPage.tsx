import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CreditCard } from 'lucide-react';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { api, extractErrorMessage } from '../lib/api';
import { formatCurrency, formatDateTime } from '../lib/format';
import { CancellationFee } from '../types';

export const CancellationFeesPage: React.FC = () => {
  const { refreshMe } = useAuth();
  const { pushToast } = useSocket();
  const [fees, setFees] = useState<CancellationFee[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [paidTotal, setPaidTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadFees = useCallback(async () => {
    try {
      const res = await api.get<{
        fees: CancellationFee[];
        total_pending_amount: number;
        total_paid_amount: number;
      }>('/cancellation-fees');
      setFees(res.data.fees);
      setPendingTotal(res.data.total_pending_amount);
      setPaidTotal(res.data.total_paid_amount);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFees();
  }, [loadFees]);

  const handleSettle = async (simulateSuccess: boolean) => {
    setBusy(true);
    try {
      const res = await api.post<{ collected: boolean; message: string }>(
        '/cancellation-fees/collect',
        { simulate_success: simulateSuccess }
      );
      await Promise.all([loadFees(), refreshMe()]);
      pushToast({
        title: res.data.collected ? 'Cancellation Fees Paid' : 'Fees Remain Pending',
        message: res.data.message,
        variant: res.data.collected ? 'success' : 'error',
      });
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">Cancellation Fee History</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Fees apply only when withdrawing voluntarily after a group&apos;s joining deadline closes.
        </p>
      </div>

      {/* Summary Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div
          className={`rounded-2xl border p-5 ${
            pendingTotal > 0 ? 'bg-red-50 border-red-200' : 'bg-white border-slate-200'
          }`}
        >
          <p className="text-xs font-semibold text-slate-500">Total Pending Liability</p>
          <p
            className={`text-2xl font-extrabold mt-1 ${
              pendingTotal > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {formatCurrency(pendingTotal)}
          </p>
          {pendingTotal > 0 && (
            <div className="flex flex-wrap gap-2 mt-3">
              <button
                onClick={() => void handleSettle(true)}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-fresh-600 hover:bg-fresh-700 text-white text-xs font-bold"
              >
                <CreditCard className="w-3.5 h-3.5" />
                Pay Pending Now (Sim)
              </button>
              <button
                onClick={() => void handleSettle(false)}
                disabled={busy}
                className="px-3 py-2 rounded-xl bg-white border border-red-200 text-red-700 text-xs font-bold"
              >
                Test Failed Payment
              </button>
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <p className="text-xs font-semibold text-slate-500">Total Settled Fees</p>
          <p className="text-2xl font-extrabold text-fresh-700 mt-1">
            {formatCurrency(paidTotal)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Settled fees are permanently marked PAID and never charged twice.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="h-40 bg-white rounded-2xl border border-slate-200 animate-pulse" />
      ) : fees.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-2">
          <CheckCircle2 className="w-9 h-9 text-fresh-600 mx-auto" />
          <p className="text-sm font-bold text-slate-800">No cancellation fees on your account</p>
          <p className="text-xs text-slate-500">
            Leaving before the joining timer expires is always free.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-slate-200 divide-y divide-slate-100 overflow-hidden shadow-xs">
          {fees.map((f) => (
            <div key={f.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle
                  className={`w-5 h-5 shrink-0 mt-0.5 ${
                    f.status === 'PENDING' ? 'text-red-600' : 'text-fresh-600'
                  }`}
                />
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {f.group_title ?? `Group #${f.group_id.slice(0, 8)}`}
                  </p>
                  <p className="text-xs text-slate-500">
                    Recorded {formatDateTime(f.created_at)}
                    {f.payment_reference ? ` • Ref: ${f.payment_reference}` : ''}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-base font-extrabold text-slate-900">
                  {formatCurrency(f.amount)}
                </span>
                <StatusBadge status={f.status} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
