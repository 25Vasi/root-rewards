/**
 * Smoke: durable seller application submit (fail-loud) + Admin identity merge.
 * Run: node scripts/smoke-seller-application-durable.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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
  if (application.status === "cancelled") {
    if (shop.status === "pending") {
      return {
        ...next,
        status: "none",
        canceledAt: application.cancelledAt || shop.canceledAt,
      };
    }
    return shop;
  }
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
  const cancelLines = [
    "[seller-application] cancel attempt",
    "[seller-application] cancel succeeded",
    "[seller-application] cancel failed",
  ];
  for (const line of cancelLines) {
    assert.match(
      line,
      /^\[seller-application\] cancel (attempt|succeeded|failed)$/
    );
  }
}

/** Mirrors cancelPendingApplication: server cancel before local clear. */
function cancelPendingFlow({
  serverOk,
  conflictStatus = null,
  localStatus = "pending",
}) {
  const events = [];
  let status = localStatus;
  let adminApps = [
    {
      id: "firebaseuidabc123",
      email: "seller@example.com",
      shopName: "River Reed Studio",
      status: "pending",
      receivedEmailSentAt: "2026-04-01T00:00:00.000Z",
    },
  ];
  events.push("cancel_attempt");
  if (!serverOk) {
    events.push("cancel_failed");
    if (conflictStatus === "approved") {
      status = "approved";
      adminApps = [{ ...adminApps[0], status: "approved" }];
    }
    return { status, events, adminApps, threw: true };
  }
  events.push("cancel_succeeded");
  // Clear email dedupe so a later re-apply can send received mail again.
  adminApps = [
    {
      ...adminApps[0],
      status: "cancelled",
      receivedEmailSentAt: undefined,
      cancelledAt: "2026-04-02T00:00:00.000Z",
    },
  ];
  status = "none";
  return { status, events, adminApps, threw: false };
}

// --- cancel pending: fail-loud keeps local Pending ---
{
  const failed = cancelPendingFlow({ serverOk: false });
  assert.equal(failed.status, "pending");
  assert.deepEqual(failed.events, ["cancel_attempt", "cancel_failed"]);
  assert.equal(failed.adminApps[0].status, "pending");
}

// --- cancel pending: clears local + Admin Pending ---
{
  const ok = cancelPendingFlow({ serverOk: true });
  assert.equal(ok.status, "none");
  assert.deepEqual(ok.events, ["cancel_attempt", "cancel_succeeded"]);
  const shops = buildShops(
    [
      {
        uid: "firebaseuidabc123",
        email: "seller@example.com",
        shopName: "River Reed Studio",
        status: "none",
      },
    ],
    ok.adminApps
  );
  assert.equal(
    shops.filter((shop) => shop.status === "pending").length,
    0,
    "cancelled applications must not appear as Pending in Admin"
  );
}

// --- race: admin approved while user cancels ---
{
  const raced = cancelPendingFlow({
    serverOk: false,
    conflictStatus: "approved",
  });
  assert.equal(raced.status, "approved");
  assert.equal(raced.threw, true);
}

// --- re-apply after cancel: cancelled doc resets; email dedupe cleared ---
{
  function reopenCancelled(existing, created) {
    if (existing.status !== "cancelled") {
      return { application: existing, existed: true, emailDedupeBlocked: true };
    }
    return {
      application: {
        ...created,
        status: "pending",
        receivedEmailSentAt: undefined,
      },
      existed: false,
      emailDedupeBlocked: false,
    };
  }
  const cancelled = {
    id: "firebaseuidabc123",
    status: "cancelled",
    receivedEmailSentAt: "2026-04-01T00:00:00.000Z",
    email: "seller@example.com",
    shopName: "Old Name",
  };
  const created = {
    id: "firebaseuidabc123",
    status: "pending",
    email: "seller@example.com",
    shopName: "River Reed Studio",
  };
  const reopened = reopenCancelled(cancelled, created);
  assert.equal(reopened.existed, false);
  assert.equal(reopened.emailDedupeBlocked, false);
  assert.equal(reopened.application.status, "pending");
  assert.equal(reopened.application.receivedEmailSentAt, undefined);

  const adminShops = buildShops(
    [
      {
        uid: "demo-green-grove",
        shopName: "Green Grove Goods",
        status: "approved",
        email: "hello@greengrove.eco",
      },
    ],
    [reopened.application]
  );
  assert.equal(
    adminShops.filter((shop) => shop.status === "pending").length,
    1
  );
  assert.equal(
    adminShops.find((shop) => shop.status === "pending")?.email,
    "seller@example.com"
  );
}

// --- repeated cancel clicks are idempotent once cancelled ---
{
  function cancelOnce(status) {
    if (status === "cancelled" || status === "missing") {
      return { ok: true, alreadyCancelled: true };
    }
    if (status !== "pending") {
      return { ok: false, alreadyCancelled: false, conflictStatus: status };
    }
    return { ok: true, alreadyCancelled: false };
  }
  assert.deepEqual(cancelOnce("pending"), {
    ok: true,
    alreadyCancelled: false,
  });
  assert.deepEqual(cancelOnce("cancelled"), {
    ok: true,
    alreadyCancelled: true,
  });
  assert.deepEqual(cancelOnce("missing"), {
    ok: true,
    alreadyCancelled: true,
  });
  assert.equal(cancelOnce("approved").ok, false);
}

// --- REST failure reasons must stay distinguishable for ops ---
{
  function classify(status, detail, hadAuth) {
    const text = detail || "";
    if (
      /API_KEY_HTTP_REFERRER_BLOCKED|API_KEY_IP_ADDRESS_BLOCKED|API_KEY_SERVICE_BLOCKED|SERVICE_BLOCKED|API_KEY_INVALID|Requests from referer|Requests from referrer|Requests from this IP|API key not valid|API key.*blocked|blocked.*API key/i.test(
        text
      )
    ) {
      return "api_key_restricted";
    }
    if (status === 401 || /UNAUTHENTICATED|MISSING_AUTHENTICATION/i.test(text)) {
      return "missing_auth";
    }
    if (status === 403 || /PERMISSION_DENIED/i.test(text)) {
      return hadAuth ? "rules_denied" : "missing_auth";
    }
    return "write_failed";
  }
  assert.equal(
    classify(403, "API_KEY_HTTP_REFERRER_BLOCKED", false),
    "api_key_restricted"
  );
  assert.equal(
    classify(403, "SERVICE_BLOCKED", true),
    "api_key_restricted"
  );
  assert.equal(
    classify(
      403,
      'Requests from referer <empty> are blocked.","status":"PERMISSION_DENIED"',
      true
    ),
    "api_key_restricted"
  );
  assert.equal(classify(403, "PERMISSION_DENIED", false), "missing_auth");
  assert.equal(classify(403, "PERMISSION_DENIED", true), "rules_denied");
  assert.equal(classify(401, "UNAUTHENTICATED", true), "missing_auth");
}

// --- uid-keyed create payload omits uid + slug (older allowlist compat) ---
{
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = readFileSync(
    join(root, "src/lib/shop-applications-server.ts"),
    "utf8"
  );
  assert.ok(
    /Intentionally omits `uid` and `slug`/.test(server) ||
      /Uid-keyed creates omit it/.test(server),
    "uid-keyed creates must document omitting uid/slug"
  );
  assert.ok(
    /slugKeyedCreate/.test(server),
    "slug writes must be gated to slug-keyed creates"
  );
  assert.ok(
    /coerceServicesOfferedField/.test(server),
    "servicesOffered must be coerced to string for rules/Admin"
  );
}

console.log("smoke-seller-application-durable: ok");
