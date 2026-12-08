/**
 * Smoke: Admin → Sellers shows pending applications (identity dedupe, not name).
 * Run: node scripts/smoke-admin-sellers.mjs
 */

import assert from "node:assert/strict";

function idKey(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function emailKey(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function applicationMatchesSeller(application, shop) {
  const appId = idKey(application.id);
  const appSlug = idKey(application.slug);
  const shopUid = idKey(shop.uid);
  const shopSlug = idKey(shop.slug);
  if (appId && (appId === shopUid || appId === shopSlug)) return true;
  if (appSlug && (appSlug === shopUid || appSlug === shopSlug)) return true;
  const appEmail = emailKey(application.email);
  const shopEmail = emailKey(shop.email);
  return Boolean(appEmail && shopEmail && appEmail === shopEmail);
}

/** Old bug: drop apps whose shop name already exists in local sellers. */
function applicationShopsFromNameFilter(apps, visibleSellers) {
  const names = new Set(
    visibleSellers.map((shop) => shop.shopName.trim().toLowerCase())
  );
  return apps.filter(
    (application) =>
      (application.status === "pending" || application.status === "approved") &&
      application.shopName.trim() &&
      !names.has(application.shopName.trim().toLowerCase())
  );
}

/** Fixed: dedupe by uid/slug/email only. */
function applicationShopsFromIdentity(apps, visibleSellers) {
  return apps.filter((application) => {
    if (
      application.status !== "pending" &&
      application.status !== "approved"
    ) {
      return false;
    }
    if (!application.shopName.trim()) return false;
    return !visibleSellers.some((shop) =>
      applicationMatchesSeller(application, shop)
    );
  });
}

function mergeSellerWithApplication(shop, application) {
  if (!application) return shop;
  const next = {
    ...shop,
    email: shop.email?.trim() || application.email,
    appliedAt: shop.appliedAt || application.appliedAt,
  };
  if (application.status === "approved" && shop.status === "pending") {
    return { ...next, status: "approved" };
  }
  if (
    application.status === "pending" &&
    shop.status !== "approved" &&
    shop.status !== "paused"
  ) {
    return { ...next, status: "pending", approvedAt: undefined };
  }
  return next;
}

function buildShops(allSellers, apps) {
  const visible = allSellers.map((shop) => {
    const match = apps.find((application) =>
      applicationMatchesSeller(application, shop)
    );
    return mergeSellerWithApplication(shop, match);
  });
  const extras = applicationShopsFromIdentity(apps, visible);
  return [...visible, ...extras];
}

function cleanApplicationId(id) {
  return id
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 128);
}

// --- old name filter hid pending apps that collided with demos ---
const demos = [
  {
    uid: "demo-green-grove",
    shopName: "Green Grove Goods",
    status: "approved",
    email: "hello@greengrove.eco",
  },
];
const collidingApp = {
  id: "firebaseuidabc123",
  slug: "green-grove-goods",
  shopName: "Green Grove Goods",
  status: "pending",
  email: "new-seller@example.com",
};
assert.equal(
  applicationShopsFromNameFilter([collidingApp], demos).length,
  0,
  "name filter drops pending apps that share a demo shop name (old bug)"
);
assert.equal(
  applicationShopsFromIdentity([collidingApp], demos).length,
  1,
  "identity dedupe keeps pending apps that only share a display name"
);

// --- same identity does not duplicate ---
const localPending = {
  uid: "FirebaseUidABC123",
  slug: "my-eco-shop",
  shopName: "My Eco Shop",
  status: "pending",
  email: "seller@example.com",
};
const sameApp = {
  id: cleanApplicationId("FirebaseUidABC123"),
  slug: "my-eco-shop",
  shopName: "My Eco Shop",
  status: "pending",
  email: "seller@example.com",
};
assert.equal(
  applicationShopsFromIdentity([sameApp], [localPending]).length,
  0,
  "same uid/email must not duplicate rows"
);

// --- buildShops surfaces pending for Admin even with demo name collision ---
const shops = buildShops(demos, [collidingApp]);
const pending = shops.filter((shop) => shop.status === "pending");
assert.equal(pending.length, 1);
assert.equal(pending[0].email, "new-seller@example.com");

// --- recover local none/rejected via Firestore pending ---
const brokenLocal = {
  uid: "firebaseuidabc123",
  slug: "my-eco-shop",
  shopName: "My Eco Shop",
  status: "none",
  email: "seller@example.com",
};
const recovered = buildShops([brokenLocal], [sameApp]);
assert.equal(recovered[0].status, "pending");
assert.equal(recovered.length, 1, "merged onto local row — no duplicate");

// --- uid cleaning preserves underscores and lowercases ---
assert.equal(cleanApplicationId("AbC_def-123"), "abc_def-123");
assert.equal(
  cleanApplicationId("FirebaseUidABC123"),
  "firebaseuidabc123"
);

// --- case-insensitive approve lookup ---
const apps = [sameApp];
const uid = "FirebaseUidABC123";
const found = apps.find(
  (row) => row.id.trim().toLowerCase() === uid.trim().toLowerCase()
);
assert.ok(found, "admin approve must resolve lowercased Firestore ids");

console.log("smoke-admin-sellers: ok");
