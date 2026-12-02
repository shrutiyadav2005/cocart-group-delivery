import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Address, User } from '../types';

interface AuthState {
  user: User | null;
  addresses: Address[];
  pendingCancellationFeeTotal: number;
  pendingCancellationFeeCount: number;
  loading: boolean;
  token: string | null;
  login: (email: string, password: string) => Promise<User>;
  register: (payload: {
    full_name: string;
    email: string;
    password: string;
    phone: string;
    address_line: string;
    latitude: number;
    longitude: number;
  }) => Promise<User>;
  logout: () => void;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('cocart_token'));
  const [user, setUser] = useState<User | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [pendingFeeTotal, setPendingFeeTotal] = useState(0);
  const [pendingFeeCount, setPendingFeeCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const applyMePayload = (data: {
    user: User;
    addresses: Address[];
    pending_cancellation_fee_total?: number;
    pending_cancellation_fee_count?: number;
  }) => {
    setUser(data.user);
    setAddresses(data.addresses ?? []);
    setPendingFeeTotal(Number(data.pending_cancellation_fee_total ?? 0));
    setPendingFeeCount(Number(data.pending_cancellation_fee_count ?? 0));
  };

  const refreshMe = useCallback(async () => {
    const activeToken = localStorage.getItem('cocart_token');
    if (!activeToken) {
      setUser(null);
      setAddresses([]);
      setPendingFeeTotal(0);
      setPendingFeeCount(0);
      setLoading(false);
      return;
    }
    try {
      const res = await api.get('/auth/me');
      applyMePayload(res.data);
    } catch {
      localStorage.removeItem('cocart_token');
      setToken(null);
      setUser(null);
      setAddresses([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const login = async (email: string, password: string): Promise<User> => {
    const res = await api.post('/auth/login', { email, password });
    const nextToken = res.data.token as string;
    localStorage.setItem('cocart_token', nextToken);
    setToken(nextToken);
    applyMePayload(res.data);
    return res.data.user as User;
  };

  const register = async (payload: {
    full_name: string;
    email: string;
    password: string;
    phone: string;
    address_line: string;
    latitude: number;
    longitude: number;
  }): Promise<User> => {
    const res = await api.post('/auth/register', payload);
    const nextToken = res.data.token as string;
    localStorage.setItem('cocart_token', nextToken);
    setToken(nextToken);
    applyMePayload(res.data);
    return res.data.user as User;
  };

  const logout = () => {
    localStorage.removeItem('cocart_token');
    setToken(null);
    setUser(null);
    setAddresses([]);
    setPendingFeeTotal(0);
    setPendingFeeCount(0);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        addresses,
        pendingCancellationFeeTotal: pendingFeeTotal,
        pendingCancellationFeeCount: pendingFeeCount,
        loading,
        token,
        login,
        register,
        logout,
        refreshMe,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
