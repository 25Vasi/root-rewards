"use client";

import {
  Auth,
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  User,
} from "firebase/auth";

import { getFirebaseApp } from "./config";

export function getFirebaseAuth(): Auth | null {
  const app = getFirebaseApp();
  if (!app) return null;
  return getAuth(app);
}

export async function signInWithEmail(email: string, password: string) {
  const auth = getFirebaseAuth();
  if (!auth) throw new Error("Firebase Auth is not configured");
  return signInWithEmailAndPassword(auth, email, password);
}

export async function registerWithEmail(email: string, password: string) {
  const auth = getFirebaseAuth();
  if (!auth) throw new Error("Firebase Auth is not configured");
  return createUserWithEmailAndPassword(auth, email, password);
}

export async function signInWithGoogle() {
  const auth = getFirebaseAuth();
  if (!auth) throw new Error("Firebase Auth is not configured");

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return signInWithPopup(auth, provider);
}

export async function signOutUser() {
  const auth = getFirebaseAuth();
  if (!auth) return;
  await signOut(auth);
}

/**
 * Reauthenticate with the current password, then set a new one.
 * Requires an email/password account (not Google-only).
 */
export async function changeUserPassword(
  currentPassword: string,
  newPassword: string
) {
  const auth = getFirebaseAuth();
  const user = auth?.currentUser;
  if (!auth || !user) {
    throw new Error("You must be signed in to change your password.");
  }
  if (!user.email) {
    throw new Error("This account has no email address to verify.");
  }

  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

/** Sends a Firebase Auth password-reset email for the given address. */
export async function sendPasswordReset(email: string) {
  const auth = getFirebaseAuth();
  if (!auth) throw new Error("Firebase Auth is not configured");
  await sendPasswordResetEmail(auth, email);
}

/** Updates Firebase Auth display name / photo URL when Auth is configured. */
export async function updateAuthProfile(input: {
  displayName?: string | null;
  photoURL?: string | null;
}) {
  const auth = getFirebaseAuth();
  if (!auth?.currentUser) return;
  await updateProfile(auth.currentUser, {
    displayName: input.displayName ?? undefined,
    photoURL: input.photoURL ?? undefined,
  });
}

export function subscribeToAuthState(callback: (user: User | null) => void) {
  const auth = getFirebaseAuth();
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}
