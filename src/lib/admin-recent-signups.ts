import "server-only";

import {
  signupsFromUserRecords,
  type AdminSignupRow,
} from "@/lib/admin-recent-activity";
import { getAdminFirestore } from "@/lib/firebase/admin";

function isoTimestamp(value: unknown): string | null {
  if (typeof value === "string") {
    const time = Date.parse(value);
    return Number.isFinite(time) ? new Date(time).toISOString() : null;
  }
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate: unknown }).toDate === "function"
  ) {
    const date = (value as { toDate: () => Date }).toDate();
    const time = date?.getTime?.();
    return typeof time === "number" && Number.isFinite(time)
      ? new Date(time).toISOString()
      : null;
  }
  return null;
}

/** Newest Firestore user profiles. Empty when Admin SDK is not configured. */
export async function listRecentSignups(limit = 12): Promise<AdminSignupRow[]> {
  const db = getAdminFirestore();
  if (!db) return [];
  const cap = Math.min(Math.max(Math.floor(limit), 1), 20);
  try {
    const snap = await db
      .collection("users")
      .orderBy("createdAt", "desc")
      .limit(cap)
      .get();
    return signupsFromUserRecords(
      snap.docs.map((doc) => {
        const data = doc.data() as {
          createdAt?: unknown;
          displayName?: unknown;
          email?: unknown;
        };
        return {
          id: doc.id,
          createdAt: isoTimestamp(data.createdAt),
          displayName: data.displayName,
          email: data.email,
        };
      }),
      cap
    );
  } catch (err) {
    console.error(
      "[admin] recent sign-ups failed",
      err instanceof Error ? err.message : err
    );
    return [];
  }
}
