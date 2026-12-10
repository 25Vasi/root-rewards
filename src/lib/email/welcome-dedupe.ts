import "server-only";

import { firebaseConfig } from "@/lib/firebase/config";
import { getAdminFirestore } from "@/lib/firebase/admin";

const USERS_COLLECTION = "users";
const USERS_DATABASE = "(default)";

export type WelcomeDedupeStatus = {
  alreadySent: boolean;
  welcomeEmailId: string | null;
  welcomeEmailMode: string | null;
  welcomeEmailSentAt: string | null;
  backend: "admin-sdk" | "rest+idToken" | "none";
};

export type WelcomeMarkResult = {
  ok: boolean;
  alreadySent: boolean;
  backend: WelcomeDedupeStatus["backend"];
  error?: string;
};

function alreadySentFromFields(fields: {
  welcomeEmailSentAt?: string | null;
  welcomeEmailId?: string | null;
  welcomeEmailMode?: string | null;
}): boolean {
  if (fields.welcomeEmailSentAt) return true;
  if (!fields.welcomeEmailId) return false;
  return (
    fields.welcomeEmailMode === "live" || fields.welcomeEmailMode === "demo"
  );
}

function usersRestDocUrl(uid: string, idToken: string | null): string | null {
  const projectId = firebaseConfig.projectId?.trim();
  if (!projectId || !idToken?.trim()) return null;
  return (
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
    `/databases/${USERS_DATABASE}/documents/${USERS_COLLECTION}/${encodeURIComponent(uid)}`
  );
}

function restStringField(
  fields: Record<string, { stringValue?: string } | undefined> | undefined,
  key: string
): string | null {
  const value = fields?.[key]?.stringValue?.trim();
  return value || null;
}

/**
 * Read durable welcome status for a uid.
 * Prefers Admin SDK; falls back to Firestore REST + caller ID token.
 */
