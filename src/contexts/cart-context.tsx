"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useAuth } from "@/contexts/auth-context";
import { clearAbandonedFlagIfNotOwned } from "@/lib/abandoned-cart";
import {
  clearGuestCartStorage,
  loadCartForOwner,
  markGuestCartSession,
  mergeCartItems,
  saveCartForOwner,
  type CartOwnerId,
} from "@/lib/cart-storage";
import { recordCartAction } from "@/lib/impact-storage";
import type { CartItem, Product } from "@/types";

interface CartContextValue {
  cart: CartItem[];
  /** True after auth-aware storage read — avoid treating empty as “no cart”. */
  hydrated: boolean;
  addToCart: (product: Product, quantity?: number) => void;
  removeFromCart: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  totalItems: number;
  totalPrice: number;
}

const CartContext = createContext<CartContextValue | undefined>(undefined);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [cart, setCart] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const ownerId: CartOwnerId = user?.uid ?? null;
  /** `undefined` until the first auth-aware load finishes. */
  const loadedOwnerRef = useRef<CartOwnerId | undefined>(undefined);
  const cartRef = useRef(cart);
  cartRef.current = cart;

  // Auth-aware hydrate / identity switch — never apply storage before Firebase settles
  useEffect(() => {
    if (authLoading) return;

    const previousOwner = loadedOwnerRef.current;
    const nextOwner = ownerId;
    let nextItems: CartItem[];

    if (previousOwner === undefined) {
      nextItems = loadCartForOwner(nextOwner);
    } else if (previousOwner === nextOwner) {
      return;
    } else if (!previousOwner && nextOwner) {
      // Sign-in: fold the guest session cart into the user cart once
      const guestItems = cartRef.current;
      const userItems = loadCartForOwner(nextOwner);
      nextItems = mergeCartItems(userItems, guestItems);
      clearGuestCartStorage();
      saveCartForOwner(nextOwner, nextItems);
    } else if (previousOwner && !nextOwner) {
      // Sign-out: never leave the signed-in cart visible as a guest cart
      markGuestCartSession();
      clearGuestCartStorage();
      nextItems = [];
    } else {
      // Account switch (uid A → uid B)
      nextItems = loadCartForOwner(nextOwner);
    }

    loadedOwnerRef.current = nextOwner;
    clearAbandonedFlagIfNotOwned(nextOwner);
    setCart(nextItems);
    setHydrated(true);
  }, [authLoading, ownerId]);

  // Persist only after hydration so the initial [] state never wipes storage
  useEffect(() => {
    if (!hydrated || authLoading) return;
    if (loadedOwnerRef.current !== ownerId) return;
    saveCartForOwner(ownerId, cart);
  }, [cart, hydrated, authLoading, ownerId]);

  const addToCart = useCallback((product: Product, quantity = 1) => {
    const qty = Math.max(1, Math.min(99, Math.floor(quantity)));
    setCart((prev) => {
      const existing = prev.findIndex((item) => item.id === product.id);
      if (existing !== -1) {
        const updated = [...prev];
        updated[existing] = {
          ...updated[existing],
          quantity: Math.min(99, updated[existing].quantity + qty),
        };
        return updated;
      }
      return [...prev, { ...product, quantity: qty }];
    });
    recordCartAction(product.name);
  }, []);

  const removeFromCart = useCallback((productId: string) => {
    setCart((prev) => prev.filter((item) => item.id !== productId));
  }, []);

  const updateQuantity = useCallback((productId: string, quantity: number) => {
    if (quantity < 1) return;
    setCart((prev) =>
      prev.map((item) => (item.id === productId ? { ...item, quantity } : item))
    );
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
  }, []);

  const { totalItems, totalPrice } = useMemo(() => {
    const items = cart.reduce((sum, item) => sum + item.quantity, 0);
    const price = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
    return { totalItems: items, totalPrice: price };
  }, [cart]);

  const value = useMemo(
    () => ({
      cart,
      hydrated,
      addToCart,
      removeFromCart,
      updateQuantity,
      clearCart,
      totalItems,
      totalPrice,
    }),
    [
      cart,
      hydrated,
      addToCart,
      removeFromCart,
      updateQuantity,
      clearCart,
      totalItems,
      totalPrice,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
}
