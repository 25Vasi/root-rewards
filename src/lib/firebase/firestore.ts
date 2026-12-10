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
 * Concurrent callers (rare double-submit) must await the SAME promise.
 */
const welcomeInflightByUid = new Map<string, Promise<UserProfile>>();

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

/**
 * Persist Resend welcome status from the client (legacy/backup).
 * Primary durable write is server-side in POST /api/email/welcome.
 */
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
 * Signup-only welcome trigger. Server owns durable dedupe + admin refusal.
 * Call only from register / first-time Google (isNewUser).
 */
export async function ensureWelcomeEmailForAuthUser(
  user: User,
  signupMethod: Exclude<WelcomeSignupMethodClient, "debug">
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

  if (signupMethod !== "email_password" && signupMethod !== "google") {
    console.info(
      `[welcome-email] skipped ${JSON.stringify({
        reason: "not_signup_path",
        userId: user.uid,
        signupMethod,
      })}`
    );
    return null;
  }

  const inflight = welcomeInflightByUid.get(user.uid);
  if (inflight) {
    console.info(
      `[welcome-email] awaiting-inflight ${JSON.stringify({
        userId: user.uid,
        signupMethod,
      })}`
    );
    return inflight;
  }

  console.info(
    `[welcome-email] auth-user-trigger ${JSON.stringify({
      userId: user.uid,
      to: user.email,
      signupMethod,
    })}`
  );

  const sendPromise = (async (): Promise<UserProfile> => {
    const profile = profileFromAuthUser(user);
    let idToken = "";
    try {
      idToken = await user.getIdToken();
    } catch (err) {
      console.warn("[email] welcome idToken failed", err);
      return profile;
    }
    if (!idToken) {
      console.info(
        `[welcome-email] skipped ${JSON.stringify({
          reason: "missing_id_token",
          userId: user.uid,
        })}`
      );
      return profile;
    }

    const mail = await requestWelcomeEmail({
      email: user.email!,
      name: user.displayName,
      userId: user.uid,
      signupMethod,
      idToken,
    });

    if (mail.ok && mail.skipped) {
      console.info(
        `[welcome-email] skipped ${JSON.stringify({
          reason: mail.reason ?? "server_skipped",
          userId: user.uid,
          to: user.email,
        })}`
      );
      return profile;
    }

    if (mail.ok && mail.id && (mail.mode === "live" || mail.mode === "demo")) {
      const sentAt = new Date().toISOString();
      // Server already marked durable; optional client merge for local profile.
      return {
        ...profile,
        welcomeEmailId: mail.id,
        welcomeEmailMode: mail.mode,
        welcomeEmailSentAt: sentAt,
      };
    }

    return {
      ...profile,
      welcomeEmailId: null,
      welcomeEmailMode: "skipped",
      welcomeEmailSentAt: null,
    };
  })().finally(() => {
    welcomeInflightByUid.delete(user.uid);
  });

  welcomeInflightByUid.set(user.uid, sendPromise);
  return sendPromise;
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
 * Does NOT send welcome email — that runs only from register / first Google signup.
 */
export async function ensureUserProfile(user: User): Promise<UserProfile | null> {
  const db = getFirebaseFirestore();
  if (!db) {
    console.warn("[auth] Firestore unavailable during profile ensure");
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
    console.warn("[auth] ensureUserProfile Firestore failed", err);
    profile = profileFromAuthUser(user);
  }

  return profile;
}

export async function listProducts() {
  const db = getFirebaseFirestore();
  if (!db) return [];

  const snapshot = await getDocs(collection(db, "products"));
  return snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
}
