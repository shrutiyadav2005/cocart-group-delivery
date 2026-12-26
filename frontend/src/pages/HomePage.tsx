import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Apple,
  ArrowRight,
  Coffee,
  Cookie,
  Flame,
  Heart,
  Home as HomeIcon,
  LayoutGrid,
  Milk,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { ProductCard } from '../components/ProductCard';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { api, extractErrorMessage } from '../lib/api';
import { formatCurrency } from '../lib/format';
import { GroupDetail, Product } from '../types';

const CATEGORY_META: Record<
  string,
  { icon: React.ComponentType<{ className?: string }>; bg: string; iconColor: string }
> = {
  All: { icon: LayoutGrid, bg: 'bg-instamart-100', iconColor: 'text-instamart-700' },
  'Fruits and Vegetables': { icon: Apple, bg: 'bg-emerald-50', iconColor: 'text-emerald-600' },
  'Dairy and Bread': { icon: Milk, bg: 'bg-sky-50', iconColor: 'text-sky-600' },
  Snacks: { icon: Cookie, bg: 'bg-amber-50', iconColor: 'text-amber-600' },
  Beverages: { icon: Coffee, bg: 'bg-orange-50', iconColor: 'text-brand-600' },
  'Instant Food': { icon: Flame, bg: 'bg-rose-50', iconColor: 'text-rose-600' },
  'Personal Care': { icon: Heart, bg: 'bg-purple-50', iconColor: 'text-purple-600' },
  'Household Essentials': { icon: HomeIcon, bg: 'bg-indigo-50', iconColor: 'text-indigo-600' },
};

