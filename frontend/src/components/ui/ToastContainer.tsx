import React from 'react';
import { CheckCircle2, Info, AlertCircle, X } from 'lucide-react';
import { useSocket } from '../../context/SocketContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useSocket();

  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-16 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-2 sm:px-0">
      {toasts.map((t) => {
        const Icon =
          t.variant === 'success'
            ? CheckCircle2
            : t.variant === 'error'
              ? AlertCircle
              : Info;
        const colorClasses =
          t.variant === 'success'
            ? 'border-fresh-500/30 bg-white text-slate-900'
            : t.variant === 'error'
              ? 'border-red-300 bg-red-50 text-red-900'
              : 'border-brand-200 bg-white text-slate-900';

        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-2xl border p-3.5 shadow-lg transition-all ${colorClasses}`}
          >
            <Icon
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                t.variant === 'success'
                  ? 'text-fresh-600'
                  : t.variant === 'error'
                    ? 'text-red-600'
                    : 'text-brand-600'
              }`}
            />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold">{t.title}</p>
              {t.message && <p className="text-xs text-slate-600 mt-0.5">{t.message}</p>}
            </div>
            <button
              onClick={() => dismissToast(t.id)}
              className="text-slate-400 hover:text-slate-600 p-0.5"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
