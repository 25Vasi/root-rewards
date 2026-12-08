import "server-only";

import { FieldValue } from "firebase-admin/firestore";

import {
  getAdminFirestore,
  getFirebaseAdminInitError,
  isFirebaseAdminConfigured,
} from "@/lib/firebase/admin";
import { firebaseConfig } from "@/lib/firebase/config";

export type StoredShopListing = {
  id: string;
  name: string;
  price: number;
  category: string;
  listingType: "product" | "service" | "rental";
  status: "pending" | "approved" | "rejected";
  stock: number;
};

export type StoredShopApplicationStatus = "pending" | "approved" | "cancelled";

export type StoredShopApplication = {
  id: string;
  shopName: string;
  sellerType: "business" | "individual";
  companyName: string;
  servicesOffered: string;
  email: string;
  /** Shop slug when document id is the Firebase uid (or legacy slug id). */
  slug?: string;
  status: StoredShopApplicationStatus;
  autoApproved: false;
  appliedAt: string;
  reviewedAt?: string;
  cancelledAt?: string;
  approvalEmailSentAt?: string;
  receivedEmailSentAt?: string;
  listings: StoredShopListing[];
};

/**
 * Normalize document ids for stable matching.
 * Firebase Auth UIDs are [A-Za-z0-9_-] up to 128 chars — preserve `_`,
 * lowercase for case-insensitive admin/client lookups.
 */
function cleanApplicationId(id: string): string {
  return id
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 128);
}

