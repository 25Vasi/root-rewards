import "server-only";

import { App, cert, getApps, initializeApp } from "firebase-admin/app";
import { Auth, getAuth } from "firebase-admin/auth";
import { Firestore, getFirestore } from "firebase-admin/firestore";

import { firebaseConfig } from "@/lib/firebase/config";

type ServiceAccountJson = {
  project_id?: string;
  client_email?: string;
  private_key?: string;
};

export type VerifiedFirebaseUser = {
  uid: string;
  email: string | null;
};

let cachedApp: App | null | undefined;
let cachedDb: Firestore | null | undefined;
let cachedAuth: Auth | null | undefined;
let initError: string | null = null;

function parseServiceAccount(): ServiceAccountJson | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ServiceAccountJson;
    if (!parsed.client_email || !parsed.private_key) {
      initError = "FIREBASE_SERVICE_ACCOUNT missing client_email or private_key";
      return null;
    }
    // Env vars often store newlines as escaped \\n
    if (parsed.private_key.includes("\\n")) {
      parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
    }
    return parsed;
  } catch {
    initError = "FIREBASE_SERVICE_ACCOUNT is not valid JSON";
    return null;
  }
}

function getAdminApp(): App | null {
  if (cachedApp !== undefined) return cachedApp;
  const existing = getApps()[0];
  if (existing) {
    cachedApp = existing;
    return cachedApp;
  }
  const account = parseServiceAccount();
  if (!account) {
    cachedApp = null;
    return null;
  }
  try {
    cachedApp = initializeApp({
      credential: cert({
        projectId:
          account.project_id || firebaseConfig.projectId || undefined,
        clientEmail: account.client_email,
        privateKey: account.private_key,
      }),
      projectId: account.project_id || firebaseConfig.projectId || undefined,
    });
    initError = null;
    return cachedApp;
  } catch (err) {
    initError =
      err instanceof Error ? err.message : "firebase-admin init failed";
    console.error("[firebase-admin] init failed", initError);
    cachedApp = null;
    return null;
  }
}

/** Admin Firestore when FIREBASE_SERVICE_ACCOUNT is set (bypasses security rules). */
export function getAdminFirestore(): Firestore | null {
  if (cachedDb !== undefined) return cachedDb;
  const app = getAdminApp();
  if (!app) {
    cachedDb = null;
    return null;
  }
  cachedDb = getFirestore(app);
  return cachedDb;
}

export function getAdminAuth(): Auth | null {
  if (cachedAuth !== undefined) return cachedAuth;
  const app = getAdminApp();
  if (!app) {
    cachedAuth = null;
    return null;
  }
  cachedAuth = getAuth(app);
  return cachedAuth;
}

export function getFirebaseAdminInitError(): string | null {
  if (cachedApp === undefined) getAdminApp();
  return initError;
}

export function isFirebaseAdminConfigured(): boolean {
  return Boolean(process.env.FIREBASE_SERVICE_ACCOUNT?.trim());
}

/**
 * Verify a Firebase ID token. Prefers Admin Auth; falls back to Identity Toolkit
 * REST when only the web API key is configured.
 */
export async function verifyFirebaseIdToken(
  idToken: string
): Promise<VerifiedFirebaseUser | null> {
  const token = idToken.trim();
  if (!token) return null;

  const adminAuth = getAdminAuth();
  if (adminAuth) {
    try {
      const decoded = await adminAuth.verifyIdToken(token);
      return {
        uid: decoded.uid,
        email: decoded.email?.trim().toLowerCase() || null,
      };
    } catch (err) {
      console.warn(
        "[firebase-admin] verifyIdToken failed",
        err instanceof Error ? err.message : err
      );
      return null;
    }
  }

  const apiKey = firebaseConfig.apiKey?.trim();
  if (!apiKey) return null;
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: token }),
        cache: "no-store",
      }
    );
    if (!res.ok) return null;
    const body = (await res.json()) as {
      users?: { localId?: string; email?: string }[];
    };
    const user = body.users?.[0];
    const uid = user?.localId?.trim();
    if (!uid) return null;
    return {
      uid,
      email: user?.email?.trim().toLowerCase() || null,
    };
  } catch (err) {
    console.warn(
      "[firebase-admin] identity toolkit lookup failed",
      err instanceof Error ? err.message : err
    );
    return null;
  }
}
