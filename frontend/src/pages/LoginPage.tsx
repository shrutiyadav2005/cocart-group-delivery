import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { KeyRound, LogIn, ShoppingBag, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { api, extractErrorMessage } from '../lib/api';

const DEMO_ACCOUNTS = [
  { label: 'Anushka (Student)', email: 'anushka@campus.edu' },
  { label: 'Shruti (Student)', email: 'shruti@campus.edu' },
  { label: 'Mahak (Student)', email: 'mahak@campus.edu' },
  { label: 'Packaging Admin', email: 'admin@cocart.local' },
  { label: 'Delivery Partner', email: 'delivery@cocart.local' },
];

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const { pushToast } = useSocket();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showReset, setShowReset] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const user = await login(email, password);
      pushToast({ title: `Welcome back, ${user.full_name.split(' ')[0]}!`, variant: 'success' });
      if (user.role === 'admin') {
        navigate('/admin/packaging');
      } else if (user.role === 'delivery_partner') {
        navigate('/delivery/dashboard');
      } else {
        navigate(from && from !== '/login' ? from : '/');
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetMessage(null);
    try {
      const res = await api.post<{ message: string }>('/auth/reset-password', {
        email: resetEmail,
        new_password: resetPassword,
      });
      setResetMessage(res.data.message);
    } catch (err) {
      setResetMessage(extractErrorMessage(err));
    }
  };

  return (
    <div className="min-h-[82vh] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="bg-white rounded-3xl border border-instamart-100 shadow-card p-6 sm:p-8">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-instamart-700 to-instamart-600 flex items-center justify-center text-white shadow-sm">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">Sign in to CoCart</h1>
              <p className="text-xs text-instamart-600 font-semibold">Instamart-Style Group Delivery</p>
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@campus.edu"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">Password</label>
                <button
                  type="button"
                  onClick={() => setShowReset((s) => !s)}
                  className="text-xs font-semibold text-brand-600 hover:text-brand-700"
                >
                  Forgot password?
                </button>
              </div>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white font-semibold py-2.5 rounded-xl shadow-sm transition disabled:opacity-60"
            >
              <LogIn className="w-4 h-4" />
              {busy ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          {showReset && (
            <form
              onSubmit={handleReset}
              className="mt-5 p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <KeyRound className="w-4 h-4 text-brand-600" />
                Reset Password
              </div>
              <input
                type="email"
                required
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder="Registered email"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              />
              <input
                type="password"
                required
                minLength={6}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="New password (min 6 chars)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="w-full py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
              >
                Update Password
              </button>
              {resetMessage && (
                <p className="text-xs text-slate-600 font-medium">{resetMessage}</p>
              )}
            </form>
          )}

          <p className="text-center text-xs text-slate-600 mt-6">
            New to CoCart?{' '}
            <Link to="/register" className="font-bold text-brand-600 hover:text-brand-700">
              Create student account
            </Link>
          </p>
        </div>

        {/* Dev Demo Quick-Fill */}
        <div className="bg-amber-50/70 rounded-2xl border border-amber-200/80 p-4">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 mb-2">
            <Sparkles className="w-3.5 h-3.5 text-brand-600" />
            Prototype Quick-Fill Demo Accounts (Password: Password123!)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.email}
                type="button"
                onClick={() => {
                  setEmail(acc.email);
                  setPassword('Password123!');
                }}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 hover:border-brand-400 text-[11px] font-semibold text-slate-700 transition"
              >
                {acc.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