export const HomePage: React.FC = () => {
  const { user } = useAuth();
  const { itemCount, subtotal } = useCart();

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<string[]>(['All']);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeGroup, setActiveGroup] = useState<GroupDetail | null>(null);

  const loadProducts = useCallback(async (isCancelled?: () => boolean) => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.get<{ categories: string[]; products: Product[] }>('/products');
      if (!isCancelled?.()) {
        setCategories(res.data.categories);
        setProducts(res.data.products);
      }
    } catch (err) {
      if (!isCancelled?.()) {
        setLoadError(extractErrorMessage(err, 'Unable to load products right now.'));
      }
    } finally {
      if (!isCancelled?.()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadProducts(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadProducts]);

  useEffect(() => {
    if (!user || user.role !== 'student') {
      setActiveGroup(null);
      return;
    }
    api
      .get<{ group: GroupDetail | null }>('/groups/my-active')
      .then((res) => setActiveGroup(res.data.group))
      .catch(() => setActiveGroup(null));
  }, [user]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catOk = selectedCategory === 'All' || p.category === selectedCategory;
      const searchOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      return catOk && searchOk;
    });
  }, [products, selectedCategory, search]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 pb-28 space-y-6">
      {/* Active Group Banner */}
      {activeGroup && (
        <div className="bg-gradient-to-r from-brand-500 to-brand-600 text-white rounded-2xl p-4 shadow-md flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-extrabold">
                Active Group: {activeGroup.title ?? 'Campus Group'} ({activeGroup.approved_members_count}/3 members)
              </p>
              <p className="text-xs text-white/90 font-medium">
                Status: {activeGroup.display_status.replace(/_/g, ' ')}
              </p>
            </div>
          </div>
          <Link
            to={
              activeGroup.status === 'PAYMENT_PENDING'
                ? `/groups/${activeGroup.id}/payment`
                : `/groups/${activeGroup.id}`
            }
            className="inline-flex items-center gap-1.5 bg-white text-brand-700 font-extrabold text-xs px-4 py-2.5 rounded-xl shadow-sm hover:bg-brand-50 transition"
          >
            {activeGroup.status === 'PAYMENT_PENDING' ? 'Go to Payment' : 'Open Group Dashboard'}
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      )}

      {/* Swiggy Instamart-Inspired Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-instamart-900 via-instamart-700 to-instamart-600 text-white p-6 sm:p-8 shadow-lg">
        <div className="absolute -right-12 -top-12 w-56 h-56 rounded-full bg-brand-500/20 blur-2xl pointer-events-none" />
        <div className="absolute right-8 bottom-0 w-44 h-44 rounded-full bg-white/10 blur-xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-500 text-white text-xs font-extrabold uppercase tracking-wide shadow-sm">
              <Zap className="w-3.5 h-3.5 fill-white" />
              Instamart-Style Campus Group Delivery
            </span>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight">
              Groceries in minutes.{' '}
              <span className="text-brand-200">Split delivery charges with neighbours.</span>
            </h1>
            <p className="text-sm text-instamart-100 leading-relaxed max-w-xl">
              Shop your essentials individually, choose <strong>Group Delivery</strong> at checkout,
              team up with up to 2 nearby students within 100m–500m, and receive separate sealed
              packages verified via private OTP.
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-3">
              <Link
                to={user ? '/groups/discover' : '/register'}
                className="inline-flex items-center gap-2 bg-brand-500 hover:bg-brand-600 text-white font-extrabold text-xs sm:text-sm px-5 py-3 rounded-2xl shadow-md transition"
              >
                <Users className="w-4 h-4" />
                {user ? 'Explore Nearby Groups' : 'Get Started Free'}
                <ArrowRight className="w-4 h-4" />
              </Link>
              <span className="text-xs font-semibold text-instamart-200 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-300" />
                Private carts • Equal fee split
              </span>
            </div>
          </div>

          {/* Quick-Commerce Highlight Tiles */}
          <div className="grid grid-cols-3 lg:grid-cols-1 gap-2.5 shrink-0 lg:w-64">
            <div className="bg-white/10 backdrop-blur border border-white/15 rounded-2xl px-3.5 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-brand-200">
                Save up to 67%
              </p>
              <p className="text-xs sm:text-sm font-extrabold text-white mt-0.5">
                ₹90 Fees → ₹30 / head
              </p>
            </div>
            <div className="bg-white/10 backdrop-blur border border-white/15 rounded-2xl px-3.5 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-brand-200">
                Hyperlocal Radius
              </p>
              <p className="text-xs sm:text-sm font-extrabold text-white mt-0.5">
                100m – 500m GPS Match
              </p>
            </div>
            <div className="bg-white/10 backdrop-blur border border-white/15 rounded-2xl px-3.5 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-brand-200">
                100% Separate Bags
              </p>
              <p className="text-xs sm:text-sm font-extrabold text-white mt-0.5">
                Unique Token + OTP
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Modern Instamart Search Bar */}
      <div className="relative">
        <Search className="w-5 h-5 text-instamart-600 absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search for milk, bananas, ramen, coffee, detergent..."
          className="w-full pl-12 pr-10 py-3.5 rounded-2xl bg-white border border-instamart-100 shadow-card text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-instamart-500 focus:border-instamart-500 transition"
        />
        {search && (
          <button
            onClick={() => setSearch('')}
            aria-label="Clear search"
            className="absolute right-3.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Category Icon Strip */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
            Shop by Category
          </h2>
          {selectedCategory !== 'All' && (
            <button
              onClick={() => setSelectedCategory('All')}
              className="text-xs font-bold text-instamart-700 hover:text-brand-600 transition"
            >
              View All Categories
            </button>
          )}
        </div>

        <div className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-1">
          {categories.map((cat) => {
            const active = selectedCategory === cat;
            const meta = CATEGORY_META[cat] ?? {
              icon: Sparkles,
              bg: 'bg-instamart-50',
              iconColor: 'text-instamart-700',
            };
            const Icon = meta.icon;

            return (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`shrink-0 w-24 sm:w-28 rounded-2xl p-3 border text-center flex flex-col items-center justify-start gap-2 transition-all ${
                  active
                    ? 'bg-instamart-700 text-white border-instamart-700 shadow-md -translate-y-0.5'
                    : 'bg-white text-slate-700 border-slate-200/80 shadow-card hover:border-instamart-300'
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center transition ${
                    active ? 'bg-white/15 text-white' : `${meta.bg} ${meta.iconColor}`
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <span className="text-[11px] font-bold leading-tight line-clamp-2">{cat}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Promotional Mini-Banners Row */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Link
          to={user ? '/groups/discover' : '/login'}
          className="rounded-2xl bg-gradient-to-r from-instamart-50 to-white border border-instamart-200 p-4 flex items-center justify-between gap-3 shadow-card hover:shadow-card-hover transition"
        >
          <div className="space-y-1">
            <span className="inline-block px-2 py-0.5 rounded-md bg-instamart-700 text-white text-[10px] font-extrabold uppercase">
              Smart Split
            </span>
            <p className="text-sm font-extrabold text-slate-900">
              Form a 3-student group & pay just 1/3rd delivery charges
            </p>
            <p className="text-xs text-slate-500">10, 20, or 30-min flexible joining windows</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-instamart-100 text-instamart-700 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
        </Link>

        <Link
          to={user ? '/checkout' : '/login'}
          className="rounded-2xl bg-gradient-to-r from-brand-50 to-white border border-brand-200 p-4 flex items-center justify-between gap-3 shadow-card hover:shadow-card-hover transition"
        >
          <div className="space-y-1">
            <span className="inline-block px-2 py-0.5 rounded-md bg-brand-500 text-white text-[10px] font-extrabold uppercase">
              Safe Handoff
            </span>
            <p className="text-sm font-extrabold text-slate-900">
              Sealed individual bags with unique token & private OTP
            </p>
            <p className="text-xs text-slate-500">Group chat stays live until every bag arrives</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-brand-100 text-brand-600 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
        </Link>
      </section>

      {/* Product Grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
              {selectedCategory === 'All' ? 'Hot Picks & Daily Essentials' : selectedCategory}
            </h2>
            <p className="text-xs text-slate-500">
              Showing {filteredProducts.length}{' '}
              {filteredProducts.length === 1 ? 'product' : 'products'}
            </p>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="h-64 rounded-2xl bg-white border border-slate-200 animate-pulse"
              />
            ))}
          </div>
        ) : loadError ? (
          <div className="bg-white rounded-2xl border border-rose-200 p-10 text-center shadow-card space-y-3">
            <p className="text-sm font-bold text-slate-800">{loadError}</p>
            <button
              onClick={() => void loadProducts()}
              className="inline-flex items-center gap-2 rounded-xl bg-instamart-700 hover:bg-instamart-800 text-white text-xs font-extrabold px-4 py-2.5 transition"
            >
              Retry Loading Products
            </button>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-card">
            <p className="text-sm font-bold text-slate-700">No products match your search.</p>
            <button
              onClick={() => {
                setSelectedCategory('All');
                setSearch('');
              }}
              className="mt-3 text-xs font-extrabold text-instamart-700 hover:text-brand-600"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {filteredProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>

      {/* Floating Instamart Cart Bar */}
      {user?.role === 'student' && itemCount > 0 && (
        <div className="fixed bottom-16 md:bottom-5 inset-x-4 max-w-2xl mx-auto z-30">
          <Link
            to="/cart"
            className="flex items-center justify-between bg-fresh-500 hover:bg-fresh-600 text-white rounded-2xl px-5 py-3.5 shadow-xl shadow-fresh-600/25 transition"
          >
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-fresh-100">
                {itemCount} {itemCount === 1 ? 'item' : 'items'} in cart
              </p>
              <p className="text-base font-extrabold">{formatCurrency(subtotal)}</p>
            </div>
            <span className="inline-flex items-center gap-1.5 font-extrabold text-sm bg-white/15 px-3.5 py-2 rounded-xl">
              View Cart & Checkout
              <ArrowRight className="w-4 h-4" />
            </span>
          </Link>
        </div>
      )}
    </div>
  );
};
