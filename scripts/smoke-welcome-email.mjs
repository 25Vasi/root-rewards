/**
 * Smoke: welcome email durable-dedupe + production Resend guard + API contract.
 * Run: node scripts/smoke-welcome-email.mjs
 */

import assert from "node:assert/strict";

// Mirrors src/lib/firebase/firestore.ts welcomeEmailAlreadySent
function welcomeEmailAlreadySent(profile) {
  if (profile.welcomeEmailSentAt) return true;
  if (!profile.welcomeEmailId) return false;
  return (
    profile.welcomeEmailMode === "live" || profile.welcomeEmailMode === "demo"
  );
}

// Mirrors soft-dedupe keying (uid only — never email)
function softDedupeKey(userId) {
  const uid = String(userId ?? "").trim();
  if (!uid) return null;
  return uid.toLowerCase();
}

// Mirrors sendWelcomeEmail production refusal when key missing
function resolveSendMode({ hasResendApiKey, hasFrom, vercelEnv }) {
  if (!hasResendApiKey) {
    if (vercelEnv === "production") {
      return { ok: false, error: "RESEND_API_KEY is missing or invalid." };
    }
    return { ok: true, mode: "demo", id: "demo_test" };
  }
  if (!hasFrom) {
    return {
      ok: false,
      error: "RESEND_FROM_EMAIL is missing (EMAIL_FROM fallback also empty).",
    };
  }
  return { ok: true, mode: "live", id: "re_test" };
}

function resolveFrom({ resendFromEmail, emailFrom }) {
  return resendFromEmail || emailFrom || null;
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
  welcomeEmailAlreadySent({
    welcomeEmailId: null,
    welcomeEmailMode: null,
    welcomeEmailSentAt: "2026-01-01T00:00:00.000Z",
  }),
  true,
  "sentAt alone is durable"
);
assert.equal(
  welcomeEmailAlreadySent({ welcomeEmailId: null, welcomeEmailMode: null }),
  false,
  "fresh profile must send"
);

// --- soft dedupe is uid-only ---
assert.equal(softDedupeKey(""), null, "missing uid rejected");
assert.equal(softDedupeKey("UID-1"), "uid-1");
assert.notEqual(
  softDedupeKey("uid-new"),
  softDedupeKey("uid-old"),
  "recreated account must not share soft-dedupe key"
);

// --- from address preference ---
assert.equal(
  resolveFrom({
    resendFromEmail: "Forest Buddies <noreply@forestbuddies.com>",
    emailFrom: "old@example.com",
  }),
  "Forest Buddies <noreply@forestbuddies.com>"
);
assert.equal(
  resolveFrom({ resendFromEmail: null, emailFrom: "legacy@forestbuddies.com" }),
  "legacy@forestbuddies.com"
);
assert.equal(resolveFrom({ resendFromEmail: null, emailFrom: null }), null);

// --- production must not silent-demo ---
const prodMissing = resolveSendMode({
  hasResendApiKey: false,
  hasFrom: true,
  vercelEnv: "production",
});
assert.equal(prodMissing.ok, false);
assert.match(prodMissing.error, /RESEND_API_KEY/);

const prodMissingFrom = resolveSendMode({
  hasResendApiKey: true,
  hasFrom: false,
  vercelEnv: "production",
});
assert.equal(prodMissingFrom.ok, false);
assert.match(prodMissingFrom.error, /RESEND_FROM_EMAIL/);

const localMissing = resolveSendMode({
  hasResendApiKey: false,
  hasFrom: true,
  vercelEnv: "development",
});
assert.equal(localMissing.ok, true);
assert.equal(localMissing.mode, "demo");

const live = resolveSendMode({
  hasResendApiKey: true,
  hasFrom: true,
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
