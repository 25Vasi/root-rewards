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
      error: "EMAIL_FROM is missing (RESEND_FROM_EMAIL fallback also empty).",
    };
  }
  return { ok: true, mode: "live", id: "re_test" };
}

/** Primary EMAIL_FROM, fallback RESEND_FROM_EMAIL — mirrors getEmailFrom. */
function resolveFrom({ emailFrom, resendFromEmail }) {
  return emailFrom || resendFromEmail || null;
}

function extractEmailAddress(fromOrTo) {
  const trimmed = String(fromOrTo ?? "").trim();
  const angle = trimmed.match(/<([^>]+)>/);
  return (angle?.[1] ?? trimmed).trim().toLowerCase();
}

function isTestOrPersonalFromAddress(from) {
  const addr = extractEmailAddress(from);
  if (!addr.includes("@")) return true;
  const domain = addr.slice(addr.lastIndexOf("@") + 1);
  return (
    domain === "resend.dev" ||
    domain === "gmail.com" ||
    domain === "googlemail.com"
  );
}

/** Recipient is always the signup email — never From / admin / env override. */
function resolveWelcomeRecipient(signupEmail, env = {}, vercelEnv = "production") {
  const forbidden = [
    "WELCOME_EMAIL_TO",
    "WELCOME_EMAIL_FORCE_TO",
    "EMAIL_TO",
    "RESEND_TO",
    "FORCE_EMAIL_TO",
  ];
  for (const key of forbidden) {
    if (env[key]?.trim() && vercelEnv === "production") {
      return { ok: false, error: key };
    }
  }
  const to = String(signupEmail ?? "").trim().toLowerCase();
  if (!to.includes("@")) return { ok: false, error: "email" };
  return { ok: true, to };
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

// --- from address preference: EMAIL_FROM primary ---
assert.equal(
  resolveFrom({
    emailFrom: "Forest Buddies <noreply@forestbuddies.com>",
    resendFromEmail: "other@example.com",
  }),
  "Forest Buddies <noreply@forestbuddies.com>"
);
assert.equal(
  resolveFrom({
    emailFrom: null,
    resendFromEmail: "legacy@forestbuddies.com",
  }),
  "legacy@forestbuddies.com"
);
assert.equal(resolveFrom({ emailFrom: null, resendFromEmail: null }), null);

// --- personal/test From must be detected (Resend owner-only delivery) ---
assert.equal(
  isTestOrPersonalFromAddress("cvasi.crisan@gmail.com"),
  true,
  "gmail From is test/personal"
);
assert.equal(
  isTestOrPersonalFromAddress("Forest Buddies <onboarding@resend.dev>"),
  true
);
assert.equal(
  isTestOrPersonalFromAddress("Forest Buddies <noreply@forestbuddies.com>"),
  false
);

// --- recipient is signup email only ---
assert.equal(
  resolveWelcomeRecipient("new.user@example.com").to,
  "new.user@example.com"
);
assert.equal(
  resolveWelcomeRecipient("new.user@example.com", {
    WELCOME_EMAIL_TO: "cvasi.crisan@gmail.com",
  }).ok,
  false,
  "env override must not pin welcome to admin inbox in production"
);
assert.equal(
  resolveWelcomeRecipient("new.user@example.com", {
    WELCOME_EMAIL_TO: "cvasi.crisan@gmail.com",
  }, "development").ok,
  true,
  "non-production may still send (override ignored for recipient resolution)"
);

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
assert.match(prodMissingFrom.error, /EMAIL_FROM/);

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

// --- inflight callers must await the same promise (not early-return skip) ---
async function simulateSharedInflight() {
  const inflight = new Map();
  let starts = 0;
  let finishes = 0;

  function ensure(uid) {
    const existing = inflight.get(uid);
    if (existing) return existing;
    starts += 1;
    const p = (async () => {
      await new Promise((r) => setTimeout(r, 20));
      finishes += 1;
      return { uid, ok: true };
    })().finally(() => inflight.delete(uid));
    inflight.set(uid, p);
    return p;
  }

  const [a, b] = await Promise.all([ensure("u1"), ensure("u1")]);
  assert.equal(starts, 1, "only one send should start");
  assert.equal(finishes, 1, "only one send should finish");
  assert.equal(a.uid, "u1");
  assert.equal(b.uid, "u1");
}

await simulateSharedInflight();

// Auth email is always Resend `to` (not Firestore email / admin).
function resolveAuthRecipient(authEmail, firestoreEmail) {
  return String(authEmail || firestoreEmail || "")
    .trim()
    .toLowerCase();
}
assert.equal(
  resolveAuthRecipient("new.user@example.com", "old@example.com"),
  "new.user@example.com",
  "Auth signup email wins as Resend to"
);

console.log("smoke-welcome-email: ok");