function shopNameKey(name?: string): string {
  return (name ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const DEMO_SHOP_IDS = new Set([
  "demo-green-grove",
  "demo-tide-line",
  "demo-leaf-counsel",
  "demo-stitch-salvage",
  "demo-bloom-path",
  "demo-patch-garden",
  "demo-lea-valley-cycle-hire",
]);

type RestField = {
  stringValue?: string;
  booleanValue?: boolean;
  doubleValue?: number;
  integerValue?: string;
  nullValue?: null;
  arrayValue?: { values?: RestField[] };
  mapValue?: { fields?: Record<string, RestField> };
};

function firestoreBase(): string | null {
  const projectId = firebaseConfig.projectId?.trim();
  const apiKey = firebaseConfig.apiKey?.trim();
  if (!projectId || !apiKey) return null;
  return (
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
    `/databases/(default)/documents/shopApplications?key=${encodeURIComponent(apiKey)}`
  );
}

export type ShopApplicationSaveError = {
  code:
    | "not_configured"
    | "invalid_input"
    | "write_failed"
    | "read_failed"
    | "permission_denied";
  message: string;
  detail?: string;
};

function firestoreConfigError(): ShopApplicationSaveError | null {
  if (isFirebaseAdminConfigured()) {
    const adminErr = getFirebaseAdminInitError();
    if (adminErr) {
      return {
        code: "not_configured",
        message: "Firebase Admin failed to initialize.",
        detail: adminErr,
      };
    }
    return null;
  }
  if (!firestoreBase()) {
    return {
      code: "not_configured",
      message:
        "Firestore is not configured. Set FIREBASE_SERVICE_ACCOUNT (preferred) or NEXT_PUBLIC_FIREBASE_API_KEY + NEXT_PUBLIC_FIREBASE_PROJECT_ID.",
    };
  }
  return null;
}

function fromAdminData(
  id: string,
  data: Record<string, unknown> | undefined
): StoredShopApplication | null {
  if (!id || DEMO_SHOP_IDS.has(id) || !data) return null;
  const shopName =
    typeof data.shopName === "string" ? data.shopName.trim() : "";
  if (!shopName) return null;
  const rawStatus =
    typeof data.status === "string" ? data.status.trim().toLowerCase() : "";
  const status: StoredShopApplicationStatus =
    rawStatus === "approved"
      ? "approved"
      : rawStatus === "cancelled" || rawStatus === "canceled"
        ? "cancelled"
        : "pending";
  if (
    rawStatus &&
    rawStatus !== "pending" &&
    rawStatus !== "approved" &&
    rawStatus !== "cancelled" &&
    rawStatus !== "canceled"
  ) {
    return null;
  }
  const sellerType = data.sellerType === "individual" ? "individual" : "business";
  const listingsRaw = Array.isArray(data.listings) ? data.listings : [];
  const listings: StoredShopListing[] = [];
  for (const item of listingsRaw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const listingId = typeof row.id === "string" ? row.id.trim() : "";
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (!listingId || !name || listings.some((l) => l.id === listingId)) continue;
    const listingType = row.listingType;
    const listingStatus = row.status;
    listings.push({
      id: listingId,
      name,
      price: typeof row.price === "number" ? row.price : Number(row.price) || 0,
      category:
        typeof row.category === "string" && row.category.trim()
          ? row.category.trim()
          : "Apparel",
      listingType:
        listingType === "service" || listingType === "rental"
          ? listingType
          : "product",
      status:
        listingStatus === "approved" || listingStatus === "rejected"
          ? listingStatus
          : "pending",
      stock: Math.max(0, Math.round(Number(row.stock) || 0)),
    });
  }
  return {
    id,
    shopName,
    sellerType,
    companyName: typeof data.companyName === "string" ? data.companyName : "",
    servicesOffered:
      typeof data.servicesOffered === "string" ? data.servicesOffered : "",
    email: typeof data.email === "string" ? data.email : "",
    slug: typeof data.slug === "string" && data.slug ? data.slug : undefined,
    status,
    autoApproved: false,
    appliedAt:
      typeof data.appliedAt === "string" && data.appliedAt
        ? data.appliedAt
        : new Date().toISOString(),
    reviewedAt:
      typeof data.reviewedAt === "string" && data.reviewedAt
        ? data.reviewedAt
        : undefined,
    cancelledAt:
      typeof data.cancelledAt === "string" && data.cancelledAt
        ? data.cancelledAt
        : typeof data.canceledAt === "string" && data.canceledAt
          ? data.canceledAt
          : undefined,
    approvalEmailSentAt:
      typeof data.approvalEmailSentAt === "string" && data.approvalEmailSentAt
        ? data.approvalEmailSentAt
        : undefined,
    receivedEmailSentAt:
      typeof data.receivedEmailSentAt === "string" && data.receivedEmailSentAt
        ? data.receivedEmailSentAt
        : undefined,
    listings,
  };
}

function restString(fields: Record<string, RestField> | undefined, key: string) {
  const value = fields?.[key]?.stringValue;
  return typeof value === "string" ? value : "";
}

function docId(name: string): string {
  const parts = name.split("/");
  return parts[parts.length - 1] ?? "";
}

function restNumber(field: RestField | undefined): number {
  if (!field) return 0;
  if (typeof field.doubleValue === "number") return field.doubleValue;
  if (field.integerValue != null) return Number(field.integerValue) || 0;
  return 0;
}

function restListings(fields: Record<string, RestField> | undefined): StoredShopListing[] {
  const values = fields?.listings?.arrayValue?.values ?? [];
  const rows: StoredShopListing[] = [];
  for (const value of values) {
    const map = value.mapValue?.fields;
    const id = map?.id?.stringValue?.trim() ?? "";
    const name = map?.name?.stringValue?.trim() ?? "";
    if (!id || !name || rows.some((row) => row.id === id)) continue;
    const listingType = map?.listingType?.stringValue;
    const status = map?.status?.stringValue;
    rows.push({
      id,
      name,
      price: restNumber(map?.price),
      category: map?.category?.stringValue?.trim() || "Apparel",
      listingType:
        listingType === "service" || listingType === "rental"
          ? listingType
          : "product",
      status:
        status === "approved" || status === "rejected" ? status : "pending",
      stock: Math.max(0, Math.round(restNumber(map?.stock))),
    });
  }
  return rows;
}

function toStored(
  id: string,
  fields: Record<string, RestField> | undefined
): StoredShopApplication | null {
  if (!id || DEMO_SHOP_IDS.has(id)) return null;
  const shopName = restString(fields, "shopName").trim();
  if (!shopName) return null;
  const rawStatus = restString(fields, "status").trim().toLowerCase();
  // Treat missing/unknown status as pending so older docs still list for Admin.
  const status: StoredShopApplicationStatus =
    rawStatus === "approved"
      ? "approved"
      : rawStatus === "cancelled" || rawStatus === "canceled"
        ? "cancelled"
        : "pending";
  if (
    rawStatus &&
    rawStatus !== "pending" &&
    rawStatus !== "approved" &&
    rawStatus !== "cancelled" &&
    rawStatus !== "canceled"
  ) {
    return null;
  }
  const sellerType = restString(fields, "sellerType");
  const reviewedAt = restString(fields, "reviewedAt") || undefined;
  const cancelledAt =
    restString(fields, "cancelledAt") ||
    restString(fields, "canceledAt") ||
    undefined;
  const approvalEmailSentAt =
    restString(fields, "approvalEmailSentAt") || undefined;
  const receivedEmailSentAt =
    restString(fields, "receivedEmailSentAt") || undefined;
  const slug = restString(fields, "slug") || undefined;
  return {
    id,
    shopName,
    sellerType: sellerType === "individual" ? "individual" : "business",
    companyName: restString(fields, "companyName"),
    servicesOffered: restString(fields, "servicesOffered"),
    email: restString(fields, "email"),
    slug,
    status,
    autoApproved: false,
    appliedAt: restString(fields, "appliedAt") || new Date().toISOString(),
    reviewedAt,
    cancelledAt: cancelledAt || undefined,
    approvalEmailSentAt,
    receivedEmailSentAt,
    listings: restListings(fields),
  };
}

export type ListShopApplicationsResult = {
  applications: StoredShopApplication[];
  error?: ShopApplicationSaveError;
  backend: "admin" | "rest" | "none";
};

/** Shop applications only. Does not read the marketplace. */
export async function listStoredShopApplicationsDetailed(): Promise<ListShopApplicationsResult> {
  const configError = firestoreConfigError();
  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      const snap = await adminDb.collection("shopApplications").get();
      const applications: StoredShopApplication[] = [];
      for (const doc of snap.docs) {
        const row = fromAdminData(
          doc.id,
          doc.data() as Record<string, unknown>
        );
        if (row) applications.push(row);
      }
      return { applications, backend: "admin" };
    } catch (err) {
      const detail = err instanceof Error ? err.message : "admin_list_failed";
      console.error("[shop-applications] admin list failed", detail);
      return {
        applications: [],
        backend: "admin",
        error: {
          code: "read_failed",
          message: "Could not list shop applications via Admin SDK.",
          detail,
        },
      };
    }
  }

  const base = firestoreBase();
  if (!base) {
    return {
      applications: [],
      backend: "none",
      error: configError ?? {
        code: "not_configured",
        message: "Firestore is not configured for shop applications.",
      },
    };
  }

  const rows: StoredShopApplication[] = [];
  let pageToken: string | undefined;
  // Firestore REST pages results; follow tokens so Admin sees every pending app.
  for (let page = 0; page < 20; page += 1) {
    let url = `${base}&pageSize=300`;
    if (pageToken) {
      url += `&pageToken=${encodeURIComponent(pageToken)}`;
    }
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 300);
      console.error("[shop-applications] list failed", res.status, detail);
      const permission = res.status === 403 || /PERMISSION_DENIED/i.test(detail);
      return {
        applications: rows,
        backend: "rest",
        error: {
          code: permission ? "permission_denied" : "read_failed",
          message: permission
            ? "Firestore REST list denied — set FIREBASE_SERVICE_ACCOUNT or relax API key restrictions / deploy rules."
            : "Could not list shop applications.",
          detail: `${res.status} ${detail}`,
        },
      };
    }
    const body = (await res.json()) as {
      documents?: { name?: string; fields?: Record<string, RestField> }[];
      nextPageToken?: string;
    };
    for (const doc of body.documents ?? []) {
      const row = toStored(docId(doc.name ?? ""), doc.fields);
      if (row) rows.push(row);
    }
    pageToken = body.nextPageToken || undefined;
    if (!pageToken) break;
  }
  return { applications: rows, backend: "rest" };
}

