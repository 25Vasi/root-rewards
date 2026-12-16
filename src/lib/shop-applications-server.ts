import "server-only";

import { FieldValue } from "firebase-admin/firestore";

import {
  getAdminFirestore,
  getFirebaseAdminInitError,
  isFirebaseAdminConfigured,
} from "@/lib/firebase/admin";
import { firebaseConfig } from "@/lib/firebase/config";
import {
  DEMO_SHOP_APPLICATION_IDS,
  SHOP_APPLICATIONS_COLLECTION,
  SHOP_APPLICATIONS_DATABASE,
  SHOP_APPLICATIONS_PROJECT_ID,
  cleanShopApplicationId,
  shopApplicationDocPath,
  type ShopApplicationCredentialPath,
} from "@/lib/shop-applications-constants";
import { coerceServicesOfferedField } from "@/lib/seller-application-offerings";
import { sanitizeListingDetailsForType } from "@/lib/listing-type-fields";
import type {
  BookableSlots,
  HirePeriodUnit,
  PickupDeliveryOption,
  ServiceDeliveryMode,
} from "@/types";

/** Cap hero image payloads so shopApplications docs stay under Firestore 1 MiB. */
export const DURABLE_LISTING_IMAGE_MAX_CHARS = 400_000;

export type StoredShopListing = {
  id: string;
  name: string;
  price: number;
  category: string;
  listingType: "product" | "service" | "rental";
  status: "pending" | "approved" | "rejected";
  stock: number;
  /** Hero image — http(s) URL or compressed data URL. */
  imageUrl?: string;
  description?: string;
  subtitle?: string;
  materials?: string;
  tags?: string[];
  ecoScore?: number;
  madeIn?: string;
  careNotes?: string;
  dimensions?: string;
  fitGuide?: string;
  duration?: string;
  hirePeriod?: string;
  hirePeriodUnit?: HirePeriodUnit;
  minHirePeriods?: number;
  maxHirePeriods?: number;
  hireTerms?: string;
  priceNote?: string;
  deliveryMode?: ServiceDeliveryMode;
  deliveryNote?: string;
  availabilityNote?: string;
  whatsIncluded?: string;
  requirements?: string;
  groupSize?: string;
  bookableSlots?: BookableSlots;
  depositAmount?: number;
  pickupDelivery?: PickupDeliveryOption;
  condition?: string;
  vehicleMake?: string;
  vehicleModel?: string;
  vehicleYear?: string;
  oemNote?: string;
  /** Durable dedupe for “Your product is now live” email. */
  liveEmailSentAt?: string;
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

/** @deprecated Prefer cleanShopApplicationId from shop-applications-constants. */
function cleanApplicationId(id: string): string {
  return cleanShopApplicationId(id);
}

function shopNameKey(name?: string): string {
  return (name ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const DEMO_SHOP_IDS = DEMO_SHOP_APPLICATION_IDS;

function resolvedProjectId(): string | null {
  return (
    firebaseConfig.projectId?.trim() ||
    SHOP_APPLICATIONS_PROJECT_ID ||
    null
  );
}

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

function credentialPathFor(
  auth?: ShopApplicationAuth | null,
  backend?: "admin" | "rest" | "none"
): ShopApplicationCredentialPath {
  if (backend === "admin") return "admin-sdk";
  if (backend === "rest") {
    return hasRestAuth(auth) ? "rest+idToken" : "rest+apiKey";
  }
  if (getAdminFirestore()) return "admin-sdk";
  if (hasRestAuth(auth)) return "rest+idToken";
  if (firebaseConfig.apiKey?.trim() && firebaseConfig.projectId?.trim()) {
    return "rest+apiKey";
  }
  return "none";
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
    `/databases/${SHOP_APPLICATIONS_DATABASE}/documents/${SHOP_APPLICATIONS_COLLECTION}`;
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
      `/${SHOP_APPLICATIONS_COLLECTION}?key=`,
      `/${SHOP_APPLICATIONS_COLLECTION}/${encodeURIComponent(docId)}?key=`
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
    collection: SHOP_APPLICATIONS_COLLECTION,
    database: SHOP_APPLICATIONS_DATABASE,
    docId: meta.docId,
    path: shopApplicationDocPath(meta.docId),
    projectId: meta.projectId || resolvedProjectId(),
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
  | "permission_denied"
  | "service_account_denied"
  | "service_account_invalid"
  | "app_check_denied";

export type ShopApplicationDenialPath =
  | "rules"
  | "service_account"
  | "api_key"
  | "app_check"
  | "auth"
  | "unknown";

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
  projectId?: string | null;
  collection?: string;
  docId?: string | null;
  path?: string | null;
  credentialPath?: ShopApplicationCredentialPath;
  httpStatus?: number | null;
  googleStatus?: string | null;
  googleMessage?: string | null;
  denialPath?: ShopApplicationDenialPath;
  /** When set (listing / listing_status), hints include listings remediation. */
  operation?: "listing" | "listing_status" | "create" | "update" | "cancel";
};

/** Non-secret technical hint for UI under the friendly message. */
export function shopApplicationErrorHint(
  error: Pick<
    ShopApplicationSaveError,
    "reason" | "path" | "docId" | "projectId" | "collection"
  > & { operation?: string }
): string {
  const collection = error.collection || SHOP_APPLICATIONS_COLLECTION;
  const path =
    error.path ||
    (error.docId ? `${collection}/${error.docId}` : collection);
  const project = error.projectId || resolvedProjectId() || "unknown";
  const base = `Reason: ${error.reason} on ${path} (project ${project})`;
  if (
    error.operation === "listing" ||
    error.operation === "listing_status"
  ) {
    return `${base}. Denied field: listings. Fix: set Vercel env FIREBASE_SERVICE_ACCOUNT to single-line service-account JSON (Cloud Datastore User on rootrewards-76775) and redeploy, OR run: firebase login && firebase use rootrewards-76775 && npm run deploy:rules`;
  }
  if (error.reason === "rules_denied") {
    return `${base}. Deploy rules: firebase login && firebase use rootrewards-76775 && npm run deploy:rules (or set FIREBASE_SERVICE_ACCOUNT).`;
  }
  return base;
}

/** Exact ops steps when listing REST writes hit stale rules / missing Admin SDK. */
export const LISTING_RULES_REMEDIATION =
  "Listing writes update shopApplications.listings only. Pre-#24 Firestore rulesets have no owner/admin listings update clause, so REST fails with PERMISSION_DENIED. Fix either: (1) Vercel → Environment Variables → FIREBASE_SERVICE_ACCOUNT = single-line service account JSON with Cloud Datastore User on project rootrewards-76775, then redeploy; or (2) firebase login && firebase use rootrewards-76775 && npm run deploy:rules. Confirm with signed-in GET /api/shop-applications/diagnostics → adminSdk.initOk true and/or listingsDryRun.allowed true.";

function parseGoogleErrorBody(detail: string): {
  googleStatus: string | null;
  googleMessage: string | null;
} {
  const text = (detail || "").slice(0, 500);
  let googleStatus: string | null = null;
  let googleMessage: string | null = null;
  try {
    const jsonStart = text.indexOf("{");
    if (jsonStart >= 0) {
      const parsed = JSON.parse(text.slice(jsonStart)) as {
        error?: { status?: string; message?: string; code?: number };
      };
      googleStatus = parsed.error?.status?.slice(0, 80) ?? null;
      googleMessage = parsed.error?.message?.slice(0, 500) ?? null;
    }
  } catch {
    // plain text body
  }
  if (!googleMessage && text) {
    googleMessage = text.slice(0, 500);
  }
  return { googleStatus, googleMessage };
}

/** Structured denial log — no secrets / tokens. */
export function logSellerApplicationSaveFailed(
  meta: Record<string, unknown>
): void {
  const reason =
    typeof meta.reason === "string" ? meta.reason : "unknown";
  console.info(`[seller-application] save failed reason=${reason}`, {
    denialPath: meta.denialPath ?? null,
    httpStatus: meta.httpStatus ?? null,
    googleStatus: meta.googleStatus ?? null,
    googleMessage:
      typeof meta.googleMessage === "string"
        ? meta.googleMessage.slice(0, 500)
        : meta.googleMessage ?? null,
    collection: meta.collection ?? SHOP_APPLICATIONS_COLLECTION,
    docId: meta.docId ?? null,
    path: meta.path ?? null,
    credentialPath: meta.credentialPath ?? null,
    projectId: meta.projectId ?? resolvedProjectId(),
    backend: meta.backend ?? null,
    detail:
      typeof meta.detail === "string"
        ? meta.detail.slice(0, 500)
        : meta.detail ?? null,
  });
}

function enrichSaveError(
  error: ShopApplicationSaveError,
  opts: {
    auth?: ShopApplicationAuth | null;
    backend?: "admin" | "rest" | "none";
    docId?: string | null;
    httpStatus?: number | null;
    detail?: string;
  }
): ShopApplicationSaveError {
  const { googleStatus, googleMessage } = parseGoogleErrorBody(
    opts.detail || error.detail || ""
  );
  const docId = opts.docId ?? error.docId ?? null;
  const denialPath: ShopApplicationDenialPath =
    error.denialPath ||
    (error.reason === "rules_denied"
      ? "rules"
      : error.reason === "api_key_restricted"
        ? "api_key"
        : error.reason === "app_check_denied"
          ? "app_check"
          : error.reason === "service_account_denied" ||
              error.reason === "service_account_invalid"
            ? "service_account"
            : error.reason === "missing_auth"
              ? "auth"
              : "unknown");
  return {
    ...error,
    projectId: error.projectId ?? resolvedProjectId(),
    collection: error.collection ?? SHOP_APPLICATIONS_COLLECTION,
    docId,
    path: error.path ?? (docId ? shopApplicationDocPath(docId) : null),
    credentialPath:
      error.credentialPath ?? credentialPathFor(opts.auth, opts.backend),
    httpStatus: opts.httpStatus ?? error.httpStatus ?? null,
    googleStatus: error.googleStatus ?? googleStatus,
    googleMessage: error.googleMessage ?? googleMessage,
    denialPath,
    detail: (opts.detail || error.detail || "").slice(0, 500) || undefined,
  };
}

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
  opts?: {
    hadAuth?: boolean;
    operation?:
      | "create"
      | "update"
      | "list"
      | "read"
      | "cancel"
      | "listing"
      | "listing_status";
    docId?: string | null;
    auth?: ShopApplicationAuth | null;
    affectedField?: string | null;
  }
): ShopApplicationSaveError {
  const text = detail || "";
  const hadAuth = Boolean(opts?.hadAuth);
  const op = opts?.operation ?? "update";
  const listingOp = op === "listing" || op === "listing_status";
  const base = {
    docId: opts?.docId ?? null,
    credentialPath: credentialPathFor(
      opts?.auth,
      "rest"
    ) as ShopApplicationCredentialPath,
  };

  if (
    /API_KEY_HTTP_REFERRER_BLOCKED|API_KEY_IP_ADDRESS_BLOCKED|API_KEY_SERVICE_BLOCKED|SERVICE_BLOCKED|API_KEY_INVALID|Requests from referer|Requests from referrer|Requests from this IP|API key not valid|API key.*blocked|blocked.*API key/i.test(
      text
    )
  ) {
    return enrichSaveError(
      {
        code: "permission_denied",
        reason: "api_key_restricted",
        message:
          "Firebase API key blocked this server request (referrer/IP/service restriction). Prefer FIREBASE_SERVICE_ACCOUNT, or allow this host on the API key / use a server key without HTTP referrer restrictions. Authenticated REST omits the browser key from the URL.",
        detail: `${status} ${text}`.trim(),
        denialPath: "api_key",
        ...base,
      },
      { httpStatus: status, detail: text, backend: "rest", auth: opts?.auth, docId: opts?.docId }
    );
  }

  if (/App Check|app_check|FIREBASE_APP_CHECK|Missing or insufficient App Check/i.test(text)) {
    return enrichSaveError(
      {
        code: "permission_denied",
        reason: "app_check_denied",
        message:
          "Firebase App Check blocked this Firestore request. Disable enforcement for shopApplications or configure App Check on the server path.",
        detail: `${status} ${text}`.trim(),
        denialPath: "app_check",
        ...base,
      },
      { httpStatus: status, detail: text, backend: "rest", auth: opts?.auth, docId: opts?.docId }
    );
  }

  if (
    status === 401 ||
    /UNAUTHENTICATED|MISSING_AUTHENTICATION|Login Required|INVALID_ID_TOKEN/i.test(
      text
    )
  ) {
    return enrichSaveError(
      {
        code: "permission_denied",
        reason: "missing_auth",
        message: hadAuth
          ? "Firestore rejected the signed-in credentials. Sign in again and retry."
          : "Sign in required to save a seller application.",
        detail: `${status} ${text}`.trim(),
        denialPath: "auth",
        ...base,
      },
      { httpStatus: status, detail: text, backend: "rest", auth: opts?.auth, docId: opts?.docId }
    );
  }

  if (status === 403 || /PERMISSION_DENIED/i.test(text)) {
    if (!hadAuth) {
      return enrichSaveError(
        {
          code: "permission_denied",
          reason: "missing_auth",
          message:
            op === "list"
              ? "Sign in required to load shop applications when Firestore rules require auth."
              : "Sign in required to save a seller application.",
          detail: `${status} ${text}`.trim(),
          denialPath: "auth",
          ...base,
        },
        { httpStatus: status, detail: text, backend: "rest", auth: opts?.auth, docId: opts?.docId }
      );
    }
    const rulesMessage = listingOp
      ? `Firestore rules denied updating field "${opts?.affectedField || "listings"}" on shopApplications (owner/admin listings clause missing on the deployed ruleset, or wrong owner). ${LISTING_RULES_REMEDIATION}`
      : "Firestore security rules denied this request. Deploy updated firestore.rules: firebase login && firebase use rootrewards-76775 && npm run deploy:rules. Prefer FIREBASE_SERVICE_ACCOUNT (single-line JSON, Cloud Datastore User on rootrewards-76775) for server reliability. If the create payload includes a `uid` field, older allowlists without `uid` also deny — uid-keyed creates omit that field.";
    return enrichSaveError(
      {
        code: "permission_denied",
        reason: "rules_denied",
        message: rulesMessage,
        detail: `${status} ${text}`.trim(),
        denialPath: "rules",
        ...(listingOp ? { operation: op as "listing" | "listing_status" } : {}),
        ...base,
      },
      { httpStatus: status, detail: text, backend: "rest", auth: opts?.auth, docId: opts?.docId }
    );
  }

  return enrichSaveError(
    {
      code: op === "list" || op === "read" ? "read_failed" : "write_failed",
      reason: op === "list" || op === "read" ? "read_failed" : "write_failed",
      message:
        op === "list"
          ? "Could not list shop applications."
          : op === "cancel"
            ? "Could not cancel the shop application."
            : listingOp
              ? "Could not save the listing for admin review."
              : "Could not save the shop application.",
      detail: `${status} ${text}`.trim(),
      ...(listingOp ? { operation: op as "listing" | "listing_status" } : {}),
      ...base,
    },
    { httpStatus: status, detail: text, backend: "rest", auth: opts?.auth, docId: opts?.docId }
  );
}

/** Classify Admin SDK / IAM failures (service account roles, bad key, wrong project). */
export function classifyAdminSdkError(
  err: unknown,
  opts?: {
    operation?: "create" | "update" | "list" | "read" | "cancel";
    docId?: string | null;
  }
): ShopApplicationSaveError {
  const op = opts?.operation ?? "update";
  const detail =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : "admin_sdk_failed";
  const code =
    err && typeof err === "object" && "code" in err
      ? String((err as { code?: unknown }).code ?? "")
      : "";
  const text = `${code} ${detail}`;

  if (
    /invalid_grant|DECODER routines|PEM routines|private.?key|Failed to parse private key|error:1E08010C|credential/i.test(
      text
    )
  ) {
    return enrichSaveError(
      {
        code: "permission_denied",
        reason: "service_account_invalid",
        message:
          "FIREBASE_SERVICE_ACCOUNT is malformed (often private_key newlines). Use single-line JSON with \\n escapes, or redeploy the env var.",
        detail: detail.slice(0, 500),
        denialPath: "service_account",
        credentialPath: "admin-sdk",
        docId: opts?.docId ?? null,
      },
      { backend: "admin", docId: opts?.docId, detail }
    );
  }

  if (
    /PERMISSION_DENIED|permission-denied|7 PERMISSION_DENIED|MISSING_OR_INSUFFICIENT_PERMISSIONS|does not have|Cloud Datastore|datastore\.user|datastore\.owner|iam\.serviceAccounts|Wrong project|project id/i.test(
      text
    )
  ) {
    return enrichSaveError(
      {
        code: "permission_denied",
        reason: "service_account_denied",
        message:
          "Firebase Admin service account lacks Datastore/Firestore permissions or targets the wrong project. Grant Cloud Datastore User on rootrewards-76775 (or use REST + ID token).",
        detail: detail.slice(0, 500),
        denialPath: "service_account",
        credentialPath: "admin-sdk",
        docId: opts?.docId ?? null,
      },
      { backend: "admin", docId: opts?.docId, detail }
    );
  }

  return enrichSaveError(
    {
      code: op === "list" || op === "read" ? "read_failed" : "write_failed",
      reason: op === "list" || op === "read" ? "read_failed" : "write_failed",
      message:
        op === "list"
          ? "Could not list shop applications via Admin SDK."
          : op === "cancel"
            ? "Could not cancel the shop application via Admin SDK."
            : "Could not save the shop application via Admin SDK.",
      detail: detail.slice(0, 500),
      credentialPath: "admin-sdk",
      docId: opts?.docId ?? null,
    },
    { backend: "admin", docId: opts?.docId, detail }
  );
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
    const listingStatus =
      typeof row.status === "string" ? row.status.trim().toLowerCase() : "";
    const liveEmailSentAt =
      typeof row.liveEmailSentAt === "string" && row.liveEmailSentAt.trim()
        ? row.liveEmailSentAt.trim()
        : undefined;
    const detailsResult = normalizeListingDetails(row);
    const details = detailsResult.ok ? detailsResult.details : {};
    const { stock: detailStock, ...detailFields } = details;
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
      stock: Math.max(
        0,
        Math.round(Number(detailStock ?? row.stock) || 0)
      ),
      ...detailFields,
      ...(liveEmailSentAt ? { liveEmailSentAt } : {}),
    });
  }
  return {
    id,
    shopName,
    sellerType,
    companyName: typeof data.companyName === "string" ? data.companyName : "",
    servicesOffered: coerceServicesOfferedField(data.servicesOffered).slice(
      0,
      2000
    ),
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

/** Prefer stringValue; fall back to array/list coercion for legacy docs. */
function restServicesOffered(
  fields: Record<string, RestField> | undefined
): string {
  const direct = restString(fields, "servicesOffered");
  if (direct) return direct.slice(0, 2000);
  const values = fields?.servicesOffered?.arrayValue?.values;
  if (!values?.length) return "";
  return coerceServicesOfferedField(
    values.map((v) => v.stringValue ?? "")
  ).slice(0, 2000);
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
    const status = (map?.status?.stringValue ?? "").trim().toLowerCase();
    const liveEmailSentAt = map?.liveEmailSentAt?.stringValue?.trim() || "";
    const tagValues = map?.tags?.arrayValue?.values ?? [];
    const tags = tagValues
      .map((v) => v.stringValue?.trim().toLowerCase() || "")
      .filter(Boolean)
      .slice(0, 12);
    const resolvedType =
      listingType === "service" || listingType === "rental"
        ? listingType
        : "product";
    const category = map?.category?.stringValue?.trim() || "Apparel";
    const bookableRaw = map?.bookableSlots?.mapValue?.fields;
    let bookableSlots: BookableSlots | undefined;
    if (bookableRaw?.mode?.stringValue === "slots") {
      bookableSlots = {
        mode: "slots",
        slots: (bookableRaw.slots?.arrayValue?.values ?? [])
          .map((value) => {
            const slot = value.mapValue?.fields;
            if (!slot) return null;
            return {
              date: slot.date?.stringValue,
              time: slot.time?.stringValue,
              capacity: restNumber(slot.capacity) || undefined,
            };
          })
          .filter((slot): slot is NonNullable<typeof slot> => slot != null),
      };
    } else if (bookableRaw?.mode?.stringValue === "weekly") {
      const weekly = bookableRaw.weekly?.mapValue?.fields ?? bookableRaw;
      bookableSlots = {
        mode: "weekly",
        weekly: {
          days: (weekly.days?.arrayValue?.values ?? [])
            .map((v) => v.stringValue?.trim() || "")
            .filter(Boolean),
          startTime: weekly.startTime?.stringValue,
          endTime: weekly.endTime?.stringValue,
          capacity: restNumber(weekly.capacity) || undefined,
        },
      };
    }
    const detailsResult = normalizeListingDetails({
      listingType: resolvedType,
      category,
      imageUrl: map?.imageUrl?.stringValue,
      description: map?.description?.stringValue,
      subtitle: map?.subtitle?.stringValue,
      materials: map?.materials?.stringValue,
      tags,
      ecoScore: restNumber(map?.ecoScore) || undefined,
      madeIn: map?.madeIn?.stringValue,
      careNotes: map?.careNotes?.stringValue,
      dimensions: map?.dimensions?.stringValue,
      fitGuide: map?.fitGuide?.stringValue,
      duration: map?.duration?.stringValue,
      hirePeriod: map?.hirePeriod?.stringValue,
      hirePeriodUnit: map?.hirePeriodUnit?.stringValue,
      minHirePeriods: restNumber(map?.minHirePeriods) || undefined,
      maxHirePeriods: restNumber(map?.maxHirePeriods) || undefined,
      hireTerms: map?.hireTerms?.stringValue,
      priceNote: map?.priceNote?.stringValue,
      deliveryMode: map?.deliveryMode?.stringValue,
      deliveryNote: map?.deliveryNote?.stringValue,
      availabilityNote: map?.availabilityNote?.stringValue,
      whatsIncluded: map?.whatsIncluded?.stringValue,
      requirements: map?.requirements?.stringValue,
      groupSize: map?.groupSize?.stringValue,
      bookableSlots,
      depositAmount: restNumber(map?.depositAmount) || undefined,
      pickupDelivery: map?.pickupDelivery?.stringValue,
      condition: map?.condition?.stringValue,
      stock: restNumber(map?.stock),
      vehicleMake: map?.vehicleMake?.stringValue,
      vehicleModel: map?.vehicleModel?.stringValue,
      vehicleYear: map?.vehicleYear?.stringValue,
      oemNote: map?.oemNote?.stringValue,
    });
    const details = detailsResult.ok ? detailsResult.details : {};
    const { stock: detailStock, ...detailFields } = details;
    rows.push({
      id,
      name,
      price: restNumber(map?.price),
      category,
      listingType: resolvedType,
      status:
        status === "approved" || status === "rejected" ? status : "pending",
      stock: Math.max(
        0,
        Math.round(Number(detailStock ?? restNumber(map?.stock)) || 0)
      ),
      ...detailFields,
      ...(liveEmailSentAt ? { liveEmailSentAt } : {}),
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
    servicesOffered: restServicesOffered(fields),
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
      const snap = await adminDb.collection(SHOP_APPLICATIONS_COLLECTION).get();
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
    servicesOffered?: string | string[] | null;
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
    servicesOffered?: string | string[] | null;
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

  // Write-time dedupe: if this seller already has an active application under a
  // different doc id (legacy slug-keyed vs uid-keyed), reuse that record instead
  // of creating a twin shop in Admin / marketplace.
  const emailForLookup = (input.email ?? "").trim();
  if (emailForLookup || slug) {
    const twin = await findStoredShopApplication(
      {
        email: emailForLookup || null,
        slug: slug || null,
      },
      auth
    );
    if (
      twin &&
      twin.id !== id &&
      twin.status !== "cancelled" &&
      !DEMO_SHOP_IDS.has(twin.id)
    ) {
      const backend = isFirebaseAdminConfigured()
        ? "admin"
        : buildRestEndpoints(auth)
          ? "rest"
          : "none";
      return { application: twin, backend, existed: true };
    }
  }

  const created: StoredShopApplication = {
    id,
    shopName: shopName.slice(0, 120),
    sellerType,
    companyName: (input.companyName ?? shopName).trim().slice(0, 120),
    // Match rules optionalNullableString max (2000); form "Other: …" lists need room.
    // Always a string — arrays from older clients are coerced so rules do not deny.
    servicesOffered: coerceServicesOfferedField(input.servicesOffered)
      .trim()
      .slice(0, 2000),
    email: (input.email ?? "").trim().slice(0, 320),
    slug: slug || undefined,
    status: "pending",
    autoApproved: false,
    appliedAt: input.appliedAt || new Date().toISOString(),
    listings: [],
  };

  /**
   * Fields written on create / reopen — must stay inside firestore.rules allowlist.
   *
   * Intentionally omits `uid` and `slug` on uid-keyed docs (doc id === lowercased
   * auth uid). PR #20 stamped `uid` (and create still sent `slug`), which older
   * deployed allowlists reject → rules_denied / "could not be saved (permissions)".
   * Ownership is already enforced by doc id + request.auth.uid. Slug remains
   * available in-memory for Admin merge via shopName/email/uid; legacy slug-keyed
   * docs still write `slug` when the document id is the slug.
   *
   * Minimal older-compatible create keys:
   * shopName, sellerType, companyName, servicesOffered, email, status,
   * autoApproved, appliedAt.
   */
  const slugKeyedCreate = Boolean(
    created.slug && cleanApplicationId(created.slug) === id
  );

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
    // Only stamp slug on slug-keyed creates (legacy). Uid-keyed creates omit it
    // for maximal compatibility with older deployed hasOnly allowlists.
    if (slugKeyedCreate && created.slug) {
      payload.slug = created.slug;
    }
    return payload;
  };

  let adminPermissionFallback: ShopApplicationSaveError | null = null;
  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      const ref = adminDb.collection(SHOP_APPLICATIONS_COLLECTION).doc(id);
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
            error: enrichSaveError(
              {
                code: "read_failed",
                reason: "read_failed",
                message: "Existing application could not be read.",
              },
              { backend: "admin", docId: id, auth }
            ),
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
      const error = classifyAdminSdkError(err, {
        operation: "create",
        docId: id,
      });
      logSellerApplicationSaveFailed({
        reason: error.reason,
        denialPath: error.denialPath,
        httpStatus: error.httpStatus,
        googleStatus: error.googleStatus,
        googleMessage: error.googleMessage,
        collection: SHOP_APPLICATIONS_COLLECTION,
        docId: id,
        path: shopApplicationDocPath(id),
        credentialPath: "admin-sdk",
        projectId: resolvedProjectId(),
        backend: "admin",
        detail: error.detail,
      });
      console.error("[shop-applications] admin create failed", error.detail);
      // Fall through to REST+ID token when the service account cannot write.
      if (
        (error.reason === "service_account_denied" ||
          error.reason === "service_account_invalid") &&
        hasRestAuth(auth)
      ) {
        adminPermissionFallback = error;
        console.warn(
          "[seller-application] admin create failed; falling back to REST+idToken",
          { reason: error.reason, docId: id }
        );
      } else {
        return { application: null, backend: "admin", error };
      }
    }
  }

  const endpoints = buildRestEndpoints(auth);
  if (!endpoints) {
    return {
      application: null,
      backend: adminPermissionFallback ? "admin" : "none",
      error:
        adminPermissionFallback ??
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
  if (slugKeyedCreate && created.slug) {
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
        error: enrichSaveError(
          {
            code: "read_failed",
            reason: "read_failed",
            message: "Application already exists but could not be read.",
          },
          { backend: "rest", docId: id, auth }
        ),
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
        const error =
          reset.error ??
          enrichSaveError(
            {
              code: "write_failed",
              reason: "write_failed",
              message: "Could not reopen a cancelled shop application.",
            },
            { backend: "rest", docId: id, auth }
          );
        logSellerApplicationSaveFailed({
          reason: error.reason,
          denialPath: error.denialPath,
          httpStatus: error.httpStatus,
          googleStatus: error.googleStatus,
          googleMessage: error.googleMessage,
          collection: SHOP_APPLICATIONS_COLLECTION,
          docId: id,
          path: shopApplicationDocPath(id),
          credentialPath: error.credentialPath,
          projectId: endpoints.projectId,
          backend: "rest",
          detail: error.detail,
        });
        return { application: null, backend: "rest", error };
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
      docId: id,
      auth,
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
    logSellerApplicationSaveFailed({
      reason: error.reason,
      denialPath: error.denialPath,
      httpStatus: res.status,
      googleStatus: error.googleStatus,
      googleMessage: error.googleMessage,
      collection: SHOP_APPLICATIONS_COLLECTION,
      docId: id,
      path: shopApplicationDocPath(id),
      credentialPath: error.credentialPath,
      projectId: endpoints.projectId,
      backend: "rest",
      detail,
    });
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
      const snap = await adminDb.collection(SHOP_APPLICATIONS_COLLECTION).doc(clean).get();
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
      await adminDb.collection(SHOP_APPLICATIONS_COLLECTION).doc(STUDIO_TEE_ID).update({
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
      const ref = adminDb.collection(SHOP_APPLICATIONS_COLLECTION).doc(resolved.id);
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
      const error = classifyAdminSdkError(err, {
        operation: "cancel",
        docId: resolved.id,
      });
      logSellerApplicationSaveFailed({
        reason: error.reason,
        denialPath: error.denialPath,
        googleStatus: error.googleStatus,
        googleMessage: error.googleMessage,
        collection: SHOP_APPLICATIONS_COLLECTION,
        docId: resolved.id,
        path: shopApplicationDocPath(resolved.id),
        credentialPath: "admin-sdk",
        projectId: resolvedProjectId(),
        backend: "admin",
        detail: error.detail,
      });
      console.error("[shop-applications] admin cancel failed", error.detail);
      return {
        ok: false,
        id: resolved.id,
        email: resolved.email,
        shopName: resolved.shopName,
        alreadyCancelled: false,
        backend: "admin",
        error,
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
      docId: resolved.id,
      auth,
    });
    logSellerApplicationSaveFailed({
      reason: error.reason,
      denialPath: error.denialPath,
      httpStatus: res.status,
      googleStatus: error.googleStatus,
      googleMessage: error.googleMessage,
      collection: SHOP_APPLICATIONS_COLLECTION,
      docId: resolved.id,
      path: shopApplicationDocPath(resolved.id),
      credentialPath: error.credentialPath,
      projectId: endpoints.projectId,
      backend: "rest",
      detail,
    });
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
  // Uid-keyed reopen: same minimal field set as create (no slug) so older
  // allowlists that lack `slug` still accept the reset when Admin SDK is down.
  const slugKeyedReopen = Boolean(
    created.slug && cleanApplicationId(created.slug) === id
  );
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
  if (slugKeyedReopen && created.slug) paths.push("slug");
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
  if (slugKeyedReopen && created.slug) {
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

/**
 * Point a stored application at the signed-in applicant's address.
 * Admin SDK only — Firestore rules do not allow an email-only client update.
 * Returns true when the stored email now matches `email`.
 */
export async function syncStoredApplicantEmail(
  id: string,
  email: string
): Promise<boolean> {
  const clean = cleanApplicationId(id);
  const to = email.trim().toLowerCase();
  if (!clean || !to.includes("@")) return false;
  const adminDb = getAdminFirestore();
  if (!adminDb) return false;
  try {
    await adminDb.collection(SHOP_APPLICATIONS_COLLECTION).doc(clean).update({
      email: to,
    });
    return true;
  } catch (err) {
    console.warn("[email] applicant email sync failed", {
      applicationId: clean,
      to,
      kind: "seller_application",
      error: err instanceof Error ? err.message : "sync_failed",
    });
    return false;
  }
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
      await adminDb.collection(SHOP_APPLICATIONS_COLLECTION).doc(docId).update({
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
      await adminDb.collection(SHOP_APPLICATIONS_COLLECTION).doc(existing.id).update({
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
      await adminDb.collection(SHOP_APPLICATIONS_COLLECTION).doc(existing.id).update({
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

export type ShopListingInput = {
  id: string;
  name: string;
  price?: number;
  category?: string;
  listingType?: string;
  status?: string;
  stock?: number;
  imageUrl?: string;
  description?: string;
  subtitle?: string;
  materials?: string;
  tags?: string[];
  ecoScore?: number;
  madeIn?: string;
  careNotes?: string;
  dimensions?: string;
  fitGuide?: string;
  duration?: string;
  hirePeriod?: string;
  hirePeriodUnit?: HirePeriodUnit | string;
  minHirePeriods?: number;
  maxHirePeriods?: number;
  hireTerms?: string;
  priceNote?: string;
  deliveryMode?: ServiceDeliveryMode | string;
  deliveryNote?: string;
  availabilityNote?: string;
  whatsIncluded?: string;
  requirements?: string;
  groupSize?: string;
  bookableSlots?: BookableSlots;
  depositAmount?: number;
  pickupDelivery?: PickupDeliveryOption | string;
  condition?: string;
  vehicleMake?: string;
  vehicleModel?: string;
  vehicleYear?: string;
  oemNote?: string;
  liveEmailSentAt?: string;
};

export type NormalizeListingImageResult =
  | { ok: true; imageUrl?: string }
  | { ok: false; error: string };

/**
 * Validate / sanitise a listing hero image for durable storage.
 * Oversized data URLs must fail loudly — silently dropping them left Live
 * listings stuck on the placeholder after #30’s 400k cap.
 */
export function normalizeListingImageUrlDetailed(
  raw: unknown
): NormalizeListingImageResult {
  if (raw == null) return { ok: true, imageUrl: undefined };
  if (typeof raw !== "string") {
    return { ok: false, error: "Listing photo must be a string URL or data URL." };
  }
  const value = raw.trim();
  if (!value) return { ok: true, imageUrl: undefined };
  if (value.startsWith("data:image/")) {
    if (value.length > DURABLE_LISTING_IMAGE_MAX_CHARS) {
      return {
        ok: false,
        error: `Listing photo is too large for durable storage (${value.length} chars; max ${DURABLE_LISTING_IMAGE_MAX_CHARS}). Re-upload a smaller photo from Seller Hub.`,
      };
    }
    return { ok: true, imageUrl: value };
  }
  if (/^https?:\/\//i.test(value) || value.startsWith("/")) {
    return { ok: true, imageUrl: value.slice(0, 2000) };
  }
  return {
    ok: false,
    error: "Listing photo must be an https URL, site path, or image data URL.",
  };
}

function normalizeListingTags(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const tags = raw
    .filter((t): t is string => typeof t === "string")
    .map((t) => t.trim().toLowerCase().slice(0, 40))
    .filter(Boolean)
    .slice(0, 12);
  return tags.length > 0 ? tags : undefined;
}

function normalizeListingDetails(input: {
  listingType?: unknown;
  category?: unknown;
  imageUrl?: unknown;
  description?: unknown;
  subtitle?: unknown;
  materials?: unknown;
  tags?: unknown;
  ecoScore?: unknown;
  madeIn?: unknown;
  careNotes?: unknown;
  dimensions?: unknown;
  fitGuide?: unknown;
  duration?: unknown;
  hirePeriod?: unknown;
  hirePeriodUnit?: unknown;
  minHirePeriods?: unknown;
  maxHirePeriods?: unknown;
  hireTerms?: unknown;
  priceNote?: unknown;
  deliveryMode?: unknown;
  deliveryNote?: unknown;
  availabilityNote?: unknown;
  whatsIncluded?: unknown;
  requirements?: unknown;
  groupSize?: unknown;
  bookableSlots?: unknown;
  depositAmount?: unknown;
  pickupDelivery?: unknown;
  condition?: unknown;
  stock?: unknown;
  vehicleMake?: unknown;
  vehicleModel?: unknown;
  vehicleYear?: unknown;
  oemNote?: unknown;
}):
  | {
      ok: true;
      details: Omit<
        StoredShopListing,
        "id" | "name" | "price" | "category" | "listingType" | "status" | "stock" | "liveEmailSentAt"
      > & { stock?: number };
    }
  | { ok: false; error: string } {
  const imageResult = normalizeListingImageUrlDetailed(input.imageUrl);
  if (!imageResult.ok) return imageResult;
  const imageUrl = imageResult.imageUrl;
  const description =
    typeof input.description === "string" && input.description.trim()
      ? input.description.trim().slice(0, 4000)
      : undefined;
  const subtitle =
    typeof input.subtitle === "string" && input.subtitle.trim()
      ? input.subtitle.trim().slice(0, 240)
      : undefined;
  const tags = normalizeListingTags(input.tags);
  const ecoRaw = Number(input.ecoScore);
  const ecoScore =
    Number.isFinite(ecoRaw) && ecoRaw > 0
      ? Math.min(100, Math.max(0, Math.round(ecoRaw)))
      : undefined;
  const listingType =
    input.listingType === "service" || input.listingType === "rental"
      ? input.listingType
      : "product";
  const category =
    typeof input.category === "string" ? input.category : undefined;
  const typed = sanitizeListingDetailsForType({
    listingType,
    category,
    materials: input.materials,
    madeIn: input.madeIn,
    careNotes: input.careNotes,
    dimensions: input.dimensions,
    fitGuide: input.fitGuide,
    duration: input.duration,
    hirePeriod: input.hirePeriod,
    hirePeriodUnit: input.hirePeriodUnit,
    minHirePeriods: input.minHirePeriods,
    maxHirePeriods: input.maxHirePeriods,
    hireTerms: input.hireTerms,
    priceNote: input.priceNote,
    deliveryMode: input.deliveryMode,
    deliveryNote: input.deliveryNote,
    availabilityNote: input.availabilityNote,
    whatsIncluded: input.whatsIncluded,
    requirements: input.requirements,
    groupSize: input.groupSize,
    bookableSlots: input.bookableSlots,
    depositAmount: input.depositAmount,
    pickupDelivery: input.pickupDelivery,
    condition: input.condition,
    stock: input.stock,
    vehicleMake: input.vehicleMake,
    vehicleModel: input.vehicleModel,
    vehicleYear: input.vehicleYear,
    oemNote: input.oemNote,
  });
  // Drop stock from details — normalizeStoredShopListing owns the stock field.
  const { stock: _stock, ...typedWithoutStock } = typed;
  void _stock;
  return {
    ok: true,
    details: {
      ...(imageUrl ? { imageUrl } : {}),
      ...(description ? { description } : {}),
      ...(subtitle ? { subtitle } : {}),
      ...(tags ? { tags } : {}),
      ...(ecoScore != null ? { ecoScore } : {}),
      ...typedWithoutStock,
    },
  };
}

function normalizeStoredShopListing(
  input: ShopListingInput,
  opts?: { forceStatus?: StoredShopListing["status"] }
):
  | { ok: true; listing: StoredShopListing }
  | { ok: false; error: string }
  | null {
  const id = typeof input.id === "string" ? input.id.trim() : "";
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!id || !name) return null;
  const listingType =
    input.listingType === "service" || input.listingType === "rental"
      ? input.listingType
      : "product";
  const rawStatus =
    opts?.forceStatus ??
    (typeof input.status === "string" ? input.status.trim().toLowerCase() : "");
  const status: StoredShopListing["status"] =
    rawStatus === "approved" || rawStatus === "rejected"
      ? rawStatus
      : "pending";
  const liveEmailSentAt =
    typeof input.liveEmailSentAt === "string" && input.liveEmailSentAt.trim()
      ? input.liveEmailSentAt.trim().slice(0, 40)
      : undefined;
  const category =
    typeof input.category === "string" && input.category.trim()
      ? input.category.trim().slice(0, 80)
      : "Apparel";
  const detailsResult = normalizeListingDetails({
    ...input,
    listingType,
    category,
  });
  if (!detailsResult.ok) return detailsResult;
  const typedStock = detailsResult.details.stock;
  const stock =
    listingType === "service"
      ? Math.max(0, Math.round(Number(typedStock ?? input.stock) || 1))
      : Math.max(0, Math.round(Number(typedStock ?? input.stock) || 0));
  const { stock: _ignoredStock, ...detailFields } = detailsResult.details;
  void _ignoredStock;
  return {
    ok: true,
    listing: {
      id: id.slice(0, 128),
      name: name.slice(0, 200),
      price: Math.max(0, Number(input.price) || 0),
      category,
      listingType,
      status,
      stock,
      ...detailFields,
      ...(liveEmailSentAt ? { liveEmailSentAt } : {}),
    },
  };
}

function mergeListingIntoRows(
  existing: StoredShopListing[],
  next: StoredShopListing
): StoredShopListing[] {
  const index = existing.findIndex((row) => row.id === next.id);
  if (index < 0) return [...existing, next];
  const copy = existing.slice();
  copy[index] = next;
  return copy;
}

function restOptionalString(
  fields: Record<string, RestField>,
  key: string,
  value: string | undefined
) {
  if (value) fields[key] = { stringValue: value };
}

function restOptionalInt(
  fields: Record<string, RestField>,
  key: string,
  value: number | undefined
) {
  if (value != null && Number.isFinite(value)) {
    fields[key] = { integerValue: String(Math.trunc(value)) };
  }
}

function restOptionalDouble(
  fields: Record<string, RestField>,
  key: string,
  value: number | undefined
) {
  if (value != null && Number.isFinite(value)) {
    fields[key] = { doubleValue: value };
  }
}

function restBookableSlotsValue(slots: BookableSlots): RestField {
  if (slots.mode === "slots") {
    return {
      mapValue: {
        fields: {
          mode: { stringValue: "slots" },
          slots: {
            arrayValue: {
              values: slots.slots.map((slot) => {
                const slotFields: Record<string, RestField> = {};
                if (slot.date) slotFields.date = { stringValue: slot.date };
                if (slot.time) slotFields.time = { stringValue: slot.time };
                if (slot.capacity != null) {
                  slotFields.capacity = {
                    integerValue: String(Math.trunc(slot.capacity)),
                  };
                }
                return { mapValue: { fields: slotFields } };
              }),
            },
          },
        },
      },
    };
  }
  const weeklyFields: Record<string, RestField> = {
    days: {
      arrayValue: {
        values: slots.weekly.days.map((day) => ({ stringValue: day })),
      },
    },
  };
  if (slots.weekly.startTime) {
    weeklyFields.startTime = { stringValue: slots.weekly.startTime };
  }
  if (slots.weekly.endTime) {
    weeklyFields.endTime = { stringValue: slots.weekly.endTime };
  }
  if (slots.weekly.capacity != null) {
    weeklyFields.capacity = {
      integerValue: String(Math.trunc(slots.weekly.capacity)),
    };
  }
  return {
    mapValue: {
      fields: {
        mode: { stringValue: "weekly" },
        weekly: { mapValue: { fields: weeklyFields } },
      },
    },
  };
}

function restListingValue(listing: StoredShopListing): RestField {
  const fields: Record<string, RestField> = {
    id: { stringValue: listing.id },
    name: { stringValue: listing.name },
    price: { doubleValue: listing.price },
    category: { stringValue: listing.category },
    listingType: { stringValue: listing.listingType },
    status: { stringValue: listing.status },
    stock: { integerValue: String(Math.trunc(listing.stock)) },
  };
  restOptionalString(fields, "imageUrl", listing.imageUrl);
  restOptionalString(fields, "description", listing.description);
  restOptionalString(fields, "subtitle", listing.subtitle);
  restOptionalString(fields, "materials", listing.materials);
  restOptionalString(fields, "madeIn", listing.madeIn);
  restOptionalString(fields, "careNotes", listing.careNotes);
  restOptionalString(fields, "dimensions", listing.dimensions);
  restOptionalString(fields, "fitGuide", listing.fitGuide);
  restOptionalString(fields, "duration", listing.duration);
  restOptionalString(fields, "hirePeriod", listing.hirePeriod);
  restOptionalString(fields, "hirePeriodUnit", listing.hirePeriodUnit);
  restOptionalInt(fields, "minHirePeriods", listing.minHirePeriods);
  restOptionalInt(fields, "maxHirePeriods", listing.maxHirePeriods);
  restOptionalString(fields, "hireTerms", listing.hireTerms);
  restOptionalString(fields, "priceNote", listing.priceNote);
  restOptionalString(fields, "deliveryMode", listing.deliveryMode);
  restOptionalString(fields, "deliveryNote", listing.deliveryNote);
  restOptionalString(fields, "availabilityNote", listing.availabilityNote);
  restOptionalString(fields, "whatsIncluded", listing.whatsIncluded);
  restOptionalString(fields, "requirements", listing.requirements);
  restOptionalString(fields, "groupSize", listing.groupSize);
  restOptionalDouble(fields, "depositAmount", listing.depositAmount);
  restOptionalString(fields, "pickupDelivery", listing.pickupDelivery);
  restOptionalString(fields, "condition", listing.condition);
  restOptionalString(fields, "vehicleMake", listing.vehicleMake);
  restOptionalString(fields, "vehicleModel", listing.vehicleModel);
  restOptionalString(fields, "vehicleYear", listing.vehicleYear);
  restOptionalString(fields, "oemNote", listing.oemNote);
  if (listing.bookableSlots) {
    fields.bookableSlots = restBookableSlotsValue(listing.bookableSlots);
  }
  if (listing.ecoScore != null) {
    fields.ecoScore = { integerValue: String(Math.trunc(listing.ecoScore)) };
  }
  if (listing.tags?.length) {
    fields.tags = {
      arrayValue: {
        values: listing.tags.map((tag) => ({ stringValue: tag })),
      },
    };
  }
  if (listing.liveEmailSentAt) {
    fields.liveEmailSentAt = { stringValue: listing.liveEmailSentAt };
  }
  return { mapValue: { fields } };
}

export type UpsertShopListingResult = {
  application: StoredShopApplication | null;
  listing: StoredShopListing | null;
  backend: "admin" | "rest" | "none";
  error?: ShopApplicationSaveError;
};

/**
 * Durable seller listing write onto shopApplications/{id}.listings.
 * Prefer Admin SDK; REST+ID token fallback for hosts without a service account.
 *
 * Write footprint (REST-compat): PATCH updateMask=listings only — never touches
 * uid/slug/status/email stamps. Nested listing maps use the minimal field set
 * the Admin UI + marketplace need. Older deployed rules without a listings
 * update clause still deny this write; Admin SDK or deploy:rules is required.
 */
export async function upsertStoredShopListing(
  applicationId: string,
  listingInput: ShopListingInput,
  auth?: ShopApplicationAuth | null,
  opts?: { requireApprovedShop?: boolean; verifyReadAfterWrite?: boolean }
): Promise<UpsertShopListingResult> {
  const requireApproved = opts?.requireApprovedShop !== false;
  const verifyRead = opts?.verifyReadAfterWrite === true;
  // Seller path never accepts client-supplied liveEmailSentAt (admin stamp only).
  const normalized = normalizeStoredShopListing({
    ...listingInput,
    liveEmailSentAt: undefined,
  });
  if (!normalized) {
    return {
      application: null,
      listing: null,
      backend: "none",
      error: invalidInputError("Listing id and name are required."),
    };
  }
  if (!normalized.ok) {
    return {
      application: null,
      listing: null,
      backend: "none",
      error: invalidInputError(normalized.error),
    };
  }
  const listing = normalized.listing;

  const existing =
    (await findStoredShopApplication({ id: applicationId }, auth)) ??
    (await readStoredShopApplication(
      cleanApplicationId(applicationId),
      auth
    ));
  if (!existing) {
    return {
      application: null,
      listing: null,
      backend: "none",
      error: enrichSaveError(
        {
          code: "invalid_input",
          reason: "invalid_input",
          message:
            "No approved shop application was found for this account. Finish seller approval first.",
        },
        { docId: cleanApplicationId(applicationId), auth }
      ),
    };
  }
  if (requireApproved && existing.status !== "approved") {
    return {
      application: existing,
      listing: null,
      backend: "none",
      error: invalidInputError(
        "Your shop must be approved before you can submit listings for review."
      ),
    };
  }

  // New rows are always pending for Admin; keep prior review decision on edit.
  const prior = existing.listings.find((row) => row.id === listing.id);
  const enforced: StoredShopListing = {
    // Normalized listing is the source of truth for type-specific details
    // (hidden fields already stripped). Keep photo/copy when client omits them.
    ...listing,
    status:
      prior?.status === "approved" || prior?.status === "rejected"
        ? prior.status
        : "pending",
    imageUrl: listing.imageUrl || prior?.imageUrl,
    description: listing.description || prior?.description,
    subtitle: listing.subtitle || prior?.subtitle,
    tags: listing.tags?.length ? listing.tags : prior?.tags,
    ecoScore: listing.ecoScore ?? prior?.ecoScore,
    // Preserve prior live-email dedupe only — never invent from seller input.
    ...(prior?.liveEmailSentAt
      ? { liveEmailSentAt: prior.liveEmailSentAt }
      : {}),
  };

  const listings = mergeListingIntoRows(existing.listings, enforced);
  const nextApplication: StoredShopApplication = { ...existing, listings };
  const cfgError = firestoreConfigError(auth);
  if (cfgError && !getAdminFirestore() && !buildRestEndpoints(auth)) {
    return {
      application: null,
      listing: null,
      backend: "none",
      error: enrichSaveError(
        {
          ...cfgError,
          message: `${cfgError.message} ${LISTING_RULES_REMEDIATION}`,
        },
        { docId: existing.id, auth }
      ),
    };
  }

  const expectImage = Boolean(enforced.imageUrl?.trim());
  const confirmListingVisible = async (
    backend: "admin" | "rest"
  ): Promise<UpsertShopListingResult | null> => {
    if (!verifyRead) return null;
    const refreshed = await readStoredShopApplication(existing.id, auth);
    const found = refreshed?.listings.find((row) => row.id === enforced.id);
    if (found && (!expectImage || found.imageUrl?.trim())) {
      return {
        application: refreshed,
        listing: found,
        backend,
      };
    }
    console.error("[seller-listing] upsert verify failed", {
      applicationId: existing.id,
      listingId: enforced.id,
      backend,
      listingsCount: refreshed?.listings.length ?? 0,
      expectedImage: expectImage,
      foundImage: Boolean(found?.imageUrl?.trim()),
    });
    return {
      application: null,
      listing: null,
      backend,
      error: enrichSaveError(
        {
          code: "write_failed",
          reason: "write_failed",
          message: expectImage
            ? `Listing photo did not stick in Firestore (read-after-write missed imageUrl). Re-upload a smaller photo, or check FIREBASE_SERVICE_ACCOUNT / deploy:rules. ${LISTING_RULES_REMEDIATION}`
            : `Listing write did not stick in Firestore (read-after-write missed the row). ${LISTING_RULES_REMEDIATION}`,
        },
        { docId: existing.id, auth, backend }
      ),
    };
  };

  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      // Field-scoped update — listings only (same footprint as REST mask).
      await adminDb
        .collection(SHOP_APPLICATIONS_COLLECTION)
        .doc(existing.id)
        .update({ listings });
      console.info("[seller-listing] upsert succeeded", {
        applicationId: existing.id,
        listingId: enforced.id,
        status: enforced.status,
        backend: "admin",
        imageChars: enforced.imageUrl?.length ?? 0,
      });
      const verified = await confirmListingVisible("admin");
      if (verified) return verified;
      return {
        application: nextApplication,
        listing: enforced,
        backend: "admin",
      };
    } catch (err) {
      const error = classifyAdminSdkError(err, {
        operation: "update",
        docId: existing.id,
      });
      console.error("[seller-listing] admin upsert failed", error.detail);
      if (
        !(
          (error.reason === "service_account_denied" ||
            error.reason === "service_account_invalid") &&
          hasRestAuth(auth)
        )
      ) {
        return {
          application: null,
          listing: null,
          backend: "admin",
          error: {
            ...error,
            message:
              error.reason === "service_account_denied" ||
              error.reason === "service_account_invalid"
                ? `${error.message} ${LISTING_RULES_REMEDIATION}`
                : error.message,
          },
        };
      }
    }
  }

  const endpoints = buildRestEndpoints(auth);
  if (!endpoints) {
    return {
      application: null,
      listing: null,
      backend: "none",
      error: enrichSaveError(
        configError(
          `Firestore is not configured for listing writes. ${LISTING_RULES_REMEDIATION}`
        ),
        { docId: existing.id, auth }
      ),
    };
  }

  // Minimal REST write: updateMask=listings only (compatible with current rules
  // owner/admin clauses; still denied by pre-#24 rulesets that lack them).
  const url = restPatchUrl(endpoints.collection, existing.id, ["listings"]);
  const res = await fetch(url, {
    method: "PATCH",
    headers: restHeaders(auth),
    body: JSON.stringify({
      fields: {
        listings: {
          arrayValue: {
            values: listings.map(restListingValue),
          },
        },
      },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 2000);
    const error = classifyFirestoreRestError(res.status, detail, {
      hadAuth: hasRestAuth(auth),
      operation: "listing",
      affectedField: "listings",
      docId: existing.id,
      auth,
    });
    console.error(
      `[seller-listing] upsert failed reason=${error.reason} field=listings`,
      res.status,
      detail
    );
    return {
      application: null,
      listing: null,
      backend: "rest",
      error,
    };
  }
  console.info("[seller-listing] upsert succeeded", {
    applicationId: existing.id,
    listingId: enforced.id,
    status: enforced.status,
    backend: "rest",
    imageChars: enforced.imageUrl?.length ?? 0,
  });
  const verified = await confirmListingVisible("rest");
  if (verified) return verified;
  return {
    application: nextApplication,
    listing: enforced,
    backend: "rest",
  };
}

export type SetShopListingStatusResult = {
  application: StoredShopApplication | null;
  listing: StoredShopListing | null;
  backend: "admin" | "rest" | "none";
  error?: ShopApplicationSaveError;
};

/** Admin approve/reject a listing stored on the shop application document. */
export async function setStoredShopListingStatus(
  applicationId: string,
  listingId: string,
  status: StoredShopListing["status"],
  auth?: ShopApplicationAuth | null,
  opts?: { verifyReadAfterWrite?: boolean }
): Promise<SetShopListingStatusResult> {
  const cleanListingId = listingId.trim();
  const verifyRead = opts?.verifyReadAfterWrite !== false;
  if (!cleanListingId) {
    return {
      application: null,
      listing: null,
      backend: "none",
      error: invalidInputError("Missing listing id."),
    };
  }
  if (status !== "pending" && status !== "approved" && status !== "rejected") {
    return {
      application: null,
      listing: null,
      backend: "none",
      error: invalidInputError("Invalid listing status."),
    };
  }

  const existing =
    (await findStoredShopApplication({ id: applicationId }, auth)) ??
    (await readStoredShopApplication(
      cleanApplicationId(applicationId),
      auth
    ));
  if (!existing) {
    return {
      application: null,
      listing: null,
      backend: "none",
      error: enrichSaveError(
        {
          code: "invalid_input",
          reason: "invalid_input",
          message: "Shop application was not found.",
        },
        { docId: cleanApplicationId(applicationId), auth }
      ),
    };
  }

  const index = existing.listings.findIndex((row) => row.id === cleanListingId);
  if (index < 0) {
    return {
      application: existing,
      listing: null,
      backend: "none",
      error: invalidInputError("Listing was not found on this shop."),
    };
  }

  const listing: StoredShopListing = {
    ...existing.listings[index],
    status,
  };
  const listings = existing.listings.slice();
  listings[index] = listing;
  const nextApplication: StoredShopApplication = { ...existing, listings };

  const confirmStatusVisible = async (
    backend: "admin" | "rest"
  ): Promise<SetShopListingStatusResult | null> => {
    if (!verifyRead) return null;
    const refreshed = await readStoredShopApplication(existing.id, auth);
    const found = refreshed?.listings.find((row) => row.id === listing.id);
    if (found?.status === status) {
      return {
        application: refreshed,
        listing: found,
        backend,
      };
    }
    console.error("[seller-listing] status verify failed", {
      applicationId: existing.id,
      listingId: listing.id,
      expected: status,
      actual: found?.status ?? null,
      backend,
    });
    return {
      application: null,
      listing: null,
      backend,
      error: enrichSaveError(
        {
          code: "write_failed",
          reason: "write_failed",
          message:
            "Listing status write did not stick in Firestore (read-after-write missed the update). Check FIREBASE_SERVICE_ACCOUNT and deploy:rules.",
        },
        { docId: existing.id, auth, backend }
      ),
    };
  };

  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      await adminDb
        .collection(SHOP_APPLICATIONS_COLLECTION)
        .doc(existing.id)
        .update({ listings });
      console.info("[seller-listing] status update succeeded", {
        applicationId: existing.id,
        listingId: listing.id,
        status,
        backend: "admin",
      });
      const verified = await confirmStatusVisible("admin");
      if (verified) return verified;
      return {
        application: nextApplication,
        listing,
        backend: "admin",
      };
    } catch (err) {
      const error = classifyAdminSdkError(err, {
        operation: "update",
        docId: existing.id,
      });
      console.error("[seller-listing] admin status update failed", error.detail);
      if (
        !(
          (error.reason === "service_account_denied" ||
            error.reason === "service_account_invalid") &&
          hasRestAuth(auth)
        )
      ) {
        return {
          application: null,
          listing: null,
          backend: "admin",
          error,
        };
      }
    }
  }

  const endpoints = buildRestEndpoints(auth);
  if (!endpoints) {
    return {
      application: null,
      listing: null,
      backend: "none",
      error: enrichSaveError(
        configError(
          "Firestore is not configured. Set FIREBASE_SERVICE_ACCOUNT (preferred)."
        ),
        { docId: existing.id, auth }
      ),
    };
  }

  const url = restPatchUrl(endpoints.collection, existing.id, ["listings"]);
  const res = await fetch(url, {
    method: "PATCH",
    headers: restHeaders(auth),
    body: JSON.stringify({
      fields: {
        listings: {
          arrayValue: {
            values: listings.map(restListingValue),
          },
        },
      },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 2000);
    const error = classifyFirestoreRestError(res.status, detail, {
      hadAuth: hasRestAuth(auth),
      operation: "listing_status",
      affectedField: "listings",
      docId: existing.id,
      auth,
    });
    console.error(
      `[seller-listing] status update failed reason=${error.reason} field=listings`,
      res.status,
      detail
    );
    return {
      application: null,
      listing: null,
      backend: "rest",
      error,
    };
  }
  console.info("[seller-listing] status update succeeded", {
    applicationId: existing.id,
    listingId: listing.id,
    status,
    backend: "rest",
  });
  const verified = await confirmStatusVisible("rest");
  if (verified) return verified;
  return {
    application: nextApplication,
    listing,
    backend: "rest",
  };
}

/**
 * Admin/seller image repair: replace hero imageUrl on an existing listing
 * without changing status or clearing liveEmailSentAt (no re-approval / no
 * live email).
 */
export async function updateStoredShopListingImage(
  applicationId: string,
  listingId: string,
  imageUrlRaw: string,
  auth?: ShopApplicationAuth | null
): Promise<UpsertShopListingResult> {
  const imageResult = normalizeListingImageUrlDetailed(imageUrlRaw);
  if (!imageResult.ok) {
    return {
      application: null,
      listing: null,
      backend: "none",
      error: invalidInputError(imageResult.error),
    };
  }
  if (!imageResult.imageUrl) {
    return {
      application: null,
      listing: null,
      backend: "none",
      error: invalidInputError("Listing photo is required."),
    };
  }

  const existing =
    (await findStoredShopApplication({ id: applicationId }, auth)) ??
    (await readStoredShopApplication(
      cleanApplicationId(applicationId),
      auth
    ));
  if (!existing) {
    return {
      application: null,
      listing: null,
      backend: "none",
      error: enrichSaveError(
        {
          code: "invalid_input",
          reason: "invalid_input",
          message: "Shop application was not found.",
        },
        { docId: cleanApplicationId(applicationId), auth }
      ),
    };
  }

  const index = existing.listings.findIndex(
    (row) => row.id === listingId.trim()
  );
  if (index < 0) {
    return {
      application: existing,
      listing: null,
      backend: "none",
      error: invalidInputError("Listing was not found on this shop."),
    };
  }

  const listing: StoredShopListing = {
    ...existing.listings[index],
    imageUrl: imageResult.imageUrl,
  };
  const listings = existing.listings.slice();
  listings[index] = listing;
  const nextApplication: StoredShopApplication = { ...existing, listings };

  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      await adminDb
        .collection(SHOP_APPLICATIONS_COLLECTION)
        .doc(existing.id)
        .update({ listings });
      console.info("[seller-listing] image update succeeded", {
        applicationId: existing.id,
        listingId: listing.id,
        status: listing.status,
        backend: "admin",
        imageChars: listing.imageUrl?.length ?? 0,
      });
      return {
        application: nextApplication,
        listing,
        backend: "admin",
      };
    } catch (err) {
      const error = classifyAdminSdkError(err, {
        operation: "update",
        docId: existing.id,
      });
      console.error("[seller-listing] admin image update failed", error.detail);
      if (
        !(
          (error.reason === "service_account_denied" ||
            error.reason === "service_account_invalid") &&
          hasRestAuth(auth)
        )
      ) {
        return {
          application: null,
          listing: null,
          backend: "admin",
          error,
        };
      }
    }
  }

  const endpoints = buildRestEndpoints(auth);
  if (!endpoints) {
    return {
      application: null,
      listing: null,
      backend: "none",
      error: enrichSaveError(
        configError(
          `Firestore is not configured for listing image writes. ${LISTING_RULES_REMEDIATION}`
        ),
        { docId: existing.id, auth }
      ),
    };
  }

  const url = restPatchUrl(endpoints.collection, existing.id, ["listings"]);
  const res = await fetch(url, {
    method: "PATCH",
    headers: restHeaders(auth),
    body: JSON.stringify({
      fields: {
        listings: {
          arrayValue: {
            values: listings.map(restListingValue),
          },
        },
      },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 2000);
    const error = classifyFirestoreRestError(res.status, detail, {
      hadAuth: hasRestAuth(auth),
      operation: "listing",
      affectedField: "listings",
      docId: existing.id,
      auth,
    });
    console.error(
      `[seller-listing] image update failed reason=${error.reason} field=listings`,
      res.status,
      detail
    );
    return {
      application: null,
      listing: null,
      backend: "rest",
      error,
    };
  }
  console.info("[seller-listing] image update succeeded", {
    applicationId: existing.id,
    listingId: listing.id,
    status: listing.status,
    backend: "rest",
    imageChars: listing.imageUrl?.length ?? 0,
  });
  return {
    application: nextApplication,
    listing,
    backend: "rest",
  };
}

/**
 * Best-effort recovery: copy a real imageUrl from Firestore `products/{id}`
 * onto approved shopApplications listings that still lack a durable photo.
 * No-op when Admin SDK is unavailable or the catalog row has no usable image.
 */
export async function recoverMissingListingImagesFromCatalog(
  applications: StoredShopApplication[]
): Promise<{
  recovered: number;
  checked: number;
  applications: StoredShopApplication[];
}> {
  const adminDb = getAdminFirestore();
  if (!adminDb) {
    return { recovered: 0, checked: 0, applications };
  }

  let recovered = 0;
  let checked = 0;
  const nextApps: StoredShopApplication[] = [];

  for (const application of applications) {
    if (application.status !== "approved" || application.listings.length === 0) {
      nextApps.push(application);
      continue;
    }
    let changed = false;
    const listings = application.listings.slice();
    for (let i = 0; i < listings.length; i += 1) {
      const listing = listings[i];
      if (listing.status !== "approved") continue;
      if (listing.imageUrl?.trim()) continue;
      checked += 1;
      try {
        const snap = await adminDb.collection("products").doc(listing.id).get();
        if (!snap.exists) continue;
        const data = snap.data() as Record<string, unknown> | undefined;
        const imageResult = normalizeListingImageUrlDetailed(data?.imageUrl);
        if (!imageResult.ok || !imageResult.imageUrl) continue;
        if (
          imageResult.imageUrl === "/shop/cover-grove.svg" ||
          imageResult.imageUrl.endsWith(".svg")
        ) {
          continue;
        }
        listings[i] = { ...listing, imageUrl: imageResult.imageUrl };
        changed = true;
        recovered += 1;
      } catch (err) {
        console.warn(
          "[seller-listing] catalog image recovery failed",
          listing.id,
          err instanceof Error ? err.message : err
        );
      }
    }
    if (changed) {
      try {
        await adminDb
          .collection(SHOP_APPLICATIONS_COLLECTION)
          .doc(application.id)
          .update({ listings });
        nextApps.push({ ...application, listings });
      } catch (err) {
        console.warn(
          "[seller-listing] catalog image persist failed",
          application.id,
          err instanceof Error ? err.message : err
        );
        nextApps.push(application);
      }
    } else {
      nextApps.push(application);
    }
  }

  if (recovered > 0) {
    console.info("[seller-listing] recovered images from products catalog", {
      recovered,
      checked,
    });
  }
  return { recovered, checked, applications: nextApps };
}

/** Stamp live-email dedupe on one listing after a successful Resend send. */
export async function markListingLiveEmailSent(
  applicationId: string,
  listingId: string,
  auth?: ShopApplicationAuth | null
): Promise<boolean> {
  const cleanListingId = listingId.trim();
  if (!cleanListingId) return false;
  const existing =
    (await findStoredShopApplication({ id: applicationId }, auth)) ??
    (await readStoredShopApplication(
      cleanApplicationId(applicationId),
      auth
    ));
  if (!existing) return false;
  const index = existing.listings.findIndex((row) => row.id === cleanListingId);
  if (index < 0) return false;
  if (existing.listings[index].liveEmailSentAt) return true;

  const stamped = new Date().toISOString();
  const listing: StoredShopListing = {
    ...existing.listings[index],
    liveEmailSentAt: stamped,
  };
  const listings = existing.listings.slice();
  listings[index] = listing;

  const adminDb = getAdminFirestore();
  if (adminDb) {
    try {
      await adminDb
        .collection(SHOP_APPLICATIONS_COLLECTION)
        .doc(existing.id)
        .update({ listings });
      return true;
    } catch (err) {
      console.warn("[seller-listing] mark live email (admin) failed", err);
      if (!hasRestAuth(auth)) return false;
    }
  }

  const endpoints = buildRestEndpoints(auth);
  if (!endpoints) return false;
  const url = restPatchUrl(endpoints.collection, existing.id, ["listings"]);
  const res = await fetch(url, {
    method: "PATCH",
    headers: restHeaders(auth),
    body: JSON.stringify({
      fields: {
        listings: {
          arrayValue: {
            values: listings.map(restListingValue),
          },
        },
      },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 500);
    console.warn("[seller-listing] mark live email failed", res.status, detail);
    return false;
  }
  return true;
}

export type ListingsWriteProbeResult = {
  attempted: boolean;
  allowed: boolean | null;
  adminSdkConfigured: boolean;
  adminSdkInitOk: boolean;
  credentialPath: ShopApplicationCredentialPath;
  applicationId: string | null;
  applicationStatus: string | null;
  deniedField: string | null;
  deniedClause: string | null;
  rulesLikelyStale: boolean | null;
  missingServiceAccount: boolean;
  detail: string | null;
  remediation: string;
};

/**
 * Diagnostics probe: can this host write shopApplications.listings?
 * Prefer Admin SDK (bypasses rules). REST path does a no-op listings PATCH on
 * an approved owner doc when available — denial ⇒ stale rules missing the
 * owner/admin listings update clause (pre-#24).
 */
export async function probeListingsWriteAccess(
  application: StoredShopApplication | null,
  auth?: ShopApplicationAuth | null
): Promise<ListingsWriteProbeResult> {
  const adminConfigured = isFirebaseAdminConfigured();
  const adminDb = getAdminFirestore();
  const remediation = LISTING_RULES_REMEDIATION;
  const base: ListingsWriteProbeResult = {
    attempted: false,
    allowed: null,
    adminSdkConfigured: adminConfigured,
    adminSdkInitOk: Boolean(adminDb),
    credentialPath: credentialPathFor(auth, adminDb ? "admin" : "rest"),
    applicationId: application?.id ?? null,
    applicationStatus: application?.status ?? null,
    deniedField: null,
    deniedClause: null,
    rulesLikelyStale: null,
    missingServiceAccount: !adminConfigured || !adminDb,
    detail: null,
    remediation,
  };

  if (adminDb) {
    return {
      ...base,
      attempted: true,
      allowed: true,
      rulesLikelyStale: false,
      missingServiceAccount: false,
      detail:
        "Admin SDK initialised — listing writes bypass security rules (FIREBASE_SERVICE_ACCOUNT ok).",
    };
  }

  if (!application) {
    return {
      ...base,
      detail:
        "No shopApplications doc for this account — cannot dry-run listings update. Finish Become a seller (and Admin approve) first, or set FIREBASE_SERVICE_ACCOUNT.",
      rulesLikelyStale: null,
    };
  }

  if (application.status !== "approved") {
    return {
      ...base,
      detail: `Shop application status is "${application.status}" — owner listings updates require status approved (even with current rules). Set FIREBASE_SERVICE_ACCOUNT to bypass rules, or approve the shop then re-check.`,
      rulesLikelyStale: null,
    };
  }

  const endpoints = buildRestEndpoints(auth);
  if (!endpoints || !hasRestAuth(auth)) {
    return {
      ...base,
      detail:
        "REST listing probe needs a signed-in ID token (and project id). Set FIREBASE_SERVICE_ACCOUNT for the preferred path.",
    };
  }

  // No-op PATCH of the current listings array — exercises the same field mask
  // as upsertStoredShopListing without inventing durable rows.
  base.attempted = true;
  const url = restPatchUrl(endpoints.collection, application.id, ["listings"]);
  try {
    const res = await fetch(url, {
      method: "PATCH",
      headers: restHeaders(auth),
      body: JSON.stringify({
        fields: {
          listings: {
            arrayValue: {
              values: application.listings.map(restListingValue),
            },
          },
        },
      }),
      cache: "no-store",
    });
    if (res.ok) {
      return {
        ...base,
        allowed: true,
        rulesLikelyStale: false,
        detail:
          "REST owner listings update allowed — deployed rules include the listings clause (or equivalent).",
      };
    }
    const detail = (await res.text()).slice(0, 800);
    const classified = classifyFirestoreRestError(res.status, detail, {
      hadAuth: true,
      operation: "listing",
      affectedField: "listings",
      docId: application.id,
      auth,
    });
    const stale =
      classified.reason === "rules_denied" ||
      classified.denialPath === "rules";
    return {
      ...base,
      allowed: false,
      deniedField: "listings",
      deniedClause: stale
        ? "shopApplications/{id} allow update: owner/admin affectedKeys().hasOnly(['listings']) — missing on deployed (stale/pre-#24) ruleset"
        : `listing update denied (${classified.reason})`,
      rulesLikelyStale: stale,
      detail: `${res.status} ${classified.reason}: ${classified.message}`,
    };
  } catch (err) {
    return {
      ...base,
      allowed: false,
      detail:
        err instanceof Error
          ? err.message.slice(0, 500)
          : "listings_dry_run_failed",
    };
  }
}

