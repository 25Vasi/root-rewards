import type { CartItem } from "@/types";

/** Legacy + guest cart blob (device localStorage). */
export const CART_STORAGE_KEY = "forest-buddies-cart";
/** Marks that this browser tab/session may keep a guest cart. */
export const CART_GUEST_SESSION_KEY = "forest-buddies-cart-session";
/** Cause gift amounts attached to the cart (cleared with stale carts). */
export const CART_GIFTS_KEY = "forest-buddies-cart-cause-gifts";

export type CartOwnerId = string | null;

export interface StoredCartPayload {
  version: 1;
  ownerId: CartOwnerId;
  items: CartItem[];
}

function userCartKey(uid: string): string {
  return `${CART_STORAGE_KEY}:user:${uid}`;
}

function isCartItem(value: unknown): value is CartItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<CartItem>;
  return typeof item.id === "string" && typeof item.quantity === "number";
}

/** Accept legacy CartItem[] or v1 owned payload. */
export function parseStoredCart(raw: string | null): StoredCartPayload | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return {
        version: 1,
        ownerId: null,
        items: parsed.filter(isCartItem),
      };
    }
    if (!parsed || typeof parsed !== "object") return null;
    const obj = parsed as Partial<StoredCartPayload>;
    const items = Array.isArray(obj.items) ? obj.items.filter(isCartItem) : [];
    const ownerId =
      typeof obj.ownerId === "string" && obj.ownerId.trim()
        ? obj.ownerId
        : null;
    return { version: 1, ownerId, items };
  } catch {
    return null;
  }
}

function readKey(key: string): StoredCartPayload | null {
  if (typeof window === "undefined") return null;
  try {
    return parseStoredCart(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeKey(key: string, payload: StoredCartPayload) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // private mode / quota
  }
}

function removeKey(key: string) {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/** True when this tab already claimed a guest cart session. */
export function hasGuestCartSession(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return sessionStorage.getItem(CART_GUEST_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function markGuestCartSession() {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(CART_GUEST_SESSION_KEY, "1");
  } catch {
    // ignore
  }
}

export function clearGuestCartSession() {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(CART_GUEST_SESSION_KEY);
  } catch {
    // ignore
  }
}

/** Drop legacy/guest cart + cause gifts from localStorage. */
export function clearGuestCartStorage() {
  removeKey(CART_STORAGE_KEY);
  removeKey(CART_GIFTS_KEY);
}

export function clearUserCartStorage(uid: string) {
  removeKey(userCartKey(uid));
}

/**
 * Load the cart that belongs to the current auth identity.
 * - Signed-in: user-scoped localStorage (never the anonymous blob).
 * - Guest, continuing session: guest localStorage only if ownerId is null.
 * - Guest, new session: ignore/clear stale localStorage and start empty.
 */
export function loadCartForOwner(ownerId: CartOwnerId): CartItem[] {
  if (typeof window === "undefined") return [];

  if (ownerId) {
    const scoped = readKey(userCartKey(ownerId));
    if (scoped && scoped.ownerId === ownerId) {
      // Drop anonymous leftovers so they cannot resurface later
      removeKey(CART_STORAGE_KEY);
      return scoped.items;
    }
    // One-time migrate: unscoped blob only if it already claimed this uid
    const legacy = readKey(CART_STORAGE_KEY);
    if (legacy && legacy.ownerId === ownerId) {
      writeKey(userCartKey(ownerId), {
        version: 1,
        ownerId,
        items: legacy.items,
      });
      removeKey(CART_STORAGE_KEY);
      return legacy.items;
    }
    // Signed-in shoppers never inherit a guest/legacy cart on this device
    if (legacy) removeKey(CART_STORAGE_KEY);
    return [];
  }

  // Anonymous: require an active tab session before trusting localStorage
  if (!hasGuestCartSession()) {
    clearGuestCartStorage();
    markGuestCartSession();
    return [];
  }

  const guest = readKey(CART_STORAGE_KEY);
  if (!guest || guest.ownerId !== null) {
    clearGuestCartStorage();
    return [];
  }
  return guest.items;
}

export function saveCartForOwner(ownerId: CartOwnerId, items: CartItem[]) {
  if (typeof window === "undefined") return;

  const payload: StoredCartPayload = {
    version: 1,
    ownerId,
    items,
  };

  if (ownerId) {
    writeKey(userCartKey(ownerId), payload);
    // Keep the shared guest key from leaking a signed-in cart
    const guest = readKey(CART_STORAGE_KEY);
    if (guest && guest.ownerId === ownerId) {
      clearGuestCartStorage();
    }
    return;
  }

  markGuestCartSession();
  if (items.length === 0) {
    clearGuestCartStorage();
    return;
  }
  writeKey(CART_STORAGE_KEY, payload);
}

/** Merge guest lines into a user cart (same product id sums qty, capped at 99). */
export function mergeCartItems(
  primary: CartItem[],
  incoming: CartItem[]
): CartItem[] {
  if (incoming.length === 0) return primary;
  const next = [...primary];
  for (const item of incoming) {
    const idx = next.findIndex((row) => row.id === item.id);
    if (idx === -1) {
      next.push({ ...item, quantity: Math.min(99, Math.max(1, item.quantity)) });
      continue;
    }
    next[idx] = {
      ...next[idx],
      quantity: Math.min(99, next[idx].quantity + item.quantity),
    };
  }
  return next;
}
