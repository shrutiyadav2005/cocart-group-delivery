import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Home, Users, ShoppingCart, Package, User as UserIcon, Truck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';

export const MobileBottomNav: React.FC = () => {
  const { user } = useAuth();
  const { itemCount } = useCart();
  const location = useLocation();

  if (!user) return null;

  const active = (path: string) =>
    path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);

  if (user.role === 'admin') {
    return (
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-instamart-100 shadow-lg flex justify-around py-2">
        <Link
          to="/admin/packaging"
          className={`flex flex-col items-center text-[11px] font-semibold ${
            active('/admin') ? 'text-instamart-700' : 'text-slate-500'
          }`}
        >
          <Package className="w-5 h-5" />
          Packaging
        </Link>
        <Link
          to="/profile"
          className={`flex flex-col items-center text-[11px] font-semibold ${
            active('/profile') ? 'text-instamart-700' : 'text-slate-500'
          }`}
        >
          <UserIcon className="w-5 h-5" />
          Profile
        </Link>
      </nav>
    );
  }

  if (user.role === 'delivery_partner') {
    return (
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-instamart-100 shadow-lg flex justify-around py-2">
        <Link
          to="/delivery/dashboard"
          className={`flex flex-col items-center text-[11px] font-semibold ${
            active('/delivery') ? 'text-instamart-700' : 'text-slate-500'
          }`}
        >
          <Truck className="w-5 h-5" />
          Deliveries
        </Link>
        <Link
          to="/profile"
          className={`flex flex-col items-center text-[11px] font-semibold ${
            active('/profile') ? 'text-instamart-700' : 'text-slate-500'
          }`}
        >
          <UserIcon className="w-5 h-5" />
          Profile
        </Link>
      </nav>
    );
  }

  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-instamart-100 shadow-lg flex justify-around py-2">
      <Link
        to="/"
        className={`flex flex-col items-center text-[11px] font-semibold ${
          active('/') ? 'text-instamart-700' : 'text-slate-500'
        }`}
      >
        <Home className="w-5 h-5" />
        Shop
      </Link>
      <Link
        to="/groups/discover"
        className={`flex flex-col items-center text-[11px] font-semibold ${
          active('/groups') ? 'text-instamart-700' : 'text-slate-500'
        }`}
      >
        <Users className="w-5 h-5" />
        Groups
      </Link>
      <Link
        to="/cart"
        className={`relative flex flex-col items-center text-[11px] font-semibold ${
          active('/cart') ? 'text-instamart-700' : 'text-slate-500'
        }`}
      >
        <ShoppingCart className="w-5 h-5" />
        {itemCount > 0 && (
          <span className="absolute -top-1 right-0 bg-brand-500 text-white text-[9px] font-extrabold px-1.5 rounded-full">
            {itemCount}
          </span>
        )}
        Cart
      </Link>
      <Link
        to="/orders"
        className={`flex flex-col items-center text-[11px] font-semibold ${
          active('/orders') ? 'text-instamart-700' : 'text-slate-500'
        }`}
      >
        <Package className="w-5 h-5" />
        Orders
      </Link>
      <Link
        to="/profile"
        className={`flex flex-col items-center text-[11px] font-semibold ${
          active('/profile') ? 'text-instamart-700' : 'text-slate-500'
        }`}
      >
        <UserIcon className="w-5 h-5" />
        Profile
      </Link>
    </nav>
  );
};
