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

export type ShopApplicationAuth = {
  /** Firebase ID token forwarded to Firestore REST as Authorization: Bearer. */
  idToken?: string | null;
};

function hasRestAuth(auth?: ShopApplicationAuth | null): boolean {
  return Boolean(auth?.idToken?.trim());
}

type RestEndpoints = {
  projectId: string;
  /** .../documents/shopApplications (optional ?key=) */
  collection: string;
  /** True when browser API key is embedded (unauthenticated REST only). */
  usedApiKey: boolean;
};

/**
 * Build Firestore REST URLs for shopApplications on the (default) database.
 * When a Firebase ID token is present, omit the browser API key so HTTP
 * referrer / IP restrictions cannot 403 the call (often misread as rules_denied).
 */
function buildRestEndpoints(auth?: ShopApplicationAuth | null): RestEndpoints | null {
  const projectId = firebaseConfig.projectId?.trim();
  if (!projectId) return null;
  const collection =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
    `/databases/(default)/documents/shopApplications`;
  if (hasRestAuth(auth)) {
    return { projectId, collection, usedApiKey: false };
  }
  const apiKey = firebaseConfig.apiKey?.trim();
  if (!apiKey) return null;
  return {
    projectId,
    collection: `${collection}?key=${encodeURIComponent(apiKey)}`,
    usedApiKey: true,
  };
}

function restDocUrl(collectionUrl: string, docId: string): string {
  if (collectionUrl.includes("?key=")) {
    return collectionUrl.replace(
      "/shopApplications?key=",
      `/shopApplications/${encodeURIComponent(docId)}?key=`
    );
  }
  return `${collectionUrl}/${encodeURIComponent(docId)}`;
}

function restWithQuery(url: string, query: string): string {
  if (!query) return url;
  return url.includes("?") ? `${url}&${query}` : `${url}?${query}`;
}

function restPatchUrl(
  collectionUrl: string,
  docId: string,
  fieldPaths: string[]
): string {
  const mask = fieldPaths
    .map((field) => `updateMask.fieldPaths=${encodeURIComponent(field)}`)
    .join("&");
  return restWithQuery(restDocUrl(collectionUrl, docId), mask);
}

/** Rules-relevant field summary for Vercel logs (no secrets / tokens). */
export function summarizeShopApplicationWriteFields(
  fields: Record<string, unknown>,
  meta: {
    docId: string;
    operation: string;
    projectId?: string | null;
    usedApiKey?: boolean;
    hadAuth?: boolean;
  }
): Record<string, unknown> {
  const keys = Object.keys(fields).sort();
  const str = (key: string) =>
    typeof fields[key] === "string" ? (fields[key] as string) : null;
  return {
    operation: meta.operation,
    collection: "shopApplications",
    database: "(default)",
    docId: meta.docId,
    projectId: meta.projectId || firebaseConfig.projectId || null,
    usedApiKeyInUrl: Boolean(meta.usedApiKey),
    hadAuth: Boolean(meta.hadAuth),
    keys,
    status: fields.status ?? null,
    autoApproved: fields.autoApproved ?? null,
    sellerType: fields.sellerType ?? null,
    hasUid: "uid" in fields,
    uidLen: str("uid")?.length ?? null,
    shopNameLen: str("shopName")?.length ?? null,
    companyNameLen: str("companyName")?.length ?? null,
    servicesOfferedLen: str("servicesOffered")?.length ?? null,
    emailLen: str("email")?.length ?? null,
    slugLen: str("slug")?.length ?? null,
    appliedAtLen: str("appliedAt")?.length ?? null,
    appliedAtPrefix: str("appliedAt")?.slice(0, 20) ?? null,
  };
}

export type ShopApplicationSaveReason =
  | "not_configured"
  | "invalid_input"
  | "write_failed"
  | "read_failed"
  | "api_key_restricted"
  | "missing_auth"
  | "rules_denied"
  | "permission_denied";

export type ShopApplicationSaveError = {
  code:
    | "not_configured"
    | "invalid_input"
    | "write_failed"
    | "read_failed"
    | "permission_denied";
  /** Machine-readable cause for logs: api_key_restricted | missing_auth | rules_denied | … */
  reason: ShopApplicationSaveReason;
  message: string;
  detail?: string;
};

