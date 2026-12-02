import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { CartItem, CartResponse } from '../types';
import { useAuth } from './AuthContext';

interface CartState {
  cartData: CartResponse | null;
  items: CartItem[];
  itemCount: number;
  subtotal: number;
  loading: boolean;
  refreshCart: () => Promise<void>;
  addToCart: (productId: string, quantity?: number) => Promise<void>;
  updateQuantity: (cartItemId: string, quantity: number) => Promise<void>;
  removeItem: (cartItemId: string) => Promise<void>;
  getCartItemByProduct: (productId: string) => CartItem | undefined;
}

const CartContext = createContext<CartState | null>(null);

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [cartData, setCartData] = useState<CartResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const refreshCart = useCallback(async () => {
    if (!user) {
      setCartData(null);
      return;
    }
    setLoading(true);
    try {
      const res = await api.get<CartResponse>('/cart');
      setCartData(res.data);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void refreshCart();
  }, [refreshCart]);

  const addToCart = async (productId: string, quantity = 1) => {
    const res = await api.post<CartResponse>('/cart/items', { product_id: productId, quantity });
    setCartData(res.data);
  };

  const updateQuantity = async (cartItemId: string, quantity: number) => {
    const res = await api.patch<CartResponse>(`/cart/items/${cartItemId}`, { quantity });
    setCartData(res.data);
  };

  const removeItem = async (cartItemId: string) => {
    const res = await api.delete<CartResponse>(`/cart/items/${cartItemId}`);
    setCartData(res.data);
  };

  const items = cartData?.items ?? [];
  const getCartItemByProduct = (productId: string) =>
    items.find((i) => i.product_id === productId);

  return (
    <CartContext.Provider
      value={{
        cartData,
        items,
        itemCount: cartData?.item_count ?? 0,
        subtotal: cartData?.subtotal ?? 0,
        loading,
        refreshCart,
        addToCart,
        updateQuantity,
        removeItem,
        getCartItemByProduct,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export function useCart(): CartState {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
