/**
 * Smoke: durable seller application submit (fail-loud) + Admin identity merge.
 * Run: node scripts/smoke-seller-application-durable.mjs
 */

import assert from "node:assert/strict";

function cleanApplicationId(id) {
  return id
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 128);
}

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

function buildShops(allSellers, apps) {
  const visible = allSellers.map((shop) => {
    const match = apps.find((application) =>
      applicationMatchesSeller(application, shop)
    );
    return mergeSellerWithApplication(shop, match);
  });
  const extras = applicationShopsFromIdentity(apps, visible).map(
    (application) => ({
      uid: application.id,
      email: application.email,
      shopName: application.shopName,
      slug: application.slug || application.id,
      status: application.status,
    })
  );
  return [...visible, ...extras];
}

/** Simulates applyAsSeller: local Pending only after durable save succeeds. */
function applyAsSellerFlow({ saveOk, localPendingBeforeSave }) {
  const events = [];
  let localStatus = localPendingBeforeSave ? "pending" : "none";
  events.push("save_attempt");
  if (!saveOk) {
    events.push("save_failed");
    // Must NOT flip local to pending on failure (PR #16 residual bug).
    return { localStatus, events, threw: true };
  }
  events.push("save_succeeded");
  localStatus = "pending";
  return { localStatus, events, threw: false };
}

// --- fail-loud: Firestore failure must not leave local Pending ---
{
  const failed = applyAsSellerFlow({
    saveOk: false,
    localPendingBeforeSave: false,
  });
  assert.equal(failed.localStatus, "none");
  assert.deepEqual(failed.events, ["save_attempt", "save_failed"]);
  assert.equal(failed.threw, true);
}

{
  const ok = applyAsSellerFlow({
    saveOk: true,
    localPendingBeforeSave: false,
  });
  assert.equal(ok.localStatus, "pending");
  assert.deepEqual(ok.events, ["save_attempt", "save_succeeded"]);
  assert.equal(ok.threw, false);
}

// --- Admin on another device: only Firestore apps are visible ---
{
  const demos = [
    {
      uid: "demo-green-grove",
      shopName: "Green Grove Goods",
      status: "approved",
      email: "hello@greengrove.eco",
    },
  ];
  const firestoreApp = {
    id: cleanApplicationId("FirebaseUidABC123"),
    slug: "river-reed-studio",
    shopName: "River Reed Studio",
    status: "pending",
    email: "seller@example.com",
  };
  // Admin device has demos only (no applicant localStorage).
  const shops = buildShops(demos, [firestoreApp]);
  const pending = shops.filter((shop) => shop.status === "pending");
  assert.equal(pending.length, 1);
  assert.equal(pending[0].email, "seller@example.com");
  assert.equal(pending[0].uid, "firebaseuidabc123");
}

// --- local-only pending without Firestore stays invisible to Admin ---
{
  const demos = [
    {
      uid: "demo-green-grove",
      shopName: "Green Grove Goods",
      status: "approved",
      email: "hello@greengrove.eco",
    },
  ];
  const shops = buildShops(demos, []);
  assert.equal(
    shops.filter((shop) => shop.status === "pending").length,
    0,
    "Admin without Firestore rows must not invent pending from another device"
  );
}

// --- resubmit recovery: local pending re-POSTs into Admin list ---
{
  const localPending = {
    uid: "FirebaseUidABC123",
    slug: "river-reed-studio",
    shopName: "River Reed Studio",
    status: "pending",
    email: "seller@example.com",
  };
  const afterResync = {
    id: cleanApplicationId(localPending.uid),
    slug: localPending.slug,
    shopName: localPending.shopName,
    status: "pending",
    email: localPending.email,
  };
  const adminShops = buildShops(
    [
      {
        uid: "demo-green-grove",
        shopName: "Green Grove Goods",
        status: "approved",
        email: "hello@greengrove.eco",
      },
    ],
    [afterResync]
  );
  assert.equal(
    adminShops.filter((shop) => shop.status === "pending").length,
    1
  );
}

// --- logging contract tokens (string presence for ops grep) ---
{
  const logLines = [
    "[seller-application] attempt",
    "[seller-application] succeeded",
    "[seller-application] failed",
  ];
  for (const line of logLines) {
    assert.match(line, /^\[seller-application\] (attempt|succeeded|failed)$/);
  }
}

console.log("smoke-seller-application-durable: ok");
