/**
 * Smoke: cart ownership parse / merge / reminder gating helpers.
 * Run: node scripts/smoke-cart-ownership.mjs
 */

import assert from "node:assert/strict";

// Inline mirrors of pure helpers (no DOM) — keep in sync with src/lib/cart-storage.ts
function parseStoredCart(raw) {
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  if (Array.isArray(parsed)) {
    return { version: 1, ownerId: null, items: parsed };
  }
  return {
    version: 1,
    ownerId: typeof parsed.ownerId === "string" ? parsed.ownerId : null,
    items: Array.isArray(parsed.items) ? parsed.items : [],
  };
}

function mergeCartItems(primary, incoming) {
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

function shouldShowAbandonedReminder(cartLength, state, ownerId = null) {
  if (cartLength <= 0) return false;
  if (!state.flagged || !state.flaggedAt) return false;
  if (state.ownerId !== ownerId) return false;
  return true;
}

const legacy = parseStoredCart(
  JSON.stringify([{ id: "a", quantity: 2, name: "Tee", price: 10 }])
);
assert.equal(legacy.ownerId, null);
assert.equal(legacy.items.length, 1);

const owned = parseStoredCart(
  JSON.stringify({
    version: 1,
    ownerId: "uid-1",
    items: [{ id: "b", quantity: 1 }],
  })
);
assert.equal(owned.ownerId, "uid-1");

const merged = mergeCartItems(
  [{ id: "a", quantity: 1 }],
  [{ id: "a", quantity: 2 }, { id: "b", quantity: 1 }]
);
assert.equal(merged.find((i) => i.id === "a").quantity, 3);
assert.equal(merged.find((i) => i.id === "b").quantity, 1);

assert.equal(
  shouldShowAbandonedReminder(1, { flagged: true, flaggedAt: "x", ownerId: null }, null),
  true
);
assert.equal(
  shouldShowAbandonedReminder(1, { flagged: true, flaggedAt: "x", ownerId: null }, "uid-1"),
  false
);
assert.equal(
  shouldShowAbandonedReminder(0, { flagged: true, flaggedAt: "x", ownerId: null }, null),
  false
);

console.log("smoke-cart-ownership: ok");
