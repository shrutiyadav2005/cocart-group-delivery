import React from 'react';
import { CheckCircle2, ChefHat, PackageCheck, Truck } from 'lucide-react';
import { formatTimeOnly } from '../lib/format';

interface DeliveryTimelineProps {
  status: string;
  createdAt?: string;
}

const STAGES = [
  {
    key: 'CONFIRMED',
    label: 'Order Confirmed',
    description: 'Payment received & unique package token assigned',
    icon: PackageCheck,
  },
  {
    key: 'PACKING',
    label: 'Preparing Your Order',
    description: 'Items are being picked, quality-checked & sealed',
    icon: ChefHat,
  },
  {
    key: 'OUT_FOR_DELIVERY',
    label: 'Out for Delivery',
    description: 'Rider is heading to your delivery address',
    icon: Truck,
  },
  {
    key: 'DELIVERED',
    label: 'Delivered',
    description: 'Order completed — you can place a new order anytime',
    icon: CheckCircle2,
  },
] as const;

function getStageIndex(status: string): number {
  switch (status) {
    case 'CONFIRMED':
      return 0;
    case 'PACKING':
    case 'PACKED':
      return 1;
    case 'OUT_FOR_DELIVERY':
      return 2;
    case 'DELIVERED':
      return 3;
    default:
      return 0;
  }
}

export const DeliveryTimeline: React.FC<DeliveryTimelineProps> = ({ status, createdAt }) => {
  const currentIdx = getStageIndex(status);
  const nextIdx = currentIdx < STAGES.length - 1 ? currentIdx + 1 : -1;

  return (
    <div className="bg-white rounded-2xl border border-instamart-100 p-5 shadow-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-instamart-600">
            Live Delivery Progress
          </p>
          <h3 className="text-base font-extrabold text-slate-900 mt-0.5">
            Current Status: {STAGES[currentIdx]?.label ?? 'Order Confirmed'}
          </h3>
        </div>
        {createdAt && (
          <span className="text-[11px] font-semibold text-slate-500">
            Ordered at {formatTimeOnly(createdAt)}
          </span>
        )}
      </div>

      <div className="space-y-3">
        {STAGES.map((stage, idx) => {
          const Icon = stage.icon;
          const isCompleted = idx < currentIdx || (idx === 3 && currentIdx === 3);
          const isCurrent = idx === currentIdx && !(idx === 3 && currentIdx === 3);
          const isNext = idx === nextIdx;

          return (
            <div key={stage.key} className="relative flex items-start gap-3.5">
              {/* Vertical Connector */}
              {idx < STAGES.length - 1 && (
                <div
                  className={`absolute left-[17px] top-9 w-0.5 h-[calc(100%-8px)] ${
                    idx < currentIdx ? 'bg-fresh-500' : 'bg-slate-200'
                  }`}
                />
              )}

              {/* Stage Icon */}
              <div
                className={`relative z-10 w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border transition ${
                  isCompleted
                    ? 'bg-fresh-500 border-fresh-500 text-white shadow-xs'
                    : isCurrent
                      ? 'bg-instamart-700 border-instamart-700 text-white ring-4 ring-instamart-100 shadow-sm'
                      : isNext
                        ? 'bg-brand-50 border-brand-200 text-brand-600'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>

              {/* Stage Copy */}
              <div className="flex-1 min-w-0 pb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-sm font-bold ${
                      isCompleted || isCurrent
                        ? 'text-slate-900'
                        : isNext
                          ? 'text-slate-800'
                          : 'text-slate-400'
                    }`}
                  >
                    {stage.label}
                  </span>

                  {isCompleted && (
                    <span className="px-2 py-0.5 rounded-full bg-fresh-50 text-fresh-700 border border-fresh-500/30 text-[10px] font-bold">
                      Completed
                    </span>
                  )}
                  {isCurrent && (
                    <span className="px-2 py-0.5 rounded-full bg-instamart-50 text-instamart-700 border border-instamart-200 text-[10px] font-bold animate-pulse">
                      In Progress
                    </span>
                  )}
                  {isNext && (
                    <span className="px-2 py-0.5 rounded-full bg-brand-50 text-brand-700 border border-brand-200 text-[10px] font-bold">
                      Next Stage
                    </span>
                  )}
                </div>
                <p
                  className={`text-xs mt-0.5 ${
                    isCompleted || isCurrent || isNext ? 'text-slate-600' : 'text-slate-400'
                  }`}
                >
                  {stage.description}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
