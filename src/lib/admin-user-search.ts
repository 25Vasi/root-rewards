import "server-only";

import {
  filterUsersByEmail,
  type AdminUserEmailRecord,
} from "@/lib/admin-overview-search";
import { getAdminFirestore } from "@/lib/firebase/admin";

const SCAN_LIMIT = 300;

/**
 * Accounts whose email contains the query.
 * Bounded read: Firestore rules keep user profiles private to each owner,
 * so only the Admin SDK can search them. Empty when it is not configured.
 */
export async function searchAdminUsersByEmail(
  query: string,
  limit = 8
): Promise<AdminUserEmailRecord[]> {
  const q = query.trim().toLowerCase();
  if (q.length < 2 || q.length > 320) return [];
  const db = getAdminFirestore();
  if (!db) return [];
  try {
    const snap = await db.collection("users").limit(SCAN_LIMIT).get();
    const records: AdminUserEmailRecord[] = snap.docs.map((doc) => {
      const data = doc.data() as {
        email?: unknown;
        displayName?: unknown;
      };
      return {
        id: doc.id,
        email: typeof data.email === "string" ? data.email : null,
        displayName:
          typeof data.displayName === "string" ? data.displayName : null,
      };
    });
    return filterUsersByEmail(records, q, limit);
  } catch (err) {
    console.error(
      "[admin] user email search failed",
      err instanceof Error ? err.message : err
    );
    return [];
  }
}
