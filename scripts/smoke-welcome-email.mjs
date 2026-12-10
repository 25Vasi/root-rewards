/**
 * Smoke: welcome email signup-only + durable server dedupe + admin skip.
 * Run: node scripts/smoke-welcome-email.mjs  (or npm run smoke:welcome-email)
 */

import assert from "node:assert/strict";

// Mirrors src/lib/email/welcome-dedupe.ts alreadySentFromFields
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

/** Mirrors isAdminUser / ADMIN_EMAIL gate on the welcome route. */
const ADMIN_EMAIL = "cvasi.crisan@gmail.com";
function isAdminUser(email) {
  return Boolean(email && email.toLowerCase() === ADMIN_EMAIL.toLowerCase());
}

/** Mirrors route parseSignupMethod — only real signup paths. */
function parseSignupMethod(raw) {
  const v = String(raw ?? "").trim();
  if (v === "email_password" || v === "google") return v;
  return null;
}

/** Server refuses when body email !== verified token email. */
function emailMatchesToken(bodyEmail, tokenEmail) {
  const a = String(bodyEmail ?? "").trim().toLowerCase();
  const b = String(tokenEmail ?? "").trim().toLowerCase();
  return Boolean(a && b && a === b && a.includes("@"));
}

/** Simulate server decision before Resend (no network). */
function welcomeRouteDecision(input) {
  const {
    idTokenOk,
    tokenUid,
    tokenEmail,
    bodyEmail,
    bodyUserId,
    signupMethod,
    durableAlreadySent,
    warmInstanceSeen,
  } = input;

  if (!idTokenOk) {
    return { action: "reject", status: 401, reason: "invalid_id_token" };
  }
  const to = String(bodyEmail ?? "").trim().toLowerCase();
  if (!to.includes("@")) {
    return { action: "reject", status: 400, reason: "invalid_email" };
  }
  const userId = String(bodyUserId ?? "").trim();
  if (!userId) {
    return { action: "reject", status: 400, reason: "missing_userId" };
  }
  if (userId !== tokenUid) {
    return { action: "skip", reason: "uid_mismatch", status: 403 };
  }
  if (!emailMatchesToken(to, tokenEmail)) {
    return { action: "skip", reason: "email_mismatch", status: 403 };
  }
  const method = parseSignupMethod(signupMethod);
  if (!method) {
    return { action: "skip", reason: "not_signup_path", status: 403 };
  }
  if (isAdminUser(to)) {
    return { action: "skip", reason: "admin_email", status: 200 };
  }
  if (warmInstanceSeen) {
    return { action: "skip", reason: "warm_instance_soft_dedupe", status: 200 };
  }
  if (durableAlreadySent) {
    return { action: "skip", reason: "already_sent", status: 200 };
  }
  return { action: "send", reason: null, status: 200, to, userId, method };
}

