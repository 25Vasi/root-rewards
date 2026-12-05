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
import { requestWelcomeEmail } from "@/lib/email/client";
import type { UserProfile } from "@/types";
import { clampString } from "@/lib/validation";

function welcomeEmailAlreadySent(profile: UserProfile): boolean {
  return (
    Boolean(profile.welcomeEmailId) ||
    profile.welcomeEmailMode === "live" ||
    profile.welcomeEmailMode === "demo"
  );
}

/** Persist Resend welcome status (mirrors order confirmationEmail* fields). */
export async function markWelcomeEmailStatus(
  uid: string,
  status: {
    welcomeEmailId?: string | null;
    welcomeEmailMode: "live" | "demo" | "skipped";
  }
): Promise<void> {
  const db = getFirebaseFirestore();
  if (!db) return;
  await setDoc(
    doc(db, "users", uid),
    {
      welcomeEmailId: status.welcomeEmailId ?? null,
      welcomeEmailMode: status.welcomeEmailMode,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
}

/**
 * Send Resend welcome when missing. Retries after prior skipped/errors.
 * Idempotent once live/demo is stored on the profile.
 */
export async function ensureWelcomeEmail(
  profile: UserProfile
): Promise<UserProfile> {
  if (!profile.email) return profile;
  if (welcomeEmailAlreadySent(profile)) return profile;

  const mail = await requestWelcomeEmail({
    email: profile.email,
    name: profile.displayName,
    userId: profile.uid,
  });

  const nextMode: "live" | "demo" | "skipped" = mail.ok
    ? mail.mode === "live"
      ? "live"
      : "demo"
    : "skipped";
  const nextId = mail.ok ? mail.id ?? null : null;

  try {
    await markWelcomeEmailStatus(profile.uid, {
      welcomeEmailId: nextId,
      welcomeEmailMode: nextMode,
    });
  } catch (err) {
    console.warn("[email] welcome status write failed", err);
  }

  if (!mail.ok) {
    console.warn("[email] welcome send failed", mail.error);
  }

  return {
    ...profile,
    welcomeEmailId: nextId,
    welcomeEmailMode: nextMode,
  };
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

/** Creates a Firestore profile on first sign-in (email or Google). */
export async function ensureUserProfile(user: User): Promise<UserProfile | null> {
  const db = getFirebaseFirestore();
  if (!db) return null;

  const existing = await getUserProfile(user.uid);
  if (existing) {
    // Retry welcome if Dec+ signups missed Resend (client abort / EMAIL_FROM).
    try {
      return await ensureWelcomeEmail(existing);
    } catch (err) {
      console.warn("[email] welcome ensure failed", err);
      return existing;
    }
  }

  const profile: UserProfile = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
    role: "customer",
    affiliateCode: generateAffiliateCode(user.uid),
    createdAt: new Date().toISOString(),
    welcomeEmailId: null,
    welcomeEmailMode: null,
  };

  await upsertUserProfile(profile);

  // Await Resend welcome on first create (keepalive survives auth redirect).
  try {
    return await ensureWelcomeEmail(profile);
  } catch (err) {
    console.warn("[email] welcome ensure failed", err);
    return profile;
  }
}

export async function listProducts() {
  const db = getFirebaseFirestore();
  if (!db) return [];

  const snapshot = await getDocs(collection(db, "products"));
  return snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
}