export async function getWelcomeEmailDedupeStatus(
  uid: string,
  idToken?: string | null
): Promise<WelcomeDedupeStatus> {
  const cleanUid = uid.trim();
  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      const snap = await adminDb.collection(USERS_COLLECTION).doc(cleanUid).get();
      const data = snap.exists ? snap.data() ?? {} : {};
      const welcomeEmailId =
        typeof data.welcomeEmailId === "string" ? data.welcomeEmailId : null;
      const welcomeEmailMode =
        typeof data.welcomeEmailMode === "string" ? data.welcomeEmailMode : null;
      const welcomeEmailSentAt =
        typeof data.welcomeEmailSentAt === "string"
          ? data.welcomeEmailSentAt
          : null;
      return {
        alreadySent: alreadySentFromFields({
          welcomeEmailId,
          welcomeEmailMode,
          welcomeEmailSentAt,
        }),
        welcomeEmailId,
        welcomeEmailMode,
        welcomeEmailSentAt,
        backend: "admin-sdk",
      };
    } catch (err) {
      console.warn(
        "[email] welcome dedupe admin read failed; trying REST",
        err instanceof Error ? err.message : err
      );
    }
  }

  const url = usersRestDocUrl(cleanUid, idToken ?? null);
  if (!url) {
    return {
      alreadySent: false,
      welcomeEmailId: null,
      welcomeEmailMode: null,
      welcomeEmailSentAt: null,
      backend: "none",
    };
  }

  try {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${idToken!.trim()}`,
      },
      cache: "no-store",
    });
    if (res.status === 404) {
      return {
        alreadySent: false,
        welcomeEmailId: null,
        welcomeEmailMode: null,
        welcomeEmailSentAt: null,
        backend: "rest+idToken",
      };
    }
    if (!res.ok) {
      console.warn("[email] welcome dedupe REST read failed", {
        status: res.status,
        detail: (await res.text()).slice(0, 400),
      });
      return {
        alreadySent: false,
        welcomeEmailId: null,
        welcomeEmailMode: null,
        welcomeEmailSentAt: null,
        backend: "rest+idToken",
      };
    }
    const body = (await res.json()) as {
      fields?: Record<string, { stringValue?: string }>;
    };
    const welcomeEmailId = restStringField(body.fields, "welcomeEmailId");
    const welcomeEmailMode = restStringField(body.fields, "welcomeEmailMode");
    const welcomeEmailSentAt = restStringField(body.fields, "welcomeEmailSentAt");
    return {
      alreadySent: alreadySentFromFields({
        welcomeEmailId,
        welcomeEmailMode,
        welcomeEmailSentAt,
      }),
      welcomeEmailId,
      welcomeEmailMode,
      welcomeEmailSentAt,
      backend: "rest+idToken",
    };
  } catch (err) {
    console.warn(
      "[email] welcome dedupe REST read error",
      err instanceof Error ? err.message : err
    );
    return {
      alreadySent: false,
      welcomeEmailId: null,
      welcomeEmailMode: null,
      welcomeEmailSentAt: null,
      backend: "rest+idToken",
    };
  }
}

/**
 * Atomically claim + persist a successful welcome send for uid.
 * Transaction (Admin SDK): only writes when welcomeEmailSentAt is still empty
 * and there is no live/demo welcomeEmailId. REST fallback uses merge PATCH.
 */
export async function markWelcomeEmailSentDurable(opts: {
  uid: string;
  welcomeEmailId: string;
  welcomeEmailMode: "live" | "demo";
  welcomeEmailSentAt?: string;
  idToken?: string | null;
}): Promise<WelcomeMarkResult> {
  const cleanUid = opts.uid.trim();
  const sentAt = opts.welcomeEmailSentAt ?? new Date().toISOString();
  const adminDb = getAdminFirestore();

  if (adminDb) {
    try {
      const result = await adminDb.runTransaction(async (tx) => {
        const ref = adminDb.collection(USERS_COLLECTION).doc(cleanUid);
        const snap = await tx.get(ref);
        const data = snap.exists ? snap.data() ?? {} : {};
        const existing = {
          welcomeEmailId:
            typeof data.welcomeEmailId === "string" ? data.welcomeEmailId : null,
          welcomeEmailMode:
            typeof data.welcomeEmailMode === "string"
              ? data.welcomeEmailMode
              : null,
          welcomeEmailSentAt:
            typeof data.welcomeEmailSentAt === "string"
              ? data.welcomeEmailSentAt
              : null,
        };
        if (alreadySentFromFields(existing)) {
          return { alreadySent: true as const };
        }
        const payload = {
          welcomeEmailId: opts.welcomeEmailId,
          welcomeEmailMode: opts.welcomeEmailMode,
          welcomeEmailSentAt: sentAt,
          updatedAt: sentAt,
        };
        if (snap.exists) {
          tx.set(ref, payload, { merge: true });
        } else {
          // Profile may not exist yet if signup raced ahead of ensureUserProfile.
          tx.set(
            ref,
            {
              ...payload,
              role: "customer",
              accountStatus: "active",
              createdAt: sentAt,
            },
            { merge: true }
          );
        }
        return { alreadySent: false as const };
      });
      return {
        ok: true,
        alreadySent: result.alreadySent,
        backend: "admin-sdk",
      };
    } catch (err) {
      console.warn(
        "[email] welcome durable mark admin failed; trying REST",
        err instanceof Error ? err.message : err
      );
    }
  }

  const baseUrl = usersRestDocUrl(cleanUid, opts.idToken ?? null);
  if (!baseUrl) {
    return {
      ok: false,
      alreadySent: false,
      backend: "none",
      error: "No Admin SDK or ID token for durable welcome mark.",
    };
  }

  try {
    // Pre-check to avoid clobbering an already-sent profile over REST.
    const current = await getWelcomeEmailDedupeStatus(cleanUid, opts.idToken);
    if (current.alreadySent) {
      return {
        ok: true,
        alreadySent: true,
        backend: "rest+idToken",
      };
    }

    // Probe existence so create includes rules-required fields (role, updatedAt).
    const probe = await fetch(baseUrl, {
      headers: { Authorization: `Bearer ${opts.idToken!.trim()}` },
      cache: "no-store",
    });
    const exists = probe.ok;
    if (!probe.ok && probe.status !== 404) {
      const detail = (await probe.text()).slice(0, 400);
      console.warn("[email] welcome durable REST probe failed", {
        status: probe.status,
        detail,
      });
    }

    const fieldPaths = exists
      ? [
          "welcomeEmailId",
          "welcomeEmailMode",
          "welcomeEmailSentAt",
          "updatedAt",
        ]
      : [
          "role",
          "accountStatus",
          "createdAt",
          "updatedAt",
          "welcomeEmailId",
          "welcomeEmailMode",
          "welcomeEmailSentAt",
        ];
    const mask = fieldPaths
      .map((field) => `updateMask.fieldPaths=${encodeURIComponent(field)}`)
      .join("&");
    const url = `${baseUrl}?${mask}`;

    const fields: Record<string, { stringValue: string }> = {
      welcomeEmailId: { stringValue: opts.welcomeEmailId },
      welcomeEmailMode: { stringValue: opts.welcomeEmailMode },
      welcomeEmailSentAt: { stringValue: sentAt },
      updatedAt: { stringValue: sentAt },
    };
    if (!exists) {
      fields.role = { stringValue: "customer" };
      fields.accountStatus = { stringValue: "active" };
      fields.createdAt = { stringValue: sentAt };
    }

    const res = await fetch(url, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.idToken!.trim()}`,
      },
      body: JSON.stringify({ fields }),
    });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 500);
      return {
        ok: false,
        alreadySent: false,
        backend: "rest+idToken",
        error: detail || `REST mark failed (${res.status})`,
      };
    }
    return { ok: true, alreadySent: false, backend: "rest+idToken" };
  } catch (err) {
    return {
      ok: false,
      alreadySent: false,
      backend: "rest+idToken",
      error: err instanceof Error ? err.message : "REST mark failed",
    };
  }
}

/** Exported for smoke tests / route helpers — pure already-sent check. */
export function welcomeEmailAlreadySentFields(fields: {
  welcomeEmailSentAt?: string | null;
  welcomeEmailId?: string | null;
  welcomeEmailMode?: string | null;
}): boolean {
  return alreadySentFromFields(fields);
}
