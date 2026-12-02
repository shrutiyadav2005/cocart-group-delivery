import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Minus, Plus, Zap } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useSocket } from '../context/SocketContext';
import { extractErrorMessage } from '../lib/api';
import { formatCurrency } from '../lib/format';
import { Product } from '../types';

interface ProductCardProps {
  product: Product;
}

export const ProductCard: React.FC<ProductCardProps> = ({ product }) => {
  const { user } = useAuth();
  const { addToCart, updateQuantity, getCartItemByProduct } = useCart();
  const { pushToast } = useSocket();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  const cartItem = getCartItemByProduct(product.id);

  const handleAdd = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (!user) {
      navigate('/login');
      return;
    }
    if (user.role !== 'student') {
      pushToast({ title: 'Student account required to shop', variant: 'error' });
      return;
    }
    setBusy(true);
    try {
      await addToCart(product.id, 1);
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const handleStep = async (e: React.MouseEvent, nextQty: number) => {
    e.preventDefault();
    if (!cartItem) return;
    setBusy(true);
    try {
      await updateQuantity(cartItem.id, nextQty);
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-card hover:shadow-card-hover transition-all duration-200 flex flex-col overflow-hidden group">
      <Link
        to={`/products/${product.id}`}
        className="relative aspect-[4/3] bg-instamart-50/40 overflow-hidden"
      >
        <img
          src={product.image_url}
          alt={product.name}
          loading="lazy"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src =
              'https://placehold.co/400x300/eef4ff/1b45b4?text=CoCart';
          }}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
        <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-1 pointer-events-none">
          <span className="inline-flex items-center gap-0.5 bg-white/95 backdrop-blur text-instamart-800 text-[10px] font-extrabold px-2 py-0.5 rounded-full shadow-xs border border-instamart-100">
            <Zap className="w-2.5 h-2.5 fill-brand-500 text-brand-500" />
            10 MINS
          </span>
        </div>
      </Link>

      <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
        <div className="space-y-1">
          <span className="inline-block text-[10px] font-bold uppercase tracking-wide text-instamart-600">
            {product.category}
          </span>
          <Link
            to={`/products/${product.id}`}
            className="text-sm font-bold text-slate-900 line-clamp-2 hover:text-instamart-700 transition leading-snug block"
          >
            {product.name}
          </Link>
          <p className="text-xs font-medium text-slate-500">{product.unit}</p>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <span className="text-base font-extrabold text-slate-900">
            {formatCurrency(product.price)}
          </span>

          {cartItem ? (
            <div className="inline-flex items-center bg-fresh-500 text-white rounded-xl overflow-hidden shadow-sm">
              <button
                onClick={(e) => void handleStep(e, cartItem.quantity - 1)}
                disabled={busy}
                className="px-2.5 py-1.5 hover:bg-fresh-600 disabled:opacity-50 transition"
                aria-label="Decrease quantity"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 text-xs font-extrabold tabular-nums min-w-[24px] text-center">
                {cartItem.quantity}
              </span>
              <button
                onClick={(e) => void handleStep(e, cartItem.quantity + 1)}
                disabled={busy}
                className="px-2.5 py-1.5 hover:bg-fresh-600 disabled:opacity-50 transition"
                aria-label="Increase quantity"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              onClick={(e) => void handleAdd(e)}
              disabled={busy}
              className="inline-flex items-center justify-center min-w-[68px] px-3.5 py-1.5 rounded-xl bg-white border border-fresh-500 text-fresh-600 hover:bg-fresh-500 hover:text-white text-xs font-extrabold tracking-wide shadow-xs transition disabled:opacity-50"
            >
              ADD
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
