import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { api } from '../lib/api';
import { NotificationItem } from '../types';
import { useAuth } from './AuthContext';

export interface ToastMessage {
  id: string;
  title: string;
  message?: string;
  variant?: 'success' | 'error' | 'info';
}

interface SocketState {
  socket: Socket | null;
  connected: boolean;
  notifications: NotificationItem[];
  unreadCount: number;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  toasts: ToastMessage[];
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const SocketContext = createContext<SocketState | null>(null);

export const SocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, token } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshNotifications = useCallback(async () => {
    if (!user) {
      setNotifications([]);
      return;
    }
    try {
      const res = await api.get<{ notifications: NotificationItem[] }>('/notifications');
      setNotifications(res.data.notifications);
    } catch {
      // ignore transient error
    }
  }, [user]);

  useEffect(() => {
    void refreshNotifications();
  }, [refreshNotifications]);

  useEffect(() => {
    if (!user || !token) {
      setSocket(null);
      setConnected(false);
      return;
    }

    const socketUrl = import.meta.env.VITE_SOCKET_URL
      ? String(import.meta.env.VITE_SOCKET_URL)
      : undefined;

    const s = io(socketUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
    });

    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));

    s.on('notification:new', (notif: NotificationItem) => {
      setNotifications((prev) =>
        prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev]
      );
      pushToast({
        title: notif.title,
        message: notif.message,
        variant: notif.type === 'DELIVERY_COMPLETED' || notif.type === 'ORDER_CONFIRMED' ? 'success' : 'info',
      });
    });

    s.on('order:confirmed', () => {
      void refreshNotifications();
    });

    s.on('delivery:updated', () => {
      void refreshNotifications();
    });

    s.on('delivery:completed', () => {
      void refreshNotifications();
    });

    s.on('join:requested', (payload: { requester_name?: string; requester_cart_value?: number }) => {
      void refreshNotifications();
      pushToast({
        title: 'New Join Request',
        message: `${payload.requester_name ?? 'A student'} wants to join your group`,
        variant: 'info',
      });
    });

    s.on('join:approved', () => {
      void refreshNotifications();
      pushToast({
        title: 'Join Request Approved!',
        message: 'You are now an approved group member.',
        variant: 'success',
      });
    });

    s.on('join:declined', () => {
      void refreshNotifications();
      pushToast({
        title: 'Join Request Closed',
        message: 'You can browse and join other nearby groups.',
        variant: 'info',
      });
    });

    setSocket(s);
    return () => {
      s.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [user, token, pushToast, refreshNotifications]);

  const markNotificationRead = async (id: string) => {
    await api.patch(`/notifications/${id}/read`);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
    );
  };

  const markAllRead = async () => {
    await api.patch('/notifications/read-all');
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <SocketContext.Provider
      value={{
        socket,
        connected,
        notifications,
        unreadCount,
        refreshNotifications,
        markNotificationRead,
        markAllRead,
        toasts,
        pushToast,
        dismissToast,
      }}
    >
      {children}
    </SocketContext.Provider>
  );
};

export function useSocket(): SocketState {
  const ctx = useContext(SocketContext);
  if (!ctx) throw new Error('useSocket must be used inside SocketProvider');
  return ctx;
}