/** Atomic claim simulation: first writer wins welcomeEmailSentAt. */
function simulateDurableClaim(store, uid, mark) {
  const existing = store.get(uid);
  if (existing && welcomeEmailAlreadySent(existing)) {
    return { claimed: false, reason: "already_sent" };
  }
  store.set(uid, {
    welcomeEmailId: mark.id,
    welcomeEmailMode: mark.mode,
    welcomeEmailSentAt: mark.sentAt,
  });
  return { claimed: true, reason: null };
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

/** Client trigger policy: only register + Google isNewUser. */
function shouldClientTriggerWelcome({ path, isNewUser, email }) {
  if (path === "auth_bootstrap" || path === "refresh" || path === "sign_in") {
    return false;
  }
  if (path === "google" && isNewUser !== true) return false;
  if (isAdminUser(email)) return false;
  return path === "email_password" || path === "google";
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

// --- production must not silent-demo ---
const prodMissing = resolveSendMode({
  hasResendApiKey: false,
  hasFrom: true,
  vercelEnv: "production",
});
assert.equal(prodMissing.ok, false);
assert.match(prodMissing.error, /RESEND_API_KEY/);

const live = resolveSendMode({
  hasResendApiKey: true,
  hasFrom: true,
  vercelEnv: "production",
});
assert.equal(live.ok, true);
assert.equal(live.mode, "live");

// --- first signup sends once ---
{
  const first = welcomeRouteDecision({
    idTokenOk: true,
    tokenUid: "uid-new",
    tokenEmail: "new.user@example.com",
    bodyEmail: "new.user@example.com",
    bodyUserId: "uid-new",
    signupMethod: "email_password",
    durableAlreadySent: false,
    warmInstanceSeen: false,
  });
  assert.equal(first.action, "send", "first signup must send");
  assert.equal(first.to, "new.user@example.com");

  const store = new Map();
  const claim1 = simulateDurableClaim(store, "uid-new", {
    id: "re_1",
    mode: "live",
    sentAt: "2026-04-10T00:00:00.000Z",
  });
  assert.equal(claim1.claimed, true);

  // --- refresh / second call skipped (durable) ---
  const second = welcomeRouteDecision({
    idTokenOk: true,
    tokenUid: "uid-new",
    tokenEmail: "new.user@example.com",
    bodyEmail: "new.user@example.com",
    bodyUserId: "uid-new",
    signupMethod: "email_password",
    durableAlreadySent: welcomeEmailAlreadySent(store.get("uid-new")),
    warmInstanceSeen: false,
  });
  assert.equal(second.action, "skip");
  assert.equal(second.reason, "already_sent");

  const claim2 = simulateDurableClaim(store, "uid-new", {
    id: "re_2",
    mode: "live",
    sentAt: "2026-04-10T00:01:00.000Z",
  });
  assert.equal(claim2.claimed, false);
  assert.equal(claim2.reason, "already_sent");
  assert.equal(store.get("uid-new").welcomeEmailId, "re_1");
}

// --- auth_bootstrap / refresh client paths never trigger ---
assert.equal(
  shouldClientTriggerWelcome({
    path: "auth_bootstrap",
    isNewUser: false,
    email: "a@b.com",
  }),
  false
);
assert.equal(
  shouldClientTriggerWelcome({
    path: "refresh",
    isNewUser: false,
    email: "a@b.com",
  }),
  false
);
assert.equal(
  shouldClientTriggerWelcome({
    path: "google",
    isNewUser: false,
    email: "a@b.com",
  }),
  false,
  "returning Google sign-in must not welcome"
);
assert.equal(
  shouldClientTriggerWelcome({
    path: "google",
    isNewUser: true,
    email: "a@b.com",
  }),
  true
);
assert.equal(
  shouldClientTriggerWelcome({
    path: "email_password",
    isNewUser: true,
    email: "a@b.com",
  }),
  true
);

// --- admin email skipped ---
{
  const admin = welcomeRouteDecision({
    idTokenOk: true,
    tokenUid: "uid-admin",
    tokenEmail: ADMIN_EMAIL,
    bodyEmail: ADMIN_EMAIL,
    bodyUserId: "uid-admin",
    signupMethod: "email_password",
    durableAlreadySent: false,
    warmInstanceSeen: false,
  });
  assert.equal(admin.action, "skip");
  assert.equal(admin.reason, "admin_email");
  assert.equal(
    shouldClientTriggerWelcome({
      path: "email_password",
      isNewUser: true,
      email: ADMIN_EMAIL,
    }),
    false
  );
}

// --- token email mismatch rejected ---
{
  const mismatch = welcomeRouteDecision({
    idTokenOk: true,
    tokenUid: "uid-1",
    tokenEmail: "real@example.com",
    bodyEmail: "spoof@example.com",
    bodyUserId: "uid-1",
    signupMethod: "email_password",
    durableAlreadySent: false,
    warmInstanceSeen: false,
  });
  assert.equal(mismatch.action, "skip");
  assert.equal(mismatch.reason, "email_mismatch");
}

// --- non-signup method rejected ---
assert.equal(parseSignupMethod("auth_bootstrap"), null);
assert.equal(parseSignupMethod("email_password"), "email_password");
{
  const bootstrap = welcomeRouteDecision({
    idTokenOk: true,
    tokenUid: "uid-1",
    tokenEmail: "a@b.com",
    bodyEmail: "a@b.com",
    bodyUserId: "uid-1",
    signupMethod: "auth_bootstrap",
    durableAlreadySent: false,
    warmInstanceSeen: false,
  });
  assert.equal(bootstrap.action, "skip");
  assert.equal(bootstrap.reason, "not_signup_path");
}

// --- inflight callers must await the same promise ---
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

console.log("smoke-welcome-email: ok");
