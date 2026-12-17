import "server-only";

import {
  directoryUsersFromRecords,
  type AdminDirectoryUserRecord,
} from "@/lib/admin-directory-users";
import type { AdminDirectoryUser } from "@/lib/admin-user-filters";
import { getAdminFirestore } from "@/lib/firebase/admin";

const DIRECTORY_SCAN_LIMIT = 500;

/**
 * Full admin Users directory from Firestore `users`.
 * Same Admin SDK path as recent sign-ups / overview email search.
 * Empty when the Admin SDK is not configured.
 */
export async function listAdminDirectoryUsers(
  limit = DIRECTORY_SCAN_LIMIT
): Promise<AdminDirectoryUser[]> {
  const db = getAdminFirestore();
  if (!db) return [];
  const cap = Math.min(
    Math.max(Math.floor(limit), 1),
    DIRECTORY_SCAN_LIMIT
  );
  try {
    const snap = await db.collection("users").limit(cap).get();
    return directoryUsersFromRecords(
      snap.docs.map((doc) => {
        const data = doc.data() as Omit<AdminDirectoryUserRecord, "id">;
        return { id: doc.id, ...data };
      })
    );
  } catch (err) {
    console.error(
      "[admin] directory users list failed",
      err instanceof Error ? err.message : err
    );
    return [];
  }
}
