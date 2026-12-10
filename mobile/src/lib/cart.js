// Single-provider cart, persisted to AsyncStorage.
//
// The cart holds items from one provider at a time. Adding an item from a
// different provider asks the caller to confirm a replacement first.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const KEY = 'minbaity.cart';
const EMPTY = { providerId: null, providerName: '', deliveryFee: 0, minOrder: 0, items: [] };

const CartContext = createContext(null);

export function CartProvider({ children }) {
  const [cart, setCart] = useState(EMPTY);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (!alive) return;
        if (raw) {
          try {
            setCart({ ...EMPTY, ...JSON.parse(raw) });
          } catch {
            setCart(EMPTY);
          }
        }
      })
      .finally(() => {
        if (alive) setReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    AsyncStorage.setItem(KEY, JSON.stringify(cart)).catch(() => {});
  }, [cart, ready]);

  const add = useCallback((provider, listing, qty = 1) => {
    setCart((current) => {
      const sameProvider = current.providerId === provider.id;

      const base = sameProvider
        ? current
        : {
            providerId: provider.id,
            providerName: provider.name,
            deliveryFee: Number(provider.delivery_fee || 0),
            minOrder: Number(provider.min_order || 0),
            items: [],
          };

      const existing = base.items.find((item) => item.listingId === listing.id);
      const items = existing
        ? base.items.map((item) =>
            item.listingId === listing.id ? { ...item, qty: item.qty + qty } : item,
          )
        : [
            ...base.items,
            {
              listingId: listing.id,
              title: listing.title,
              price: Number(listing.price || 0),
              image: listing.image_url || null,
              qty,
            },
          ];

      return { ...base, items };
    });
  }, []);

  const setQty = useCallback((listingId, qty) => {
    setCart((current) => {
      const items = current.items
        .map((item) => (item.listingId === listingId ? { ...item, qty } : item))
        .filter((item) => item.qty > 0);
      return { ...current, items };
    });
  }, []);

  const remove = useCallback((listingId) => {
    setCart((current) => {
      const items = current.items.filter((item) => item.listingId !== listingId);
      return items.length === 0 ? EMPTY : { ...current, items };
    });
  }, []);

  const clear = useCallback(() => setCart(EMPTY), []);

  const value = useMemo(() => {
    const subtotal = cart.items.reduce((sum, item) => sum + item.price * item.qty, 0);
    const count = cart.items.reduce((sum, item) => sum + item.qty, 0);
    return {
      cart,
      ready,
      add,
      setQty,
      remove,
      clear,
      count,
      subtotal,
      total: subtotal + Number(cart.deliveryFee || 0),
      isEmpty: cart.items.length === 0,
      belowMinimum: cart.items.length > 0 && subtotal < Number(cart.minOrder || 0),
    };
  }, [cart, ready, add, setQty, remove, clear]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error('useCart must be used inside CartProvider');
  return context;
}
