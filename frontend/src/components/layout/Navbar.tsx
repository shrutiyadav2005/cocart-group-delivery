import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Package,
  ShoppingBag,
  ShoppingCart,
  Truck,
  User as UserIcon,
  Users,
  MapPin,
  LogOut,
  AlertTriangle,
  ChevronDown,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useSocket } from '../../context/SocketContext';
import { formatCurrency } from '../../lib/format';

export const Navbar: React.FC = () => {
  const { user, addresses, pendingCancellationFeeTotal, logout } = useAuth();
  const { itemCount, subtotal } = useCart();
  const { unreadCount, connected } = useSocket();
  const location = useLocation();
  const navigate = useNavigate();

  const defaultAddr = addresses.find((a) => a.is_default) ?? addresses[0];
  const isActive = (path: string) =>
    location.pathname === path || location.pathname.startsWith(`${path}/`);

  return (
    <header className="sticky top-0 z-40 bg-gradient-to-r from-instamart-900 via-instamart-700 to-instamart-600 text-white shadow-md border-b border-instamart-800/60">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        {/* Brand + Instamart-style Location Pill */}
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <Link to="/" className="flex items-center gap-2.5 shrink-0 group">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-brand-500 to-brand-600 flex items-center justify-center shadow-md shadow-black/20 ring-2 ring-white/20 group-hover:scale-105 transition-transform">
              <ShoppingBag className="w-5 h-5 text-white" />
            </div>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-lg tracking-tight text-white">
                  Co<span className="text-brand-500">Cart</span>
                </span>
                <span className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-brand-500/20 border border-brand-500/40 text-brand-100 text-[9px] font-extrabold uppercase tracking-wider">
                  <Zap className="w-2.5 h-2.5 fill-brand-500 text-brand-500" />
                  Quick
                </span>
              </div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-instamart-200 block">
                Instamart Group Delivery
              </span>
            </div>
          </Link>

          {user && defaultAddr && (
            <Link
              to="/profile"
              className="hidden lg:flex items-center gap-2 text-xs text-white bg-white/10 hover:bg-white/15 border border-white/15 rounded-2xl px-3 py-1.5 max-w-[260px] transition"
            >
              <MapPin className="w-4 h-4 text-brand-500 shrink-0" />
              <div className="min-w-0">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-instamart-200 leading-none">
                  Delivering To
                </span>
                <span className="truncate font-semibold text-white block mt-0.5">
                  {defaultAddr.address_line}
                </span>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-instamart-200 shrink-0" />
            </Link>
          )}
        </div>

        {/* Desktop Nav Links */}
        <nav className="hidden md:flex items-center gap-1">
          {user?.role === 'student' && (
            <>
              <Link
                to="/"
                className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition ${
                  location.pathname === '/'
                    ? 'bg-white text-instamart-800 shadow-sm'
                    : 'text-instamart-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                Shop
              </Link>
              <Link
                to="/groups/discover"
                className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-1.5 ${
                  isActive('/groups')
                    ? 'bg-white text-instamart-800 shadow-sm'
                    : 'text-instamart-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Users className="w-4 h-4" />
                Group Delivery
              </Link>
              <Link
                to="/orders"
                className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition ${
                  isActive('/orders') || isActive('/tracking')
                    ? 'bg-white text-instamart-800 shadow-sm'
                    : 'text-instamart-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                Orders
              </Link>
              <Link
                to="/cancellation-fees"
                className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-1 ${
                  isActive('/cancellation-fees')
                    ? 'bg-white text-instamart-800 shadow-sm'
                    : 'text-instamart-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                Fees
                {pendingCancellationFeeTotal > 0 && (
                  <span className="ml-1 px-1.5 py-0.5 text-[10px] font-bold bg-red-500 text-white rounded-full flex items-center gap-0.5 shadow-xs">
                    <AlertTriangle className="w-2.5 h-2.5" />
                    {formatCurrency(pendingCancellationFeeTotal)}
                  </span>
                )}
              </Link>
            </>
          )}

          {user?.role === 'admin' && (
            <Link
              to="/admin/packaging"
              className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-1.5 ${
                isActive('/admin')
                  ? 'bg-white text-instamart-800 shadow-sm'
                  : 'text-instamart-100 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Package className="w-4 h-4" />
              Packaging Dashboard
            </Link>
          )}

          {user?.role === 'delivery_partner' && (
            <Link
              to="/delivery/dashboard"
              className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-1.5 ${
                isActive('/delivery')
                  ? 'bg-white text-instamart-800 shadow-sm'
                  : 'text-instamart-100 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Truck className="w-4 h-4" />
              Delivery Partner
            </Link>
          )}
        </nav>

        {/* Right Action Controls */}
        <div className="flex items-center gap-2">
          {user ? (
            <>
              <span
                title={connected ? 'Real-time connected' : 'Real-time connecting'}
                className={`hidden sm:inline-flex w-2 h-2 rounded-full ${
                  connected ? 'bg-emerald-400 ring-2 ring-emerald-400/30' : 'bg-white/30'
                }`}
              />

              <Link
                to="/notifications"
                className="relative p-2 rounded-xl text-instamart-100 hover:bg-white/10 hover:text-white transition"
                aria-label="Notifications"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-brand-500 text-white text-[10px] font-extrabold flex items-center justify-center shadow">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </Link>

              {user.role === 'student' && (
                <Link
                  to="/cart"
                  className="inline-flex items-center gap-2 bg-brand-500 hover:bg-brand-600 text-white px-3.5 py-2 rounded-xl text-sm font-bold shadow-md shadow-black/15 transition"
                >
                  <ShoppingCart className="w-4 h-4" />
                  <span>{itemCount}</span>
                  <span className="hidden sm:inline border-l border-white/30 pl-2">
                    {formatCurrency(subtotal)}
                  </span>
                </Link>
              )}

              <Link
                to="/profile"
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-instamart-100 hover:bg-white/10 hover:text-white text-sm font-semibold transition"
              >
                <UserIcon className="w-4 h-4 text-brand-200" />
                <span className="max-w-[90px] truncate">{user.full_name.split(' ')[0]}</span>
              </Link>

              <button
                onClick={() => {
                  logout();
                  navigate('/login');
                }}
                className="p-2 rounded-xl text-instamart-200 hover:text-white hover:bg-red-500/80 transition"
                title="Log out"
                aria-label="Log out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                to="/login"
                className="px-3.5 py-2 rounded-xl text-sm font-semibold text-white hover:bg-white/10 transition"
              >
                Log in
              </Link>
              <Link
                to="/register"
                className="px-4 py-2 rounded-xl text-sm font-bold bg-brand-500 hover:bg-brand-600 text-white shadow-md transition"
              >
                Register
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
