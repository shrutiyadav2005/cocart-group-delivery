import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useSocket } from '../context/SocketContext';
import { extractErrorMessage } from '../lib/api';
import { formatCurrency } from '../lib/format';

export const CartPage: React.FC = () => {
  const { items, subtotal, itemCount, updateQuantity, removeItem, loading } = useCart();
  const { pushToast } = useSocket();
  const navigate = useNavigate();

  const handleQty = async (id: string, qty: number) => {
    try {
      await updateQuantity(id, qty);
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    }
  };

  const handleRemove = async (id: string) => {
    try {
      await removeItem(id);
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    }
  };

  if (loading && items.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12">
        <div className="h-64 rounded-3xl bg-white border border-slate-200 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Your Shopping Cart</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {itemCount} {itemCount === 1 ? 'item' : 'items'} • Kept private from other group members
          </p>
        </div>
        <Link to="/" className="text-xs font-bold text-brand-600 hover:text-brand-700">
          + Add more items
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center shadow-sm space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-brand-50 text-brand-600 flex items-center justify-center">
            <ShoppingBag className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Your cart is empty</h2>
          <p className="text-sm text-slate-500 max-w-sm mx-auto">
            Add groceries from our campus store, then pick Group Delivery at checkout to split fees
            with nearby students.
          </p>
          <Link
            to="/"
            className="inline-flex items-center gap-2 bg-brand-600 hover:bg-brand-700 text-white font-semibold text-sm px-5 py-2.5 rounded-xl"
          >
            Browse Products
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Items List */}
          <div className="lg:col-span-2 space-y-3">
            {items.map((item) => (
              <div
                key={item.id}
                className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-4 shadow-xs"
              >
                <img
                  src={item.product_image_url}
                  alt={item.product_name}
                  className="w-16 h-16 rounded-xl object-cover bg-slate-100 shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">{item.product_name}</p>
                  <p className="text-xs text-slate-500">
                    {item.product_unit} • {formatCurrency(item.unit_price)} each
                  </p>
                  <p className="text-sm font-extrabold text-slate-900 mt-1">
                    {formatCurrency(item.line_total)}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
                    <button
                      onClick={() => void handleQty(item.id, item.quantity - 1)}
                      className="p-2 hover:bg-slate-200/70 text-slate-700"
                      aria-label="Decrease"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-2.5 text-xs font-bold tabular-nums">{item.quantity}</span>
                    <button
                      onClick={() => void handleQty(item.id, item.quantity + 1)}
                      className="p-2 hover:bg-slate-200/70 text-slate-700"
                      aria-label="Increase"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button
                    onClick={() => void handleRemove(item.id)}
                    className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                    aria-label="Remove item"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Summary Card */}
          <div className="bg-white rounded-3xl border border-instamart-100 p-6 shadow-card h-fit space-y-4">
            <h2 className="text-base font-extrabold text-slate-900">Cart Summary</h2>
            <div className="flex justify-between text-sm text-slate-600">
              <span>Individual Product Subtotal</span>
              <span className="font-extrabold text-slate-900">{formatCurrency(subtotal)}</span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Delivery, handling, and surge charges will be displayed at checkout, where you can
              choose <strong>Group Delivery</strong> to split them with up to 3 nearby students.
            </p>
            <button
              onClick={() => navigate('/checkout')}
              className="w-full flex items-center justify-center gap-2 bg-brand-500 hover:bg-brand-600 text-white font-extrabold text-sm py-3.5 rounded-xl shadow-md transition"
            >
              Proceed to Checkout
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
