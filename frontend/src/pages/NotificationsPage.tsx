import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Check, CheckCheck, X } from 'lucide-react';
import { useSocket } from '../context/SocketContext';
import { api, extractErrorMessage } from '../lib/api';
import { formatCurrency, formatDateTime } from '../lib/format';

export const NotificationsPage: React.FC = () => {
  const { notifications, markNotificationRead, markAllRead, refreshNotifications, pushToast } =
    useSocket();
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleRequestAction = async (
    notifId: string,
    requestId: string,
    action: 'approve' | 'decline'
  ) => {
    setBusyId(notifId);
    try {
      await api.patch(`/join-requests/${requestId}/${action}`);
      await markNotificationRead(notifId);
      await refreshNotifications();
      pushToast({
        title: action === 'approve' ? 'Member approved!' : 'Request declined',
        variant: action === 'approve' ? 'success' : 'info',
      });
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Notifications</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time join requests, payment alerts, and delivery updates
          </p>
        </div>
        {notifications.some((n) => !n.is_read) && (
          <button
            onClick={() => void markAllRead()}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-600 hover:text-brand-700 bg-white border border-slate-200 px-3 py-2 rounded-xl"
          >
            <CheckCheck className="w-4 h-4" />
            Mark all read
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-2 shadow-xs">
          <Bell className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-700">No notifications yet</p>
          <p className="text-xs text-slate-500">
            Join requests, approvals, and delivery updates will appear here in real time.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => {
            const meta = n.metadata ?? {};
            const requestId = typeof meta.request_id === 'string' ? meta.request_id : null;
            const groupId = typeof meta.group_id === 'string' ? meta.group_id : null;
            const reqName = typeof meta.requester_name === 'string' ? meta.requester_name : null;
            const reqCart =
              typeof meta.requester_cart_value === 'number' ? meta.requester_cart_value : null;

            return (
              <div
                key={n.id}
                className={`rounded-2xl border p-4 shadow-xs transition ${
                  n.is_read ? 'bg-white border-slate-200' : 'bg-brand-50/40 border-brand-200'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {!n.is_read && <span className="w-2 h-2 rounded-full bg-brand-600" />}
                      <p className="text-sm font-bold text-slate-900">{n.title}</p>
                    </div>
                    <p className="text-xs text-slate-600">{n.message}</p>
                    {n.type === 'JOIN_REQUEST' && reqName && reqCart !== null && (
                      <div className="inline-flex items-center gap-2 mt-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs">
                        <span className="font-semibold text-slate-800">{reqName}</span>
                        <span className="text-slate-400">•</span>
                        <span className="font-bold text-brand-700">
                          Cart: {formatCurrency(reqCart)}
                        </span>
                      </div>
                    )}
                    <p className="text-[11px] text-slate-400 pt-0.5">
                      {formatDateTime(n.created_at)}
                    </p>
                  </div>

                  {!n.is_read && (
                    <button
                      onClick={() => void markNotificationRead(n.id)}
                      className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 shrink-0"
                    >
                      Mark read
                    </button>
                  )}
                </div>

                {n.type === 'JOIN_REQUEST' && requestId && !n.is_read && (
                  <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-slate-200/70">
                    <button
                      disabled={busyId === n.id}
                      onClick={() => void handleRequestAction(n.id, requestId, 'approve')}
                      className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-fresh-600 hover:bg-fresh-700 text-white text-xs font-bold"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Allow
                    </button>
                    <button
                      disabled={busyId === n.id}
                      onClick={() => void handleRequestAction(n.id, requestId, 'decline')}
                      className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-white border border-red-200 text-red-600 hover:bg-red-50 text-xs font-bold"
                    >
                      <X className="w-3.5 h-3.5" />
                      Decline
                    </button>
                    {groupId && (
                      <Link
                        to={`/groups/${groupId}`}
                        className="px-3.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-slate-200"
                      >
                        View Group
                      </Link>
                    )}
                  </div>
                )}

                {n.type !== 'JOIN_REQUEST' && groupId && (
                  <div className="mt-2.5">
                    <Link
                      to={`/groups/${groupId}`}
                      className="text-xs font-bold text-brand-600 hover:text-brand-700"
                    >
                      Open Group →
                    </Link>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
