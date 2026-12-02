import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Minus, Plus, ShoppingCart } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useSocket } from '../context/SocketContext';
import { api, extractErrorMessage } from '../lib/api';
import { formatCurrency } from '../lib/format';
import { Product } from '../types';

export const ProductDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { addToCart, updateQuantity, getCartItemByProduct } = useCart();
  const { pushToast } = useSocket();
  const navigate = useNavigate();

  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    api
      .get<{ product: Product }>(`/products/${id}`)
      .then((res) => setProduct(res.data.product))
      .catch(() => setProduct(null))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12">
        <div className="h-72 bg-white rounded-3xl border border-slate-200 animate-pulse" />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <p className="text-base font-bold text-slate-800">Product not found</p>
        <Link to="/" className="mt-4 inline-block text-sm font-semibold text-brand-600">
          Back to store
        </Link>
      </div>
    );
  }

  const cartItem = getCartItemByProduct(product.id);

  const handleAdd = async () => {
    if (!user) {
      navigate('/login');
      return;
    }
    setBusy(true);
    try {
      await addToCart(product.id, 1);
      pushToast({ title: 'Added to cart', message: product.name, variant: 'success' });
    } catch (err) {
      pushToast({ title: extractErrorMessage(err), variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-6">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to groceries
      </Link>

      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-2">
        <div className="aspect-square bg-slate-100">
          <img
            src={product.image_url}
            alt={product.name}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src =
                'https://placehold.co/600x600/fff7ed/ea580c?text=CoCart';
            }}
            className="w-full h-full object-cover"
          />
        </div>

        <div className="p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <span className="inline-block px-3 py-1 rounded-full bg-brand-50 text-brand-700 text-xs font-semibold border border-brand-200">
              {product.category}
            </span>
            <h1 className="text-2xl font-extrabold text-slate-900">{product.name}</h1>
            <p className="text-sm font-medium text-slate-500">Pack size: {product.unit}</p>
            <p className="text-sm text-slate-700 leading-relaxed pt-2">{product.description}</p>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-4">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Price
              </span>
              <span className="text-2xl font-extrabold text-slate-900">
                {formatCurrency(product.price)}
              </span>
            </div>

            {cartItem ? (
              <div className="flex items-center justify-between gap-3">
                <div className="inline-flex items-center bg-brand-600 text-white rounded-2xl overflow-hidden shadow-sm">
                  <button
                    disabled={busy}
                    onClick={() => void updateQuantity(cartItem.id, cartItem.quantity - 1)}
                    className="px-4 py-3 hover:bg-brand-700"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="px-4 font-bold text-base tabular-nums">{cartItem.quantity}</span>
                  <button
                    disabled={busy}
                    onClick={() => void updateQuantity(cartItem.id, cartItem.quantity + 1)}
                    className="px-4 py-3 hover:bg-brand-700"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                <Link
                  to="/cart"
                  className="flex-1 text-center py-3 rounded-2xl bg-fresh-600 hover:bg-fresh-700 text-white font-bold text-sm"
                >
                  Go to Cart
                </Link>
              </div>
            ) : (
              <button
                onClick={() => void handleAdd()}
                disabled={busy}
                className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm shadow-sm transition"
              >
                <ShoppingCart className="w-4 h-4" />
                Add to Cart
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
