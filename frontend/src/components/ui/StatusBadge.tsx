import React from 'react';

interface StatusBadgeProps {
  status: string;
}

const STYLE_MAP: Record<string, string> = {
  OPEN: 'bg-instamart-50 text-instamart-700 border-instamart-200',
  GROUP_FULL: 'bg-amber-50 text-amber-800 border-amber-200',
  PAYMENT_PENDING: 'bg-orange-100 text-orange-800 border-orange-300',
  CONFIRMED: 'bg-fresh-50 text-fresh-700 border-fresh-500/30',
  PACKING: 'bg-instamart-50 text-instamart-700 border-instamart-200',
  PACKED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  OUT_FOR_DELIVERY: 'bg-brand-50 text-brand-700 border-brand-200',
  COMPLETED: 'bg-fresh-100 text-fresh-700 border-fresh-500/40',
  DELIVERED: 'bg-fresh-100 text-fresh-700 border-fresh-500/40',
  PAID: 'bg-fresh-100 text-fresh-700 border-fresh-500/40',
  PENDING: 'bg-slate-100 text-slate-700 border-slate-200',
  FAILED: 'bg-red-50 text-red-700 border-red-200',
  EXPIRED: 'bg-slate-100 text-slate-600 border-slate-200',
  CANCELLED: 'bg-red-50 text-red-700 border-red-200',
  REFUNDED: 'bg-sky-50 text-sky-700 border-sky-200',
  ACCEPTED: 'bg-fresh-100 text-fresh-700 border-fresh-500/30',
  DECLINED: 'bg-red-50 text-red-700 border-red-200',
};

const LABEL_MAP: Record<string, string> = {
  CONFIRMED: 'Order Confirmed',
  PACKING: 'Preparing Your Order',
  PACKED: 'Prepared & Packed',
  OUT_FOR_DELIVERY: 'Out for Delivery',
  DELIVERED: 'Delivered',
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status }) => {
  const cls = STYLE_MAP[status] ?? 'bg-slate-100 text-slate-700 border-slate-200';
  const label = LABEL_MAP[status] ?? status.replace(/_/g, ' ');
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${cls}`}
    >
      {label}
    </span>
  );
};
