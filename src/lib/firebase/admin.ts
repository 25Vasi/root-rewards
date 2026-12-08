import "server-only";

import { App, cert, getApps, initializeApp } from "firebase-admin/app";
import { Firestore, getFirestore } from "firebase-admin/firestore";

import { firebaseConfig } from "@/lib/firebase/config";

type ServiceAccountJson = {
  project_id?: string;
  client_email?: string;
  private_key?: string;
};

let cachedApp: App | null | undefined;
let cachedDb: Firestore | null | undefined;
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

export function getFirebaseAdminInitError(): string | null {
  if (cachedApp === undefined) getAdminApp();
  return initError;
}

export function isFirebaseAdminConfigured(): boolean {
  return Boolean(process.env.FIREBASE_SERVICE_ACCOUNT?.trim());
}