export async function listStoredShopApplications(): Promise<StoredShopApplication[]> {
  const result = await listStoredShopApplicationsDetailed();
  return result.applications;
}

export type CreateShopApplicationResult = {
  application: StoredShopApplication | null;
  error?: ShopApplicationSaveError;
  backend: "admin" | "rest" | "none";
  existed?: boolean;
};

/** One new application, status pending. Does not write the existing shops. */
export async function createStoredShopApplication(input: {
  id: string;
  shopName: string;
  sellerType?: string;
  companyName?: string;
  servicesOffered?: string;
  email?: string;
  slug?: string;
  appliedAt?: string;
}): Promise<StoredShopApplication | null> {
  const result = await createStoredShopApplicationDetailed(input);
  return result.application;
}

export async function createStoredShopApplicationDetailed(input: {
  id: string;
  shopName: string;
  sellerType?: string;
  companyName?: string;
  servicesOffered?: string;
  email?: string;
  slug?: string;
  appliedAt?: string;
}): Promise<CreateShopApplicationResult> {
  const shopName = input.shopName.trim();
  if (!shopName) {
    return {
      application: null,
      backend: "none",
      error: {
        code: "invalid_input",
        message: "Missing shop name.",
      },
    };
  }
  const id = cleanApplicationId(input.id);
  if (!id || DEMO_SHOP_IDS.has(id)) {
    return {
      application: null,
      backend: "none",
      error: {
        code: "invalid_input",
        message: "Missing or invalid application id.",
      },
    };
  }
  const sellerType = input.sellerType === "individual" ? "individual" : "business";
  const slug = input.slug ? cleanApplicationId(input.slug) : undefined;
  const created: StoredShopApplication = {
    id,
    shopName: shopName.slice(0, 120),
    sellerType,
    companyName: (input.companyName ?? shopName).trim().slice(0, 120),
    servicesOffered: (input.servicesOffered ?? "").trim().slice(0, 200),
    email: (input.email ?? "").trim().slice(0, 320),
    slug: slug || undefined,
    status: "pending",
    autoApproved: false,
    appliedAt: input.appliedAt || new Date().toISOString(),
    listings: [],
  };

  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      const ref = adminDb.collection("shopApplications").doc(id);
      const existingSnap = await ref.get();
      if (existingSnap.exists) {
        const existing = fromAdminData(
          id,
          existingSnap.data() as Record<string, unknown>
        );
        if (!existing) {
          return {
            application: null,
            backend: "admin",
            error: {
              code: "read_failed",
              message: "Existing application could not be read.",
            },
          };
        }
        if (id.startsWith("studio-product-") && existing.status === "pending") {
          await replaceStudioProductDetails(id, created.servicesOffered);
          return {
            application: {
              ...existing,
              servicesOffered: created.servicesOffered,
              status: "pending",
            },
            backend: "admin",
            existed: true,
          };
        }
        // Cancelled apps must not block a fresh application for the same uid.
        // Full replace clears email dedupe / cancel fields so received mail can
        // send again and Admin shows Pending.
        if (existing.status === "cancelled") {
          const payload: Record<string, unknown> = {
            shopName: created.shopName,
            sellerType: created.sellerType,
            companyName: created.companyName,
            servicesOffered: created.servicesOffered,
            email: created.email,
            status: "pending",
            autoApproved: false,
            appliedAt: created.appliedAt,
            listings: [],
          };
          if (created.slug) payload.slug = created.slug;
          await ref.set(payload);
          return { application: created, backend: "admin", existed: false };
        }
        return { application: existing, backend: "admin", existed: true };
      }
      const payload: Record<string, unknown> = {
        shopName: created.shopName,
        sellerType: created.sellerType,
        companyName: created.companyName,
        servicesOffered: created.servicesOffered,
        email: created.email,
        status: "pending",
        autoApproved: false,
        appliedAt: created.appliedAt,
      };
      if (created.slug) payload.slug = created.slug;
      await ref.create(payload);
      return { application: created, backend: "admin", existed: false };
    } catch (err) {
      const detail = err instanceof Error ? err.message : "admin_create_failed";
      console.error("[shop-applications] admin create failed", detail);
      return {
        application: null,
        backend: "admin",
        error: {
          code: "write_failed",
          message: "Could not save the shop application via Admin SDK.",
          detail,
        },
      };
    }
  }

  const base = firestoreBase();
  if (!base) {
    return {
      application: null,
      backend: "none",
      error: firestoreConfigError() ?? {
        code: "not_configured",
        message: "Firestore is not configured for shop applications.",
      },
    };
  }

  const fields: Record<string, RestField> = {
    shopName: { stringValue: created.shopName },
    sellerType: { stringValue: created.sellerType },
    companyName: { stringValue: created.companyName },
    servicesOffered: { stringValue: created.servicesOffered },
    email: { stringValue: created.email },
    status: { stringValue: "pending" },
    autoApproved: { booleanValue: false },
    appliedAt: { stringValue: created.appliedAt },
  };
  if (created.slug) {
    fields.slug = { stringValue: created.slug };
  }
  const res = await fetch(`${base}&documentId=${encodeURIComponent(id)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (res.status === 409) {
    const existing = await readStoredShopApplication(id);
    if (!existing) {
      return {
        application: null,
        backend: "rest",
        error: {
          code: "read_failed",
          message: "Application already exists but could not be read.",
        },
      };
    }
    if (id.startsWith("studio-product-") && existing.status === "pending") {
      await replaceStudioProductDetails(id, created.servicesOffered);
      return {
        application: {
          ...existing,
          servicesOffered: created.servicesOffered,
          status: "pending",
        },
        backend: "rest",
        existed: true,
      };
    }
    if (existing.status === "cancelled") {
      const reset = await resetCancelledShopApplicationRest(id, created);
      if (!reset) {
        return {
          application: null,
          backend: "rest",
          error: {
            code: "write_failed",
            message: "Could not reopen a cancelled shop application.",
          },
        };
      }
      return { application: created, backend: "rest", existed: false };
    }
    // Re-apply / duplicate create — return existing so email dedupe can run.
    return { application: existing, backend: "rest", existed: true };
  }
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error("[shop-applications] create failed", res.status, detail);
    const permission = res.status === 403 || /PERMISSION_DENIED/i.test(detail);
    return {
      application: null,
      backend: "rest",
      error: {
        code: permission ? "permission_denied" : "write_failed",
        message: permission
          ? "Firestore REST create denied — set FIREBASE_SERVICE_ACCOUNT or deploy rules / relax API key restrictions."
          : "Could not save the shop application.",
        detail: `${res.status} ${detail}`,
      },
    };
  }
  return { application: created, backend: "rest", existed: false };
}

export async function readStoredShopApplication(
  id: string
): Promise<StoredShopApplication | null> {
  const clean = cleanApplicationId(id);
  if (!clean || DEMO_SHOP_IDS.has(clean)) return null;

  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      const snap = await adminDb.collection("shopApplications").doc(clean).get();
      if (!snap.exists) return null;
      return fromAdminData(clean, snap.data() as Record<string, unknown>);
    } catch (err) {
      console.error(
        "[shop-applications] admin read failed",
        err instanceof Error ? err.message : err
      );
      return null;
    }
  }

  const base = firestoreBase();
  if (!base) return null;
  const url = base.replace(
    "/shopApplications?key=",
    `/shopApplications/${encodeURIComponent(clean)}?key=`
  );
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return null;
  const body = (await res.json()) as { fields?: Record<string, RestField> };
  return toStored(clean, body.fields);
}

const STUDIO_TEE_ID = "studio-product-forest-buddies-organic-tee";

async function patchStudioTee(
  field: "servicesOffered",
  value: string
): Promise<boolean> {
  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      await adminDb.collection("shopApplications").doc(STUDIO_TEE_ID).update({
        [field]: value,
      });
      return true;
    } catch (err) {
      console.error(
        "[shop-applications] admin studio product update failed",
        err instanceof Error ? err.message : err
      );
      return false;
    }
  }
  const base = firestoreBase();
  if (!base) return false;
  const url = base.replace(
    "/shopApplications?key=",
    `/shopApplications/${encodeURIComponent(STUDIO_TEE_ID)}?updateMask.fieldPaths=${field}&key=`
  );
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: { [field]: { stringValue: value } },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error("[shop-applications] studio product update failed", res.status, detail);
    return false;
  }
  return true;
}

async function replaceStudioProductDetails(
  id: string,
  servicesOffered: string
): Promise<void> {
  if (id !== STUDIO_TEE_ID || !servicesOffered) return;
  await patchStudioTee("servicesOffered", servicesOffered);
}

export type ApproveShopApplicationResult = {
  ok: boolean;
  id: string;
  alreadyApproved: boolean;
  approvalEmailSent: boolean;
  email: string;
  shopName: string;
  sellerType: "business" | "individual";
};

/** Set one application to approved. Does not touch the existing shops. */
/**
 * Resolve an application by Firebase uid, legacy slug id, email, or shop name.
 * PRs #13/#14 stored id=slug while admin approve used Firebase uid — that
 * mismatch skipped the approval email for typical sellers.
 */
export async function findStoredShopApplication(opts: {
  id?: string | null;
  slug?: string | null;
  email?: string | null;
  shopName?: string | null;
}): Promise<StoredShopApplication | null> {
  const candidates = [opts.id, opts.slug]
    .map((value) => (value ? cleanApplicationId(value) : ""))
    .filter(Boolean);
  for (const candidate of [...new Set(candidates)]) {
    const row = await readStoredShopApplication(candidate);
    if (row) return row;
  }

  const email = opts.email?.trim().toLowerCase() || "";
  const nameKey = shopNameKey(opts.shopName ?? undefined);
  if (!email && !nameKey) return null;

  const rows = await listStoredShopApplications();
  if (email) {
    const byEmail = rows.find(
      (row) => row.email.trim().toLowerCase() === email
    );
    if (byEmail) return byEmail;
  }
  if (nameKey) {
    const byName = rows.find((row) => shopNameKey(row.shopName) === nameKey);
    if (byName) return byName;
  }
  return null;
}

export type CancelShopApplicationResult = {
  ok: boolean;
  id: string;
  email: string;
  shopName: string;
  alreadyCancelled: boolean;
  /** Present when cancel is refused because the app was already decided. */
  conflictStatus?: "approved" | "rejected" | string;
  backend: "admin" | "rest" | "none";
  error?: ShopApplicationSaveError;
};

/**
 * Applicant cancel: only while Pending. Approved/rejected cannot be cancelled.
 * Soft-cancel keeps the doc with status=cancelled and clears email dedupe flags
 * so a later re-apply for the same uid can send received mail again.
 */
export async function cancelStoredShopApplication(opts: {
  applicantUid: string;
  email?: string | null;
  slug?: string | null;
}): Promise<CancelShopApplicationResult> {
  const uidClean = cleanApplicationId(opts.applicantUid);
  if (!uidClean || DEMO_SHOP_IDS.has(uidClean)) {
    return {
      ok: false,
      id: uidClean,
      email: opts.email?.trim() || "",
      shopName: "",
      alreadyCancelled: false,
      backend: "none",
      error: {
        code: "invalid_input",
        message: "Missing applicant id.",
      },
    };
  }

  const resolved =
    (await readStoredShopApplication(uidClean)) ??
    (await findStoredShopApplication({
      id: uidClean,
      slug: opts.slug,
      email: opts.email,
    }));

  if (!resolved) {
    // Already gone — treat as cancelled so repeated clicks are idempotent.
    return {
      ok: true,
      id: uidClean,
      email: opts.email?.trim() || "",
      shopName: "",
      alreadyCancelled: true,
      backend: isFirebaseAdminConfigured() ? "admin" : firestoreBase() ? "rest" : "none",
    };
  }

  // Ownership: uid-keyed docs, or legacy slug docs that match the applicant email.
  const email = (opts.email ?? "").trim().toLowerCase();
  const ownsById = resolved.id === uidClean;
  const ownsByEmail =
    Boolean(email) && resolved.email.trim().toLowerCase() === email;
  if (!ownsById && !ownsByEmail) {
    return {
      ok: false,
      id: resolved.id,
      email: resolved.email,
      shopName: resolved.shopName,
      alreadyCancelled: false,
      backend: "none",
      error: {
        code: "permission_denied",
        message: "You can only cancel your own seller application.",
      },
    };
  }

  if (resolved.status === "cancelled") {
    return {
      ok: true,
      id: resolved.id,
      email: resolved.email,
      shopName: resolved.shopName,
      alreadyCancelled: true,
      backend: isFirebaseAdminConfigured() ? "admin" : "rest",
    };
  }

  if (resolved.status !== "pending") {
    return {
      ok: false,
      id: resolved.id,
      email: resolved.email,
      shopName: resolved.shopName,
      alreadyCancelled: false,
      conflictStatus: resolved.status,
      backend: "none",
      error: {
        code: "write_failed",
        message:
          resolved.status === "approved"
            ? "This application was already approved and cannot be cancelled."
            : "Only pending applications can be cancelled.",
      },
    };
  }

  const cancelledAt = new Date().toISOString();
  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      const ref = adminDb.collection("shopApplications").doc(resolved.id);
      // Transaction avoids racing an admin approve with the applicant cancel.
      const outcome = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
          return { kind: "missing" as const };
        }
        const current = fromAdminData(
          resolved.id,
          snap.data() as Record<string, unknown>
        );
        if (!current || current.status === "cancelled") {
          return { kind: "already" as const, current };
        }
        if (current.status !== "pending") {
          return { kind: "conflict" as const, current };
        }
        tx.update(ref, {
          status: "cancelled",
          cancelledAt,
          receivedEmailSentAt: FieldValue.delete(),
          approvalEmailSentAt: FieldValue.delete(),
        });
        return { kind: "cancelled" as const, current };
      });

      if (outcome.kind === "missing" || outcome.kind === "already") {
        return {
          ok: true,
          id: resolved.id,
          email: resolved.email,
          shopName: resolved.shopName,
          alreadyCancelled: true,
          backend: "admin",
        };
      }
      if (outcome.kind === "conflict") {
        return {
          ok: false,
          id: resolved.id,
          email: outcome.current?.email || resolved.email,
          shopName: outcome.current?.shopName || resolved.shopName,
          alreadyCancelled: false,
          conflictStatus: outcome.current?.status,
          backend: "admin",
          error: {
            code: "write_failed",
            message:
              outcome.current?.status === "approved"
                ? "This application was already approved and cannot be cancelled."
                : "Only pending applications can be cancelled.",
          },
        };
      }
      return {
        ok: true,
        id: resolved.id,
        email: resolved.email,
        shopName: resolved.shopName,
        alreadyCancelled: false,
        backend: "admin",
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : "admin_cancel_failed";
      console.error("[shop-applications] admin cancel failed", detail);
      return {
        ok: false,
        id: resolved.id,
        email: resolved.email,
        shopName: resolved.shopName,
        alreadyCancelled: false,
        backend: "admin",
        error: {
          code: "write_failed",
          message: "Could not cancel the shop application via Admin SDK.",
          detail,
        },
      };
    }
  }

  const base = firestoreBase();
  if (!base) {
    return {
      ok: false,
      id: resolved.id,
      email: resolved.email,
      shopName: resolved.shopName,
      alreadyCancelled: false,
      backend: "none",
      error: firestoreConfigError() ?? {
        code: "not_configured",
        message: "Firestore is not configured for shop applications.",
      },
    };
  }

  // Re-read just before PATCH to reduce approve/cancel races on REST.
  const latest = await readStoredShopApplication(resolved.id);
  if (!latest || latest.status === "cancelled") {
    return {
      ok: true,
      id: resolved.id,
      email: resolved.email,
      shopName: resolved.shopName,
      alreadyCancelled: true,
      backend: "rest",
    };
  }
  if (latest.status !== "pending") {
    return {
      ok: false,
      id: latest.id,
      email: latest.email,
      shopName: latest.shopName,
      alreadyCancelled: false,
      conflictStatus: latest.status,
      backend: "rest",
      error: {
        code: "write_failed",
        message:
          latest.status === "approved"
            ? "This application was already approved and cannot be cancelled."
            : "Only pending applications can be cancelled.",
      },
    };
  }

  const url = base.replace(
    "/shopApplications?key=",
    `/shopApplications/${encodeURIComponent(resolved.id)}?updateMask.fieldPaths=status&updateMask.fieldPaths=cancelledAt&updateMask.fieldPaths=receivedEmailSentAt&updateMask.fieldPaths=approvalEmailSentAt&key=`
  );
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: {
        status: { stringValue: "cancelled" },
        cancelledAt: { stringValue: cancelledAt },
        receivedEmailSentAt: { nullValue: null },
        approvalEmailSentAt: { nullValue: null },
      },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error("[shop-applications] cancel failed", res.status, detail);
    const permission = res.status === 403 || /PERMISSION_DENIED/i.test(detail);
    return {
      ok: false,
      id: resolved.id,
      email: resolved.email,
      shopName: resolved.shopName,
      alreadyCancelled: false,
      backend: "rest",
      error: {
        code: permission ? "permission_denied" : "write_failed",
        message: permission
          ? "Firestore REST cancel denied — set FIREBASE_SERVICE_ACCOUNT or deploy rules."
          : "Could not cancel the shop application.",
        detail: `${res.status} ${detail}`,
      },
    };
  }
  return {
    ok: true,
    id: resolved.id,
    email: resolved.email,
    shopName: resolved.shopName,
    alreadyCancelled: false,
    backend: "rest",
  };
}

async function resetCancelledShopApplicationRest(
  id: string,
  created: StoredShopApplication
): Promise<boolean> {
  const base = firestoreBase();
  if (!base) return false;
  const paths = [
    "shopName",
    "sellerType",
    "companyName",
    "servicesOffered",
    "email",
    "status",
    "autoApproved",
    "appliedAt",
    "cancelledAt",
    "reviewedAt",
    "receivedEmailSentAt",
    "approvalEmailSentAt",
  ];
  if (created.slug) paths.push("slug");
  const mask = paths
    .map((field) => `updateMask.fieldPaths=${encodeURIComponent(field)}`)
    .join("&");
  const url = base.replace(
    "/shopApplications?key=",
    `/shopApplications/${encodeURIComponent(id)}?${mask}&key=`
  );
  const fields: Record<string, RestField> = {
    shopName: { stringValue: created.shopName },
    sellerType: { stringValue: created.sellerType },
    companyName: { stringValue: created.companyName },
    servicesOffered: { stringValue: created.servicesOffered },
    email: { stringValue: created.email },
    status: { stringValue: "pending" },
    autoApproved: { booleanValue: false },
    appliedAt: { stringValue: created.appliedAt },
    cancelledAt: { nullValue: null },
    reviewedAt: { nullValue: null },
    receivedEmailSentAt: { nullValue: null },
    approvalEmailSentAt: { nullValue: null },
  };
  if (created.slug) {
    fields.slug = { stringValue: created.slug };
  }
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error(
      "[shop-applications] reset cancelled failed",
      res.status,
      detail
    );
    return false;
  }
  return true;
}

export async function approveStoredShopApplication(
  id: string
): Promise<ApproveShopApplicationResult | null> {
  const clean = cleanApplicationId(id);
  if (!clean || DEMO_SHOP_IDS.has(clean)) return null;
  const existing =
    (await readStoredShopApplication(clean)) ??
    (await findStoredShopApplication({ id: clean }));
  if (!existing) return null;
  const docId = existing.id;
  const basePayload = {
    id: docId,
    email: existing.email,
    shopName: existing.shopName,
    sellerType: existing.sellerType,
    approvalEmailSent: Boolean(existing.approvalEmailSentAt),
  };
  if (existing.status === "approved") {
    return { ...basePayload, ok: true, alreadyApproved: true };
  }
  if (existing.status !== "pending") return null;

  const reviewedAt = new Date().toISOString();
  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      await adminDb.collection("shopApplications").doc(docId).update({
        status: "approved",
        reviewedAt,
      });
      return { ...basePayload, ok: true, alreadyApproved: false };
    } catch (err) {
      console.error(
        "[shop-applications] admin approve failed",
        err instanceof Error ? err.message : err
      );
      return null;
    }
  }

  const base = firestoreBase();
  if (!base) return null;
  const url = base.replace(
    "/shopApplications?key=",
    `/shopApplications/${encodeURIComponent(docId)}?updateMask.fieldPaths=status&updateMask.fieldPaths=reviewedAt&key=`
  );
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: {
        status: { stringValue: "approved" },
        reviewedAt: { stringValue: reviewedAt },
      },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error("[shop-applications] approve failed", res.status, detail);
    return null;
  }
  return { ...basePayload, ok: true, alreadyApproved: false };
}

/** Durable dedupe flag after the approval email succeeds. */
export async function markSellerApprovalEmailSent(
  id: string
): Promise<boolean> {
  const existing = await findStoredShopApplication({ id });
  if (!existing || existing.status !== "approved") return false;
  if (existing.approvalEmailSentAt) return true;
  const stamped = new Date().toISOString();
  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      await adminDb.collection("shopApplications").doc(existing.id).update({
        approvalEmailSentAt: stamped,
      });
      return true;
    } catch (err) {
      console.error(
        "[shop-applications] admin mark approval email failed",
        err instanceof Error ? err.message : err
      );
      return false;
    }
  }
  const base = firestoreBase();
  if (!base) return false;
  const url = base.replace(
    "/shopApplications?key=",
    `/shopApplications/${encodeURIComponent(existing.id)}?updateMask.fieldPaths=approvalEmailSentAt&key=`
  );
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: {
        approvalEmailSentAt: { stringValue: stamped },
      },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error(
      "[shop-applications] mark approval email failed",
      res.status,
      detail
    );
    return false;
  }
  return true;
}

/** Durable dedupe after application-received email succeeds. */
export async function markSellerReceivedEmailSent(
  id: string
): Promise<boolean> {
  const existing = await findStoredShopApplication({ id });
  if (!existing) return false;
  if (existing.receivedEmailSentAt) return true;
  const stamped = new Date().toISOString();
  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      await adminDb.collection("shopApplications").doc(existing.id).update({
        receivedEmailSentAt: stamped,
      });
      return true;
    } catch (err) {
      console.error(
        "[shop-applications] admin mark received email failed",
        err instanceof Error ? err.message : err
      );
      return false;
    }
  }
  const base = firestoreBase();
  if (!base) return false;
  const url = base.replace(
    "/shopApplications?key=",
    `/shopApplications/${encodeURIComponent(existing.id)}?updateMask.fieldPaths=receivedEmailSentAt&key=`
  );
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: {
        receivedEmailSentAt: { stringValue: stamped },
      },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error(
      "[shop-applications] mark received email failed",
      res.status,
      detail
    );
    return false;
  }
  return true;
}

