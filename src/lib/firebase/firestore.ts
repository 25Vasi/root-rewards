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

/**
 * Shared in-flight welcome sends by uid.
 * Concurrent callers (register + onAuthStateChanged + ensureUserProfile) must
 * await the SAME promise — a Set-based early return previously made register()
 * resolve before fetch started/finished, then AuthForm navigated away.
 */
const welcomeInflightByUid = new Map<string, Promise<UserProfile>>();

/** How long we wait on Firestore before sending welcome from Auth fields alone. */
const WELCOME_PROFILE_PEEK_MS = 1500;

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

/** Bounded profile read — never hang signup/welcome on Firestore. */
async function peekUserProfileForWelcome(
  uid: string
): Promise<UserProfile | null> {
  try {
    return await Promise.race([
      getUserProfile(uid),
      new Promise<null>((resolve) => {
        window.setTimeout(() => resolve(null), WELCOME_PROFILE_PEEK_MS);
      }),
    ]);
  } catch (err) {
    console.warn(
      "[email] welcome profile peek failed; continuing with auth fields",
      err
    );
    return null;
  }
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

  const inflight = welcomeInflightByUid.get(profile.uid);
  if (inflight) {
    console.info(
      `[welcome-email] awaiting-inflight ${JSON.stringify({
        userId: profile.uid,
        signupMethod,
      })}`
    );
    return inflight;
  }

  const sendPromise = (async (): Promise<UserProfile> => {
    const mail = await requestWelcomeEmail({
      email: profile.email!,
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
          to: profile.email,
        })}`
      );
      return profile;
    }

    if (mail.ok && mail.id && (mail.mode === "live" || mail.mode === "demo")) {
      const sentAt = new Date().toISOString();
      // Don't let a hung Firestore status write stall signup after Resend ok.
      void markWelcomeEmailStatus(profile.uid, {
        welcomeEmailId: mail.id,
        welcomeEmailMode: mail.mode,
        welcomeEmailSentAt: sentAt,
      }).catch((err) => {
        console.warn("[email] welcome status write failed", err);
      });
      return {
        ...profile,
        welcomeEmailId: mail.id,
        welcomeEmailMode: mail.mode,
        welcomeEmailSentAt: sentAt,
      };
    }

    // Failed or ok-without-id — mark skipped so we retry on next ensure.
    void markWelcomeEmailStatus(profile.uid, {
      welcomeEmailId: null,
      welcomeEmailMode: "skipped",
      welcomeEmailSentAt: null,
    }).catch((err) => {
      console.warn("[email] welcome status write failed", err);
    });

    return {
      ...profile,
      welcomeEmailId: null,
      welcomeEmailMode: "skipped",
      welcomeEmailSentAt: null,
    };
  })().finally(() => {
    welcomeInflightByUid.delete(profile.uid);
  });

  welcomeInflightByUid.set(profile.uid, sendPromise);
  return sendPromise;
}

/**
 * Welcome for a Firebase Auth user.
 * Does NOT require Firestore. A bounded peek only checks durable already-sent;
 * if Firestore is slow/down we still POST /api/email/welcome with Auth email.
 * Always awaited by register / Google (never fire-and-forget).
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

  console.info(
    `[welcome-email] auth-user-trigger ${JSON.stringify({
      userId: user.uid,
      to: user.email,
      signupMethod,
    })}`
  );

  // Bounded peek for durable dedupe only — never block the Resend POST on
  // hung getDoc (that previously meant zero Vercel /api/email/welcome logs).
  const profile = await peekUserProfileForWelcome(user.uid);

  const resolved: UserProfile = {
    ...(profile ?? profileFromAuthUser(user)),
    // Auth signup email always wins as Resend `to`.
    email: user.email,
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
 * Welcome starts IMMEDIATELY from Auth fields (in parallel with Firestore).
 * Previously welcome ran only after getDoc/setDoc — a hung Firestore left
 * register() / bootstrap never reaching fetch("/api/email/welcome").
 * Shared inflight promise collapses overlap with AuthProvider.register.
 */
export async function ensureUserProfile(user: User): Promise<UserProfile | null> {
  // Kick welcome first — does not wait on Firestore profile writes.
  const welcomePromise = user.email
    ? ensureWelcomeEmailForAuthUser(user, "auth_bootstrap")
    : Promise.resolve(null);

  const db = getFirebaseFirestore();
  if (!db) {
    console.warn(
      "[auth] Firestore unavailable during profile ensure — still attempting welcome"
    );
    try {
      await welcomePromise;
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
    console.warn(
      "[auth] ensureUserProfile Firestore failed; welcome still runs in parallel",
      err
    );
    profile = profileFromAuthUser(user);
  }

  try {
    const welcomed = await welcomePromise;
    if (welcomed) {
      profile = {
        ...profile,
        welcomeEmailId: welcomed.welcomeEmailId ?? profile.welcomeEmailId,
        welcomeEmailMode: welcomed.welcomeEmailMode ?? profile.welcomeEmailMode,
        welcomeEmailSentAt:
          welcomed.welcomeEmailSentAt ?? profile.welcomeEmailSentAt,
      };
    }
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
