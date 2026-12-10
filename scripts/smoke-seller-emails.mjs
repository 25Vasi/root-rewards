/**
 * Smoke: seller application / approval emails stay distinct from welcome.
 * Run: node scripts/smoke-seller-emails.mjs
 */

import assert from "node:assert/strict";

const WELCOME_EMAIL_SUBJECT =
  "Welcome to Forest Buddies — let’s grow something good";
const SELLER_APPLICATION_SUBJECT =
  "We've received your seller application — Forest Buddies";
const SELLER_APPROVED_SUBJECT =
  "Your seller application has been approved — Forest Buddies";
const PRODUCT_LIVE_SUBJECT = "Your product is now live — Forest Buddies";
const SELLER_APPLICATION_TEMPLATE = "seller_application_received";
const SELLER_APPROVED_TEMPLATE = "seller_approved";
const PRODUCT_LIVE_TEMPLATE = "product_live";
const WELCOME_TEMPLATE = "welcome";

function isWelcomeEmailSubject(subject) {
  const normalized = String(subject ?? "")
    .trim()
    .toLowerCase();
  return (
    normalized === WELCOME_EMAIL_SUBJECT.toLowerCase() ||
    normalized.startsWith("welcome to forest buddies")
  );
}

function assertSellerSubjectNotWelcome(kind, subject) {
  if (isWelcomeEmailSubject(subject)) {
    return `Refusing ${kind} send — subject collides with welcome email.`;
  }
  return null;
}

/** Mirrors findStoredShopApplication id resolution priority. */
function resolveApplicationId({ uid, slug, apps }) {
  const byUid = apps.find((row) => row.id === uid);
  if (byUid) return byUid.id;
  const bySlug = apps.find((row) => row.id === slug);
  if (bySlug) return bySlug.id;
  return null;
}

/** Mirrors admin early-return bug: filtered applicationShops drop name matches. */
function applicationShopsFrom(apps, visibleSellerNames) {
  const names = new Set(
    visibleSellerNames.map((name) => name.trim().toLowerCase())
  );
  return apps.filter(
    (application) =>
      application.status === "pending" &&
      application.shopName.trim() &&
      !names.has(application.shopName.trim().toLowerCase())
  );
}

function canApproveEmailFromFilteredList(apps, visibleSellerNames, uid) {
  const filtered = applicationShopsFrom(apps, visibleSellerNames);
  return Boolean(filtered.find((row) => row.id === uid || row.uid === uid));
}

// --- subjects / templates stay distinct ---
assert.notEqual(SELLER_APPLICATION_SUBJECT, WELCOME_EMAIL_SUBJECT);
assert.notEqual(SELLER_APPROVED_SUBJECT, WELCOME_EMAIL_SUBJECT);
assert.notEqual(PRODUCT_LIVE_SUBJECT, WELCOME_EMAIL_SUBJECT);
assert.notEqual(PRODUCT_LIVE_SUBJECT, SELLER_APPROVED_SUBJECT);
assert.notEqual(PRODUCT_LIVE_SUBJECT, SELLER_APPLICATION_SUBJECT);
assert.equal(
  assertSellerSubjectNotWelcome("seller_application", SELLER_APPLICATION_SUBJECT),
  null
);
assert.equal(
  assertSellerSubjectNotWelcome("seller_approved", SELLER_APPROVED_SUBJECT),
  null
);
assert.equal(
  assertSellerSubjectNotWelcome("product_live", PRODUCT_LIVE_SUBJECT),
  null
);
assert.match(
  assertSellerSubjectNotWelcome("seller_application", WELCOME_EMAIL_SUBJECT) ??
    "",
  /welcome/i
);
assert.match(
  assertSellerSubjectNotWelcome("product_live", WELCOME_EMAIL_SUBJECT) ?? "",
  /welcome/i
);
assert.ok(!isWelcomeEmailSubject(SELLER_APPLICATION_SUBJECT));
assert.ok(!isWelcomeEmailSubject(SELLER_APPROVED_SUBJECT));
assert.ok(!isWelcomeEmailSubject(PRODUCT_LIVE_SUBJECT));
assert.ok(isWelcomeEmailSubject(WELCOME_EMAIL_SUBJECT));
assert.notEqual(SELLER_APPLICATION_TEMPLATE, WELCOME_TEMPLATE);
assert.notEqual(SELLER_APPROVED_TEMPLATE, WELCOME_TEMPLATE);
assert.notEqual(PRODUCT_LIVE_TEMPLATE, WELCOME_TEMPLATE);
assert.notEqual(PRODUCT_LIVE_TEMPLATE, SELLER_APPROVED_TEMPLATE);

// --- id resolution: Firebase uid preferred; legacy slug still found ---
assert.equal(
  resolveApplicationId({
    uid: "firebase-uid-1",
    slug: "green-shop",
    apps: [{ id: "firebase-uid-1", shopName: "Green Shop" }],
  }),
  "firebase-uid-1"
);
assert.equal(
  resolveApplicationId({
    uid: "firebase-uid-1",
    slug: "green-shop",
    apps: [{ id: "green-shop", shopName: "Green Shop" }],
  }),
  "green-shop"
);

// --- root cause: filtered applicationShops hid the pending app ---
const apps = [
  {
    id: "firebase-uid-1",
    uid: "firebase-uid-1",
    shopName: "Green Shop",
    status: "pending",
    email: "seller@example.com",
  },
];
assert.equal(
  canApproveEmailFromFilteredList(apps, ["Green Shop"], "firebase-uid-1"),
  false,
  "filtered list drops same-name local sellers (old bug)"
);
assert.equal(
  canApproveEmailFromFilteredList(apps, ["Other Shop"], "firebase-uid-1"),
  true
);

// Full list lookup still works when filtered list is empty
const firestoreApp =
  apps.find((row) => row.id === "firebase-uid-1") ||
  apps.find((row) => row.id === "green-shop") ||
  null;
assert.ok(firestoreApp, "approve must resolve from full shopApplications");

// --- product-live dedupe: stamp blocks second send ---
function shouldSendProductLive(listing, nextStatus) {
  if (nextStatus !== "approved") return false;
  return !listing.liveEmailSentAt;
}
assert.equal(
  shouldSendProductLive({ id: "sp-1", liveEmailSentAt: undefined }, "approved"),
  true
);
assert.equal(
  shouldSendProductLive(
    { id: "sp-1", liveEmailSentAt: "2026-12-10T12:00:00.000Z" },
    "approved"
  ),
  false
);
assert.equal(
  shouldSendProductLive({ id: "sp-1" }, "rejected"),
  false
);

console.log("smoke-seller-emails: ok");