function restHeaders(auth?: ShopApplicationAuth | null): HeadersInit {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const token = auth?.idToken?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

/**
 * Distinguish API-key referrer/service blocks, missing auth, and rules denial
 * so ops can fix the right thing (key restrictions vs rules deploy vs sign-in).
 *
 * Note: browser API keys with HTTP referrer restrictions often return 403
 * PERMISSION_DENIED with message "Requests from referer … are blocked" — the
 * reason code API_KEY_HTTP_REFERRER_BLOCKED may sit past a short body slice and
 * was previously misclassified as rules_denied.
 */
export function classifyFirestoreRestError(
  status: number,
  detail: string,
  opts?: { hadAuth?: boolean; operation?: "create" | "update" | "list" | "read" | "cancel" }
): ShopApplicationSaveError {
  const text = detail || "";
  const hadAuth = Boolean(opts?.hadAuth);
  const op = opts?.operation ?? "update";

  if (
    /API_KEY_HTTP_REFERRER_BLOCKED|API_KEY_IP_ADDRESS_BLOCKED|API_KEY_SERVICE_BLOCKED|SERVICE_BLOCKED|API_KEY_INVALID|Requests from referer|Requests from referrer|Requests from this IP|API key not valid|API key.*blocked|blocked.*API key/i.test(
      text
    )
  ) {
    return {
      code: "permission_denied",
      reason: "api_key_restricted",
      message:
        "Firebase API key blocked this server request (referrer/IP/service restriction). Prefer FIREBASE_SERVICE_ACCOUNT, or allow this host on the API key / use a server key without HTTP referrer restrictions. Authenticated REST omits the browser key from the URL.",
      detail: `${status} ${text}`.trim(),
    };
  }

  if (
    status === 401 ||
    /UNAUTHENTICATED|MISSING_AUTHENTICATION|Login Required|INVALID_ID_TOKEN/i.test(
      text
    )
  ) {
    return {
      code: "permission_denied",
      reason: "missing_auth",
      message: hadAuth
        ? "Firestore rejected the signed-in credentials. Sign in again and retry."
        : "Sign in required to save a seller application.",
      detail: `${status} ${text}`.trim(),
    };
  }

  if (status === 403 || /PERMISSION_DENIED/i.test(text)) {
    if (!hadAuth) {
      return {
        code: "permission_denied",
        reason: "missing_auth",
        message:
          op === "list"
            ? "Sign in required to load shop applications when Firestore rules require auth."
            : "Sign in required to save a seller application.",
        detail: `${status} ${text}`.trim(),
      };
    }
    return {
      code: "permission_denied",
      reason: "rules_denied",
      message:
        "Firestore security rules denied this request. Deploy updated firestore.rules (firebase deploy --only firestore:rules). FIREBASE_SERVICE_ACCOUNT remains recommended for server reliability.",
      detail: `${status} ${text}`.trim(),
    };
  }

  return {
    code: op === "list" || op === "read" ? "read_failed" : "write_failed",
    reason: op === "list" || op === "read" ? "read_failed" : "write_failed",
    message:
      op === "list"
        ? "Could not list shop applications."
        : op === "cancel"
          ? "Could not cancel the shop application."
          : "Could not save the shop application.",
    detail: `${status} ${text}`.trim(),
  };
}

function configError(
  message: string,
  detail?: string
): ShopApplicationSaveError {
  return {
    code: "not_configured",
    reason: "not_configured",
    message,
    detail,
  };
}

function invalidInputError(message: string): ShopApplicationSaveError {
  return {
    code: "invalid_input",
    reason: "invalid_input",
    message,
  };
}

function firestoreConfigError(
  auth?: ShopApplicationAuth | null
): ShopApplicationSaveError | null {
  if (isFirebaseAdminConfigured()) {
    const adminErr = getFirebaseAdminInitError();
    if (adminErr) {
      return configError("Firebase Admin failed to initialize.", adminErr);
    }
    return null;
  }
  if (!buildRestEndpoints(auth)) {
    return configError(
      "Firestore is not configured. Set FIREBASE_SERVICE_ACCOUNT (preferred) or NEXT_PUBLIC_FIREBASE_PROJECT_ID (+ NEXT_PUBLIC_FIREBASE_API_KEY for unauthenticated REST reads)."
    );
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
export async function listStoredShopApplicationsDetailed(
  auth?: ShopApplicationAuth | null
): Promise<ListShopApplicationsResult> {
  const cfgError = firestoreConfigError(auth);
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
          reason: "read_failed",
          message: "Could not list shop applications via Admin SDK.",
          detail,
        },
      };
    }
  }

  const endpoints = buildRestEndpoints(auth);
  if (!endpoints) {
    return {
      applications: [],
      backend: "none",
      error:
        cfgError ??
        configError("Firestore is not configured for shop applications."),
    };
  }

  const rows: StoredShopApplication[] = [];
  let pageToken: string | undefined;
  const headers = restHeaders(auth);
  // Firestore REST pages results; follow tokens so Admin sees every pending app.
  for (let page = 0; page < 20; page += 1) {
    let url = restWithQuery(endpoints.collection, "pageSize=300");
    if (pageToken) {
      url = restWithQuery(url, `pageToken=${encodeURIComponent(pageToken)}`);
    }
    const res = await fetch(url, { headers, cache: "no-store" });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 2000);
      const error = classifyFirestoreRestError(res.status, detail, {
        hadAuth: hasRestAuth(auth),
        operation: "list",
      });
      console.error(
        `[seller-application] list failed reason=${error.reason}`,
        res.status,
        detail
      );
      console.error("[shop-applications] list failed", res.status, detail);
      return {
        applications: rows,
        backend: "rest",
        error,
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

export async function listStoredShopApplications(
  auth?: ShopApplicationAuth | null
): Promise<StoredShopApplication[]> {
  const result = await listStoredShopApplicationsDetailed(auth);
  return result.applications;
}

export type CreateShopApplicationResult = {
  application: StoredShopApplication | null;
  error?: ShopApplicationSaveError;
  backend: "admin" | "rest" | "none";
  existed?: boolean;
};

/** One new application, status pending. Does not write the existing shops. */
export async function createStoredShopApplication(
  input: {
    id: string;
    shopName: string;
    sellerType?: string;
    companyName?: string;
    servicesOffered?: string;
    email?: string;
    slug?: string;
    appliedAt?: string;
  },
  auth?: ShopApplicationAuth | null
): Promise<StoredShopApplication | null> {
  const result = await createStoredShopApplicationDetailed(input, auth);
  return result.application;
}

export async function createStoredShopApplicationDetailed(
  input: {
    id: string;
    shopName: string;
    sellerType?: string;
    companyName?: string;
    servicesOffered?: string;
    email?: string;
    slug?: string;
    appliedAt?: string;
  },
  auth?: ShopApplicationAuth | null
): Promise<CreateShopApplicationResult> {
  const shopName = input.shopName.trim();
  if (!shopName) {
    return {
      application: null,
      backend: "none",
      error: invalidInputError("Missing shop name."),
    };
  }
  const id = cleanApplicationId(input.id);
  if (!id || DEMO_SHOP_IDS.has(id)) {
    return {
      application: null,
      backend: "none",
      error: invalidInputError("Missing or invalid application id."),
    };
  }
  const sellerType = input.sellerType === "individual" ? "individual" : "business";
  const slug = input.slug ? cleanApplicationId(input.slug) : undefined;
  const created: StoredShopApplication = {
    id,
    shopName: shopName.slice(0, 120),
    sellerType,
    companyName: (input.companyName ?? shopName).trim().slice(0, 120),
    // Match rules optionalNullableString max (2000); form "Other: …" lists need room.
    servicesOffered: (input.servicesOffered ?? "").trim().slice(0, 2000),
    email: (input.email ?? "").trim().slice(0, 320),
    slug: slug || undefined,
    status: "pending",
    autoApproved: false,
    appliedAt: input.appliedAt || new Date().toISOString(),
    listings: [],
  };

  /** Fields written on create / reopen — must stay inside firestore.rules allowlist. */
  const writeFields = (): Record<string, unknown> => {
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
    // Owner docs are uid-keyed; stamp uid for rules. Studio product ids are not auth uids.
    if (!id.startsWith("studio-product-")) {
      payload.uid = id;
    }
    if (created.slug) payload.slug = created.slug;
    return payload;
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
              reason: "read_failed",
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
          await ref.set({ ...writeFields(), listings: [] });
          return { application: created, backend: "admin", existed: false };
        }
        return { application: existing, backend: "admin", existed: true };
      }
      await ref.create(writeFields());
      return { application: created, backend: "admin", existed: false };
    } catch (err) {
      const detail = err instanceof Error ? err.message : "admin_create_failed";
      console.error("[shop-applications] admin create failed", detail);
      return {
        application: null,
        backend: "admin",
        error: {
          code: "write_failed",
          reason: "write_failed",
          message: "Could not save the shop application via Admin SDK.",
          detail,
        },
      };
    }
  }

  const endpoints = buildRestEndpoints(auth);
  if (!endpoints) {
    return {
      application: null,
      backend: "none",
      error:
        firestoreConfigError(auth) ??
        configError("Firestore is not configured for shop applications."),
    };
  }

  const payload = writeFields();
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
  if (typeof payload.uid === "string") {
    fields.uid = { stringValue: payload.uid };
  }
  if (created.slug) {
    fields.slug = { stringValue: created.slug };
  }
  const createUrl = restWithQuery(
    endpoints.collection,
    `documentId=${encodeURIComponent(id)}`
  );
  const res = await fetch(createUrl, {
    method: "POST",
    headers: restHeaders(auth),
    body: JSON.stringify({ fields }),
  });
  if (res.status === 409) {
    const existing = await readStoredShopApplication(id, auth);
    if (!existing) {
      return {
        application: null,
        backend: "rest",
        error: {
          code: "read_failed",
          reason: "read_failed",
          message: "Application already exists but could not be read.",
        },
      };
    }
    if (id.startsWith("studio-product-") && existing.status === "pending") {
      await replaceStudioProductDetails(id, created.servicesOffered, auth);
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
      const reset = await resetCancelledShopApplicationRest(id, created, auth);
      if (!reset.ok) {
        console.info(
          "[seller-application] reopen denied fields",
          summarizeShopApplicationWriteFields(payload, {
            docId: id,
            operation: "reopen",
            projectId: endpoints.projectId,
            usedApiKey: endpoints.usedApiKey,
            hadAuth: hasRestAuth(auth),
          })
        );
        return {
          application: null,
          backend: "rest",
          error:
            reset.error ??
            {
              code: "write_failed",
              reason: "write_failed",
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
    const detail = (await res.text()).slice(0, 2000);
    const error = classifyFirestoreRestError(res.status, detail, {
      hadAuth: hasRestAuth(auth),
      operation: "create",
    });
    console.info(
      "[seller-application] create denied fields",
      summarizeShopApplicationWriteFields(payload, {
        docId: id,
        operation: "create",
        projectId: endpoints.projectId,
        usedApiKey: endpoints.usedApiKey,
        hadAuth: hasRestAuth(auth),
      })
    );
    console.error(
      `[seller-application] save failed reason=${error.reason}`,
      res.status,
      detail
    );
    console.error("[shop-applications] create failed", res.status, detail);
    return {
      application: null,
      backend: "rest",
      error,
    };
  }
  return { application: created, backend: "rest", existed: false };
}

export async function readStoredShopApplication(
  id: string,
  auth?: ShopApplicationAuth | null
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

  const endpoints = buildRestEndpoints(auth);
  if (!endpoints) return null;
  const url = restDocUrl(endpoints.collection, clean);
  const res = await fetch(url, { headers: restHeaders(auth), cache: "no-store" });
  if (!res.ok) return null;
  const body = (await res.json()) as { fields?: Record<string, RestField> };
  return toStored(clean, body.fields);
}

const STUDIO_TEE_ID = "studio-product-forest-buddies-organic-tee";

async function patchStudioTee(
  field: "servicesOffered",
  value: string,
  auth?: ShopApplicationAuth | null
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
  const endpoints = buildRestEndpoints(auth);
  if (!endpoints) return false;
  const url = restPatchUrl(endpoints.collection, STUDIO_TEE_ID, [field]);
  const res = await fetch(url, {
    method: "PATCH",
    headers: restHeaders(auth),
    body: JSON.stringify({
      fields: { [field]: { stringValue: value } },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 2000);
    const error = classifyFirestoreRestError(res.status, detail, {
      hadAuth: hasRestAuth(auth),
      operation: "update",
    });
    console.error(
      `[seller-application] save failed reason=${error.reason}`,
      res.status,
      detail
    );
    console.error("[shop-applications] studio product update failed", res.status, detail);
    return false;
  }
  return true;
}

async function replaceStudioProductDetails(
  id: string,
  servicesOffered: string,
  auth?: ShopApplicationAuth | null
): Promise<void> {
  if (id !== STUDIO_TEE_ID || !servicesOffered) return;
  await patchStudioTee("servicesOffered", servicesOffered, auth);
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
export async function findStoredShopApplication(
  opts: {
    id?: string | null;
    slug?: string | null;
    email?: string | null;
    shopName?: string | null;
  },
  auth?: ShopApplicationAuth | null
): Promise<StoredShopApplication | null> {
  const candidates = [opts.id, opts.slug]
    .map((value) => (value ? cleanApplicationId(value) : ""))
    .filter(Boolean);
  for (const candidate of [...new Set(candidates)]) {
    const row = await readStoredShopApplication(candidate, auth);
    if (row) return row;
  }

  const email = opts.email?.trim().toLowerCase() || "";
  const nameKey = shopNameKey(opts.shopName ?? undefined);
  if (!email && !nameKey) return null;

  const rows = await listStoredShopApplications(auth);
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
  idToken?: string | null;
}): Promise<CancelShopApplicationResult> {
  const auth: ShopApplicationAuth | null = opts.idToken
    ? { idToken: opts.idToken }
    : null;
  const uidClean = cleanApplicationId(opts.applicantUid);
  if (!uidClean || DEMO_SHOP_IDS.has(uidClean)) {
    return {
      ok: false,
      id: uidClean,
      email: opts.email?.trim() || "",
      shopName: "",
      alreadyCancelled: false,
      backend: "none",
      error: invalidInputError("Missing applicant id."),
    };
  }

  const resolved =
    (await readStoredShopApplication(uidClean, auth)) ??
    (await findStoredShopApplication(
      {
        id: uidClean,
        slug: opts.slug,
        email: opts.email,
      },
      auth
    ));

  if (!resolved) {
    // Already gone — treat as cancelled so repeated clicks are idempotent.
    return {
      ok: true,
      id: uidClean,
      email: opts.email?.trim() || "",
      shopName: "",
      alreadyCancelled: true,
      backend: isFirebaseAdminConfigured()
        ? "admin"
        : buildRestEndpoints(auth)
          ? "rest"
          : "none",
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
        reason: "permission_denied",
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
        reason: "write_failed",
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
            reason: "write_failed",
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
          reason: "write_failed",
          message: "Could not cancel the shop application via Admin SDK.",
          detail,
        },
      };
    }
  }

  const endpoints = buildRestEndpoints(auth);
  if (!endpoints) {
    return {
      ok: false,
      id: resolved.id,
      email: resolved.email,
      shopName: resolved.shopName,
      alreadyCancelled: false,
      backend: "none",
      error:
        firestoreConfigError(auth) ??
        configError("Firestore is not configured for shop applications."),
    };
  }

  // Re-read just before PATCH to reduce approve/cancel races on REST.
  const latest = await readStoredShopApplication(resolved.id, auth);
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
        reason: "write_failed",
        message:
          latest.status === "approved"
            ? "This application was already approved and cannot be cancelled."
            : "Only pending applications can be cancelled.",
      },
    };
  }

  const url = restPatchUrl(endpoints.collection, resolved.id, [
    "status",
    "cancelledAt",
    "receivedEmailSentAt",
    "approvalEmailSentAt",
  ]);
  const res = await fetch(url, {
    method: "PATCH",
    headers: restHeaders(auth),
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
    const detail = (await res.text()).slice(0, 2000);
    const error = classifyFirestoreRestError(res.status, detail, {
      hadAuth: hasRestAuth(auth),
      operation: "cancel",
    });
    console.error(
      `[seller-application] save failed reason=${error.reason}`,
      res.status,
      detail
    );
    console.error("[shop-applications] cancel failed", res.status, detail);
    return {
      ok: false,
      id: resolved.id,
      email: resolved.email,
      shopName: resolved.shopName,
      alreadyCancelled: false,
      backend: "rest",
      error,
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
  created: StoredShopApplication,
  auth?: ShopApplicationAuth | null
): Promise<{ ok: boolean; error?: ShopApplicationSaveError }> {
  const endpoints = buildRestEndpoints(auth);
  if (!endpoints) {
    return {
      ok: false,
      error: configError("Firestore is not configured for shop applications."),
    };
  }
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
  if (!id.startsWith("studio-product-")) paths.push("uid");
  if (created.slug) paths.push("slug");
  const url = restPatchUrl(endpoints.collection, id, paths);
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
  if (!id.startsWith("studio-product-")) {
    fields.uid = { stringValue: id };
  }
  if (created.slug) {
    fields.slug = { stringValue: created.slug };
  }
  const res = await fetch(url, {
    method: "PATCH",
    headers: restHeaders(auth),
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 2000);
    const error = classifyFirestoreRestError(res.status, detail, {
      hadAuth: hasRestAuth(auth),
      operation: "update",
    });
    console.error(
      `[seller-application] save failed reason=${error.reason}`,
      res.status,
      detail
    );
    console.error(
      "[shop-applications] reset cancelled failed",
      res.status,
      detail
    );
    return { ok: false, error };
  }
  return { ok: true };
}

export async function approveStoredShopApplication(
  id: string,
  auth?: ShopApplicationAuth | null
): Promise<ApproveShopApplicationResult | null> {
  const clean = cleanApplicationId(id);
  if (!clean || DEMO_SHOP_IDS.has(clean)) return null;
  const existing =
    (await readStoredShopApplication(clean, auth)) ??
    (await findStoredShopApplication({ id: clean }, auth));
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

  const endpoints = buildRestEndpoints(auth);
  if (!endpoints) return null;
  const url = restPatchUrl(endpoints.collection, docId, ["status", "reviewedAt"]);
  const res = await fetch(url, {
    method: "PATCH",
    headers: restHeaders(auth),
    body: JSON.stringify({
      fields: {
        status: { stringValue: "approved" },
        reviewedAt: { stringValue: reviewedAt },
      },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 2000);
    const error = classifyFirestoreRestError(res.status, detail, {
      hadAuth: hasRestAuth(auth),
      operation: "update",
    });
    console.error(
      `[seller-application] save failed reason=${error.reason}`,
      res.status,
      detail
    );
    console.error("[shop-applications] approve failed", res.status, detail);
    return null;
  }
  return { ...basePayload, ok: true, alreadyApproved: false };
}

/** Durable dedupe flag after the approval email succeeds. */
export async function markSellerApprovalEmailSent(
  id: string,
  auth?: ShopApplicationAuth | null
): Promise<boolean> {
  const existing = await findStoredShopApplication({ id }, auth);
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
  const endpoints = buildRestEndpoints(auth);
  if (!endpoints) return false;
  const url = restPatchUrl(endpoints.collection, existing.id, [
    "approvalEmailSentAt",
  ]);
  const res = await fetch(url, {
    method: "PATCH",
    headers: restHeaders(auth),
    body: JSON.stringify({
      fields: {
        approvalEmailSentAt: { stringValue: stamped },
      },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 2000);
    const error = classifyFirestoreRestError(res.status, detail, {
      hadAuth: hasRestAuth(auth),
      operation: "update",
    });
    console.error(
      `[seller-application] save failed reason=${error.reason}`,
      res.status,
      detail
    );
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
  id: string,
  auth?: ShopApplicationAuth | null
): Promise<boolean> {
  const existing = await findStoredShopApplication({ id }, auth);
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
  const endpoints = buildRestEndpoints(auth);
  if (!endpoints) return false;
  const url = restPatchUrl(endpoints.collection, existing.id, [
    "receivedEmailSentAt",
  ]);
  const res = await fetch(url, {
    method: "PATCH",
    headers: restHeaders(auth),
    body: JSON.stringify({
      fields: {
        receivedEmailSentAt: { stringValue: stamped },
      },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 2000);
    const error = classifyFirestoreRestError(res.status, detail, {
      hadAuth: hasRestAuth(auth),
      operation: "update",
    });
    console.error(
      `[seller-application] save failed reason=${error.reason}`,
      res.status,
      detail
    );
    console.error(
      "[shop-applications] mark received email failed",
      res.status,
      detail
    );
    return false;
  }
  return true;
}

