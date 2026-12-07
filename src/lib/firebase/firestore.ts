"use client";

import {
  collection,
  doc,
  Firestore,
  getDoc,
  getDocs,
  getFirestore,
  setDoc,
} from "firebase/firestore";

import type { User } from "firebase/auth";

import { getFirebaseApp } from "./config";
import {
  requestWelcomeEmail,
  type WelcomeSignupMethodClient,
} from "@/lib/email/client";
import type { UserProfile } from "@/types";
import { clampString } from "@/lib/validation";

/** Client-side in-flight guard — register + AuthProvider + profile ensure overlap. */
const welcomeInflightByUid = new Set<string>();

function welcomeEmailAlreadySent(profile: UserProfile): boolean {
  // First-time only: durable success needs id + live/demo, or sentAt.
  if (profile.welcomeEmailSentAt) return true;
  if (!profile.welcomeEmailId) return false;
  return (
    profile.welcomeEmailMode === "live" || profile.welcomeEmailMode === "demo"
  );
}

function profileFromAuthUser(user: User): UserProfile {
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
    role: "customer",
    welcomeEmailId: null,
    welcomeEmailMode: null,
    welcomeEmailSentAt: null,
  };
}

/** Persist Resend welcome status (mirrors order confirmationEmail* fields). */
export async function markWelcomeEmailStatus(
  uid: string,
  status: {
    welcomeEmailId?: string | null;
    welcomeEmailMode: "live" | "demo" | "skipped";
    welcomeEmailSentAt?: string | null;
  }
): Promise<void> {
  const db = getFirebaseFirestore();
  if (!db) return;
  const sentAt =
    status.welcomeEmailMode === "live" || status.welcomeEmailMode === "demo"
      ? status.welcomeEmailSentAt ?? new Date().toISOString()
      : null;
  await setDoc(
    doc(db, "users", uid),
    {
      welcomeEmailId: status.welcomeEmailId ?? null,
      welcomeEmailMode: status.welcomeEmailMode,
      welcomeEmailSentAt: sentAt,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

/**
 * Send Resend welcome when missing. Retries after prior skipped/errors.
 * Idempotent once live/demo (+ welcomeEmailSentAt) is stored on the profile.
 * Awaits the server route (no fire-and-forget on Vercel).
 *
 * Soft API `skipped` (warm-instance dedupe) must NOT durable-mark the profile —
 * that previously blocked recreated accounts / retries when no email was sent.
 */
export async function ensureWelcomeEmail(
  profile: UserProfile,
  signupMethod: WelcomeSignupMethodClient = "auth_bootstrap"
): Promise<UserProfile> {
  if (!profile.email) {
    console.info(
      `[welcome-email] skipped ${JSON.stringify({
        reason: "no_email",
        userId: profile.uid,
      })}`
    );
    return profile;
  }
  if (welcomeEmailAlreadySent(profile)) {
    console.info(
      `[welcome-email] skipped ${JSON.stringify({
        reason: "already_sent",
        userId: profile.uid,
        mode: profile.welcomeEmailMode ?? null,
        id: profile.welcomeEmailId ?? null,
        sentAt: profile.welcomeEmailSentAt ?? null,
      })}`
    );
    return profile;
  }
  if (welcomeInflightByUid.has(profile.uid)) {
    console.info(
      `[welcome-email] skipped ${JSON.stringify({
        reason: "inflight",
        userId: profile.uid,
      })}`
    );
    return profile;
  }

  welcomeInflightByUid.add(profile.uid);
  try {
    const mail = await requestWelcomeEmail({
      email: profile.email,
      name: profile.displayName,
      userId: profile.uid,
      signupMethod,
    });

    // In-memory soft dedupe only — leave profile unchanged so a later login can
    // still send if this instance's Set was a false comfort (no id / no send).
    if (mail.ok && mail.skipped) {
      console.info(
        `[welcome-email] skipped ${JSON.stringify({
          reason: "warm_instance_soft_dedupe",
          userId: profile.uid,
        })}`
      );
      return profile;
    }

    if (mail.ok && mail.id && (mail.mode === "live" || mail.mode === "demo")) {
      const sentAt = new Date().toISOString();
      try {
        await markWelcomeEmailStatus(profile.uid, {
          welcomeEmailId: mail.id,
          welcomeEmailMode: mail.mode,
          welcomeEmailSentAt: sentAt,
        });
      } catch (err) {
        console.warn("[email] welcome status write failed", err);
      }
      return {
        ...profile,
        welcomeEmailId: mail.id,
        welcomeEmailMode: mail.mode,
        welcomeEmailSentAt: sentAt,
      };
    }

    // Failed or ok-without-id — mark skipped so we retry on next ensure.
    try {
      await markWelcomeEmailStatus(profile.uid, {
        welcomeEmailId: null,
        welcomeEmailMode: "skipped",
        welcomeEmailSentAt: null,
      });
    } catch (err) {
      console.warn("[email] welcome status write failed", err);
    }

    return {
      ...profile,
      welcomeEmailId: null,
      welcomeEmailMode: "skipped",
      welcomeEmailSentAt: null,
    };
  } finally {
    welcomeInflightByUid.delete(profile.uid);
  }
}

/**
 * Welcome for a Firebase Auth user — does not require a successful Firestore
 * profile write. Used from register/Google and AuthProvider timeout fallback.
 * Always awaited by callers (never fire-and-forget).
 */
export async function ensureWelcomeEmailForAuthUser(
  user: User,
  signupMethod: WelcomeSignupMethodClient = "auth_bootstrap"
): Promise<UserProfile | null> {
  if (!user.email) {
    console.info(
      `[welcome-email] skipped ${JSON.stringify({
        reason: "auth_user_no_email",
        userId: user.uid,
      })}`
    );
    return null;
  }

  let profile: UserProfile | null = null;
  try {
    profile = await getUserProfile(user.uid);
  } catch (err) {
    console.warn(
      "[email] welcome profile read failed; continuing with auth fields",
      err
    );
  }

  const resolved: UserProfile = {
    ...(profile ?? profileFromAuthUser(user)),
    // Auth email wins when Firestore profile is missing/empty.
    email: profile?.email || user.email,
    displayName: profile?.displayName ?? user.displayName,
    photoURL: profile?.photoURL ?? user.photoURL,
  };

  return ensureWelcomeEmail(resolved, signupMethod);
}

function generateAffiliateCode(uid: string): string {
  return uid.replace(/-/g, "").slice(0, 8).toUpperCase();
}

export function getFirebaseFirestore(): Firestore | null {
  const app = getFirebaseApp();
  if (!app) return null;
  return getFirestore(app);
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const db = getFirebaseFirestore();
  if (!db) return null;

  const snap = await getDoc(doc(db, "users", uid));
  if (!snap.exists()) return null;
  return { uid, ...snap.data() } as UserProfile;
}

/**
 * Writes a user profile without allowing client role escalation.
 * Create → role forced to "customer". Update → role omitted (immutable in rules).
 */
export async function upsertUserProfile(profile: UserProfile) {
  const db = getFirebaseFirestore();
  if (!db) throw new Error("Firestore is not configured");

  const now = new Date().toISOString();
  const existing = await getUserProfile(profile.uid);
  const email =
    profile.email != null ? clampString(profile.email, 320) : null;
  const displayName =
    profile.displayName != null
      ? clampString(profile.displayName, 120)
      : null;
  const photoURL =
    profile.photoURL != null ? clampString(profile.photoURL, 2048) : null;
  const affiliateCode = clampString(
    profile.affiliateCode ??
      existing?.affiliateCode ??
      generateAffiliateCode(profile.uid),
    32
  );

  const membershipTier = profile.membershipTier ?? existing?.membershipTier;
  const stripeCustomerId =
    profile.stripeCustomerId !== undefined
      ? profile.stripeCustomerId
      : existing?.stripeCustomerId ?? null;
  const stripeSubscriptionId =
    profile.stripeSubscriptionId !== undefined
      ? profile.stripeSubscriptionId
      : existing?.stripeSubscriptionId ?? null;

  if (!existing) {
    await setDoc(doc(db, "users", profile.uid), {
      email,
      displayName,
      photoURL,
      role: "customer",
      affiliateCode,
      membershipTier: membershipTier ?? "free",
      stripeCustomerId: stripeCustomerId ?? null,
      stripeSubscriptionId: stripeSubscriptionId ?? null,
      accountStatus: profile.accountStatus ?? "active",
      createdAt: profile.createdAt ?? now,
      updatedAt: now,
      welcomeEmailId: profile.welcomeEmailId ?? null,
      welcomeEmailMode: profile.welcomeEmailMode ?? null,
      welcomeEmailSentAt: profile.welcomeEmailSentAt ?? null,
    });
    return;
  }

  await setDoc(
    doc(db, "users", profile.uid),
    {
      email,
      displayName,
      photoURL,
      affiliateCode: existing.affiliateCode ?? affiliateCode,
      ...(membershipTier ? { membershipTier } : {}),
      stripeCustomerId: stripeCustomerId ?? null,
      stripeSubscriptionId: stripeSubscriptionId ?? null,
      updatedAt: now,
    },
    { merge: true }
  );
}

/** Persist Stripe membership linkage on the Firebase user profile. */
export async function syncMembershipToUserProfile(opts: {
  uid: string;
  membershipTier: "free" | "impact";
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
}) {
  const db = getFirebaseFirestore();
  if (!db) return;
  await setDoc(
    doc(db, "users", opts.uid),
    {
      membershipTier: opts.membershipTier,
      stripeCustomerId: opts.stripeCustomerId ?? null,
      stripeSubscriptionId: opts.stripeSubscriptionId ?? null,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

/**
 * Soft-delete: mark inactive, keep profile data for legal / compliance.
 * Does not delete the Firestore document (rules forbid client delete).
 */
export async function deactivateUserProfile(uid: string): Promise<UserProfile | null> {
  const db = getFirebaseFirestore();
  if (!db) return null;

  const existing = await getUserProfile(uid);
  const now = new Date().toISOString();

  await setDoc(
    doc(db, "users", uid),
    {
      accountStatus: "deactivated",
      deactivatedAt: now,
      updatedAt: now,
    },
    { merge: true }
  );

  return {
    ...(existing ?? {
      uid,
      email: null,
      displayName: null,
      photoURL: null,
      role: "customer" as const,
    }),
    uid,
    accountStatus: "deactivated",
    deactivatedAt: now,
  };
}

/**
 * Creates a Firestore profile on first sign-in (email or Google).
 *
 * Welcome email is NOT gated on a successful profile write — Firestore
 * permission/network failures previously prevented /api/email/welcome from
 * ever being called. Send is awaited (Vercel kills fire-and-forget).
 * New uids always start with null welcomeEmail* — recreations are not blocked
 * by a prior account's durable flags or email-keyed soft dedupe.
 */
export async function ensureUserProfile(user: User): Promise<UserProfile | null> {
  const db = getFirebaseFirestore();
  if (!db) {
    console.warn(
      "[auth] Firestore unavailable during profile ensure — still attempting welcome"
    );
    try {
      await ensureWelcomeEmailForAuthUser(user, "auth_bootstrap");
    } catch (err) {
      console.warn("[email] welcome ensure failed", err);
    }
    return null;
  }

  let profile: UserProfile = profileFromAuthUser(user);

  try {
    const existing = await getUserProfile(user.uid);
    if (existing) {
      profile = existing;
    } else {
      profile = {
        ...profileFromAuthUser(user),
        affiliateCode: generateAffiliateCode(user.uid),
        createdAt: new Date().toISOString(),
      };
      await upsertUserProfile(profile);
      console.info(
        `[signup] created ${JSON.stringify({
          userId: user.uid,
          emailDomain: user.email?.includes("@")
            ? user.email.split("@")[1]?.toLowerCase()
            : null,
          signupMethod: "auth_bootstrap",
          record: "firestore_users",
        })}`
      );
    }
  } catch (err) {
    // Profile write/read failed — still attempt welcome with Auth fields.
    console.warn(
      "[auth] ensureUserProfile Firestore failed; welcome will still run",
      err
    );
    profile = profileFromAuthUser(user);
  }

  // Await server send — first-time only (durable dedupe skips returning users).
  try {
    profile = await ensureWelcomeEmail(profile, "auth_bootstrap");
  } catch (err) {
    console.warn("[email] welcome ensure failed", err);
  }

  return profile;
}

export async function listProducts() {
  const db = getFirebaseFirestore();
  if (!db) return [];

  const snapshot = await getDocs(collection(db, "products"));
  return snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
}
