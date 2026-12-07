/**
 * Smoke: welcome email durable-dedupe + production Resend guard + API contract.
 * Run: node scripts/smoke-welcome-email.mjs
 */

import assert from "node:assert/strict";

// Mirrors src/lib/firebase/firestore.ts welcomeEmailAlreadySent
function welcomeEmailAlreadySent(profile) {
  if (!profile.welcomeEmailId) return false;
  return (
    profile.welcomeEmailMode === "live" || profile.welcomeEmailMode === "demo"
  );
}

// Mirrors soft-dedupe keying (uid only — never email)
function softDedupeKey(userId, email) {
  const uid = String(userId ?? "").trim();
  if (!uid) return null;
  return uid.toLowerCase();
}

// Mirrors src/lib/email/send.ts production refusal when key missing
function resolveSendMode({ hasResendApiKey, vercelEnv }) {
  if (!hasResendApiKey) {
    if (vercelEnv === "production") {
      return { ok: false, error: "RESEND_API_KEY is not configured in production." };
    }
    return { ok: true, mode: "demo", id: "demo_test" };
  }
  return { ok: true, mode: "live", id: "re_test" };
}

// --- durable skip ---
assert.equal(
  welcomeEmailAlreadySent({ welcomeEmailId: null, welcomeEmailMode: "live" }),
  false,
  "mode alone must not block send"
);
assert.equal(
  welcomeEmailAlreadySent({ welcomeEmailId: "abc", welcomeEmailMode: "skipped" }),
  false,
  "skipped must retry"
);
assert.equal(
  welcomeEmailAlreadySent({ welcomeEmailId: "abc", welcomeEmailMode: "live" }),
  true
);
assert.equal(
  welcomeEmailAlreadySent({ welcomeEmailId: null, welcomeEmailMode: null }),
  false,
  "fresh profile must send"
);

// --- soft dedupe is uid-only ---
assert.equal(softDedupeKey("", "a@b.com"), null, "missing uid rejected");
assert.equal(softDedupeKey("UID-1", "a@b.com"), "uid-1");
assert.notEqual(
  softDedupeKey("uid-new", "same@email.com"),
  softDedupeKey("uid-old", "same@email.com"),
  "recreated account must not share soft-dedupe key"
);

// --- production must not silent-demo ---
const prodMissing = resolveSendMode({
  hasResendApiKey: false,
  vercelEnv: "production",
});
assert.equal(prodMissing.ok, false);
assert.match(prodMissing.error, /RESEND_API_KEY/);

const localMissing = resolveSendMode({
  hasResendApiKey: false,
  vercelEnv: "development",
});
assert.equal(localMissing.ok, true);
assert.equal(localMissing.mode, "demo");

const live = resolveSendMode({
  hasResendApiKey: true,
  vercelEnv: "production",
});
assert.equal(live.ok, true);
assert.equal(live.mode, "live");

// --- API body contract ---
function welcomeBodyValid(body) {
  const email = String(body.email ?? "").trim();
  const userId = String(body.userId ?? "").trim();
  if (!email.includes("@")) return { ok: false, error: "email" };
  if (!userId) return { ok: false, error: "userId" };
  return { ok: true };
}
assert.equal(welcomeBodyValid({ email: "a@b.com" }).ok, false);
assert.equal(welcomeBodyValid({ email: "a@b.com", userId: "u1" }).ok, true);

console.log("smoke-welcome-email: ok");
