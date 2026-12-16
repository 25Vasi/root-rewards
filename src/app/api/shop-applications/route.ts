import { NextResponse } from "next/server";

import { isAdminUser } from "@/lib/admin";
import { PRIVATE_NO_STORE_HEADERS } from "@/lib/fresh-fetch";
import {
  getAppUrlForEmail,
  isEmailConfigured,
} from "@/lib/email/config";
import {
  PRODUCT_LIVE_TEMPLATE,
  SELLER_APPLICATION_TEMPLATE,
  SELLER_APPROVED_TEMPLATE,
} from "@/lib/email/kinds";
import {
  shouldNotifyAdminOfApplication,
  shouldNotifyAdminOfListing,
} from "@/lib/email/admin-review";
import {
  sendAdminListingReviewNotification,
  sendAdminSellerApplicationNotification,
  sendProductLiveEmail,
  sendSellerApplicationReceivedEmail,
  sendSellerApprovedEmail,
  type AdminNotificationResult,
} from "@/lib/email/messages";
import { verifyFirebaseIdToken } from "@/lib/firebase/admin";
import { buildProductLiveListingUrl } from "@/lib/product-live-url";
import {
  SHOP_APPLICATIONS_COLLECTION,
  SHOP_APPLICATIONS_PROJECT_ID,
  shopApplicationDocPath,
} from "@/lib/shop-applications-constants";
import {
  approveStoredShopApplication,
  cancelStoredShopApplication,
  createStoredShopApplicationDetailed,
  findStoredShopApplication,
  listStoredShopApplicationsDetailed,
  markListingLiveEmailSent,
  markSellerApprovalEmailSent,
  markSellerReceivedEmailSent,
  setStoredShopListingStatus,
  syncStoredApplicantEmail,
  shopApplicationErrorHint,
  updateStoredShopListingImage,
  upsertStoredShopListing,
  type ShopApplicationAuth,
  type ShopApplicationSaveError,
  type StoredShopListing,
} from "@/lib/shop-applications-server";
import { firebaseConfig } from "@/lib/firebase/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const noStore = PRIVATE_NO_STORE_HEADERS;

function resolvedProjectId(): string | null {
  return firebaseConfig.projectId?.trim() || SHOP_APPLICATIONS_PROJECT_ID || null;
}

function errorJsonFields(error?: ShopApplicationSaveError | null) {
  if (!error) return {};
  const projectId = error.projectId ?? resolvedProjectId();
  const path =
    error.path ||
    (error.docId ? shopApplicationDocPath(error.docId) : null);
  return {
    code: error.code,
    reason: error.reason,
    projectId,
    collection: error.collection ?? SHOP_APPLICATIONS_COLLECTION,
    docId: error.docId ?? null,
    path,
    credentialPath: error.credentialPath ?? null,
    denialPath: error.denialPath ?? null,
    httpStatus: error.httpStatus ?? null,
    googleStatus: error.googleStatus ?? null,
    googleMessage: error.googleMessage ?? null,
    hint: shopApplicationErrorHint({
      reason: error.reason,
      path,
      docId: error.docId,
      projectId,
      collection: error.collection,
      operation: error.operation,
    }),
  };
}

function logSellerApplication(
  event:
    | "attempt"
    | "succeeded"
    | "failed"
    | "cancel attempt"
    | "cancel succeeded"
    | "cancel failed"
    | "listing attempt"
    | "listing succeeded"
    | "listing failed"
    | "listing status attempt"
    | "listing status succeeded"
    | "listing status failed",
  meta: Record<string, unknown>
) {
  const listingEvent =
    event.startsWith("listing") &&
    (event.endsWith("failed") || event.includes("failed"));
  if (event === "failed" || event === "cancel failed" || listingEvent) {
    const reason =
      typeof meta.reason === "string"
        ? meta.reason
        : typeof meta.code === "string"
          ? meta.code
          : "unknown";
    const label = event.startsWith("listing")
      ? `[seller-listing] ${event.replace(/^listing /, "")}`
      : `[seller-application] save failed reason=${reason}`;
    console.info(label, {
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
      ...meta,
    });
    return;
  }
  const prefix = event.startsWith("listing")
    ? "[seller-listing]"
    : "[seller-application]";
  console.info(`${prefix} ${event.replace(/^listing /, "")}`, meta);
}

function parseListingBody(
  raw: Record<string, unknown>
): StoredShopListing | null {
  const listingRaw =
    raw.listing && typeof raw.listing === "object"
      ? (raw.listing as Record<string, unknown>)
      : raw;
  const id = typeof listingRaw.id === "string" ? listingRaw.id.trim() : "";
  const name = typeof listingRaw.name === "string" ? listingRaw.name.trim() : "";
  if (!id || !name) return null;
  const tags = Array.isArray(listingRaw.tags)
    ? listingRaw.tags
        .filter((t): t is string => typeof t === "string")
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 12)
    : undefined;
  const ecoRaw = Number(listingRaw.ecoScore);
  return {
    id,
    name,
    price:
      typeof listingRaw.price === "number"
        ? listingRaw.price
        : Number(listingRaw.price) || 0,
    category:
      typeof listingRaw.category === "string" ? listingRaw.category : "Apparel",
    listingType:
      listingRaw.listingType === "service" || listingRaw.listingType === "rental"
        ? listingRaw.listingType
        : "product",
    status:
      listingRaw.status === "approved" || listingRaw.status === "rejected"
        ? listingRaw.status
        : "pending",
    stock: Math.max(0, Math.round(Number(listingRaw.stock) || 0)),
    ...(typeof listingRaw.imageUrl === "string" && listingRaw.imageUrl.trim()
      ? { imageUrl: listingRaw.imageUrl.trim() }
      : {}),
    ...(typeof listingRaw.description === "string" &&
    listingRaw.description.trim()
      ? { description: listingRaw.description.trim() }
      : {}),
    ...(typeof listingRaw.subtitle === "string" && listingRaw.subtitle.trim()
      ? { subtitle: listingRaw.subtitle.trim() }
      : {}),
    ...(typeof listingRaw.materials === "string" && listingRaw.materials.trim()
      ? { materials: listingRaw.materials.trim() }
      : {}),
    ...(tags?.length ? { tags } : {}),
    ...(Number.isFinite(ecoRaw) && ecoRaw > 0
      ? { ecoScore: Math.min(100, Math.max(0, Math.round(ecoRaw))) }
      : {}),
    ...(typeof listingRaw.madeIn === "string" && listingRaw.madeIn.trim()
      ? { madeIn: listingRaw.madeIn.trim() }
      : {}),
  };
}

/** Admin alerts must never fail or slow a seller's save beyond one send attempt. */
async function notifyAdminSafely(
  send: () => Promise<AdminNotificationResult>
): Promise<boolean> {
  try {
    const result = await send();
    return result.ok && !("skipped" in result);
  } catch (err) {
    console.warn(
      "[email] admin-review failed",
      err instanceof Error ? err.message : err
    );
    return false;
  }
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization")?.trim() || "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  return token || null;
}

function cleanId(id: string): string {
  return id
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 128);
}

function authFromToken(token: string | null): ShopApplicationAuth | null {
  return token ? { idToken: token } : null;
}

export async function GET(request: Request) {
  const token = bearerToken(request);
  const auth = authFromToken(token);
  try {
    const result = await listStoredShopApplicationsDetailed(auth);
    if (result.error && result.applications.length === 0) {
      return NextResponse.json(
        {
          applications: [],
          error: result.error.message,
          code: result.error.code,
          reason: result.error.reason,
          backend: result.backend,
        },
        { status: 503, headers: noStore }
      );
    }
    return NextResponse.json(
      {
        applications: result.applications,
        backend: result.backend,
        ...(result.error
          ? {
              error: result.error.message,
              code: result.error.code,
              reason: result.error.reason,
            }
          : {}),
      },
      { headers: noStore }
    );
  } catch (err) {
    const detail = err instanceof Error ? err.message : "list_failed";
    console.error("[shop-applications] GET failed", detail);
    return NextResponse.json(
      {
        applications: [],
        error: "Could not load shop applications.",
        detail,
      },
      { status: 503, headers: noStore }
    );
  }
}

export async function POST(request: Request) {
  const token = bearerToken(request);
  if (!token) {
    logSellerApplication("failed", {
      uid: null,
      email: null,
      reason: "missing_auth",
    });
    return NextResponse.json(
      {
        error: "Sign in required to submit a seller application.",
        code: "permission_denied",
        reason: "missing_auth",
      },
      { status: 401, headers: noStore }
    );
  }

  const verified = await verifyFirebaseIdToken(token);
  if (!verified) {
    logSellerApplication("failed", {
      uid: null,
      email: null,
      reason: "missing_auth",
    });
    return NextResponse.json(
      {
        error: "Sign in required to submit a seller application.",
        code: "permission_denied",
        reason: "missing_auth",
      },
      { status: 401, headers: noStore }
    );
  }

  const auth = authFromToken(token);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: noStore }
    );
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: "Missing application." },
      { status: 400, headers: noStore }
    );
  }
  const raw = body as Record<string, unknown>;
  const action =
    typeof raw.action === "string" ? raw.action.trim().toLowerCase() : "";
  // Durable Seller Hub listing submit → shopApplications.listings (Admin review).
  if (action === "upsert-listing" || action === "listing" || raw.listing) {
    const listing = parseListingBody(raw);
    if (!listing?.id || !listing.name) {
      logSellerApplication("listing failed", {
        uid: verified.uid,
        email: verified.email,
        reason: "invalid_input",
      });
      return NextResponse.json(
        { error: "Listing id and name are required." },
        { status: 400, headers: noStore }
      );
    }

    const applicationIdHint =
      typeof raw.applicationId === "string"
        ? raw.applicationId.trim()
        : typeof raw.id === "string"
          ? raw.id.trim()
          : verified.uid;
    const slugHint =
      typeof raw.slug === "string" ? raw.slug.trim() : undefined;
    const emailHint =
      typeof raw.email === "string"
        ? raw.email.trim()
        : verified.email || undefined;

    const resolved = await findStoredShopApplication(
      {
        id: applicationIdHint || verified.uid,
        slug: slugHint || null,
        email: emailHint || null,
      },
      auth
    );
    if (!resolved) {
      logSellerApplication("listing failed", {
        uid: verified.uid,
        email: verified.email,
        reason: "invalid_input",
        detail: "application_not_found",
      });
      return NextResponse.json(
        {
          error:
            "No approved shop application was found for this account. Finish seller approval first.",
          reason: "invalid_input",
        },
        { status: 404, headers: noStore }
      );
    }

    const uidClean = cleanId(verified.uid);
    const verifiedEmail = (verified.email ?? "").trim().toLowerCase();
    const resolvedEmail = resolved.email.trim().toLowerCase();
    const ownsDoc =
      cleanId(resolved.id) === uidClean ||
      (Boolean(resolvedEmail) &&
        Boolean(verifiedEmail) &&
        resolvedEmail === verifiedEmail);
    if (!ownsDoc) {
      logSellerApplication("listing failed", {
        uid: verified.uid,
        email: verified.email,
        reason: "permission_denied",
        applicationId: resolved.id,
      });
      return NextResponse.json(
        {
          error: "You can only submit listings for your own shop.",
          code: "permission_denied",
          reason: "permission_denied",
        },
        { status: 403, headers: noStore }
      );
    }

    // New listings always Pending for Admin review. Seller clients must not
    // self-approve via trusted auto-approve. Edits of already-reviewed rows keep
    // the Admin decision (approved/rejected) so marketplace stays stable.
    const prior = resolved.listings.find((row) => row.id === listing.id);
    const safeStatus =
      prior?.status === "approved" || prior?.status === "rejected"
        ? prior.status
        : "pending";

    logSellerApplication("listing attempt", {
      uid: verified.uid,
      email: verified.email,
      applicationId: resolved.id,
      listingId: listing.id,
      status: safeStatus,
      priorStatus: prior?.status ?? null,
    });

    const save = await upsertStoredShopListing(
      resolved.id,
      {
        id: listing.id,
        name: listing.name,
        price: listing.price,
        category: listing.category,
        listingType: listing.listingType,
        status: safeStatus,
        stock: listing.stock,
        imageUrl: listing.imageUrl,
        description: listing.description,
        subtitle: listing.subtitle,
        materials: listing.materials,
        tags: listing.tags,
        ecoScore: listing.ecoScore,
        madeIn: listing.madeIn,
      },
      auth,
      { requireApprovedShop: true, verifyReadAfterWrite: true }
    );
    if (!save.listing || !save.application) {
      const fields = errorJsonFields(
        save.error
          ? { ...save.error, docId: save.error.docId ?? resolved.id }
          : {
              code: "write_failed",
              reason: "write_failed",
              message: "Could not save the listing for admin review.",
              docId: resolved.id,
            }
      );
      logSellerApplication("listing failed", {
        uid: verified.uid,
        email: verified.email,
        applicationId: resolved.id,
        listingId: listing.id,
        backend: save.backend,
        ...fields,
      });
      const status =
        save.error?.code === "not_configured"
          ? 503
          : save.error?.code === "permission_denied"
            ? 403
            : save.error?.code === "invalid_input"
              ? 400
              : 502;
      return NextResponse.json(
        {
          error:
            save.error?.message ??
            "Could not save the listing for admin review.",
          backend: save.backend,
          ...fields,
        },
        { status, headers: noStore }
      );
    }

    logSellerApplication("listing succeeded", {
      uid: verified.uid,
      email: verified.email,
      applicationId: save.application.id,
      listingId: save.listing.id,
      status: save.listing.status,
      backend: save.backend,
    });

    let adminNotified = false;
    if (
      shouldNotifyAdminOfListing({
        priorExists: Boolean(prior),
        status: save.listing.status,
      })
    ) {
      adminNotified = await notifyAdminSafely(() =>
        sendAdminListingReviewNotification({
          applicationId: save.application!.id,
          shopName: save.application!.shopName,
          sellerEmail: save.application!.email || verified.email || null,
          listingId: save.listing!.id,
          listingName: save.listing!.name,
          listingType: save.listing!.listingType,
          category: save.listing!.category,
          price: save.listing!.price,
          description: save.listing!.description ?? null,
          imageUrl: save.listing!.imageUrl ?? null,
        })
      );
    }

    return NextResponse.json(
      {
        listing: save.listing,
        applicationId: save.application.id,
        backend: save.backend,
        adminNotified,
      },
      { headers: noStore }
    );
  }

  const shopName = typeof raw.shopName === "string" ? raw.shopName.trim() : "";
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  const email = typeof raw.email === "string" ? raw.email.trim() : "";
  if (!shopName || !id) {
    logSellerApplication("failed", {
      uid: id || null,
      email: email || null,
      reason: "missing_application",
    });
    return NextResponse.json(
      { error: "Missing application." },
      { status: 400, headers: noStore }
    );
  }

  const idClean = cleanId(id);
  const uidClean = cleanId(verified.uid);
  const isStudioProduct = idClean.startsWith("studio-product-");
  const ownsDoc = idClean === uidClean;
  const adminOrStudio =
    isAdminUser(verified.email) ||
    (verified.email ?? "").toLowerCase() === "paarolimited@gmail.com";
  if (!ownsDoc && !(isStudioProduct && adminOrStudio)) {
    logSellerApplication("failed", {
      uid: verified.uid,
      email: verified.email,
      reason: "permission_denied",
      detail: "uid_mismatch",
    });
    return NextResponse.json(
      {
        error: "You can only submit a seller application for your own account.",
        code: "permission_denied",
        reason: "permission_denied",
      },
      { status: 403, headers: noStore }
    );
  }

  const sellerType =
    typeof raw.sellerType === "string" ? raw.sellerType : "business";
  const companyName =
    typeof raw.companyName === "string" ? raw.companyName : shopName;
  // Rules require string (optionalNullableString); coerce arrays / nulls.
  const servicesOffered =
    typeof raw.servicesOffered === "string"
      ? raw.servicesOffered
      : Array.isArray(raw.servicesOffered)
        ? raw.servicesOffered
            .map((item) => (typeof item === "string" ? item.trim() : ""))
            .filter(Boolean)
            .join(", ")
        : "";
  const slug = typeof raw.slug === "string" ? raw.slug : undefined;
  const name =
    typeof raw.name === "string" ? raw.name.trim().slice(0, 80) : "";
  const tokenEmail = (verified.email ?? "").trim().toLowerCase();
  const bodyEmail = email.trim().toLowerCase();
  // The person who just applied is the ID token email. A body address is
  // ignored for owner docs so this cannot be copied to admin or a hardcoded inbox.
  const applicantEmail = ownsDoc ? tokenEmail : bodyEmail || tokenEmail;
  if (ownsDoc && bodyEmail && tokenEmail && bodyEmail !== tokenEmail) {
    console.info("[email] seller-application ignored body recipient", {
      to: tokenEmail,
      ignored: bodyEmail,
      kind: "seller_application",
      template: SELLER_APPLICATION_TEMPLATE,
      reason: "body_email_mismatch",
    });
  }

  logSellerApplication("attempt", {
    uid: id,
    email: applicantEmail || null,
    shopName,
    slug: slug || null,
  });

  const save = await createStoredShopApplicationDetailed(
    {
      id,
      shopName,
      sellerType,
      companyName,
      servicesOffered,
      email: applicantEmail,
      slug,
      appliedAt: typeof raw.appliedAt === "string" ? raw.appliedAt : undefined,
    },
    auth
  );
  if (!save.application) {
    const fields = errorJsonFields(
      save.error
        ? { ...save.error, docId: save.error.docId ?? idClean }
        : {
            code: "write_failed",
            reason: "write_failed",
            message: "Could not save the shop application.",
            docId: idClean,
          }
    );
    logSellerApplication("failed", {
      uid: id,
      email: applicantEmail || null,
      shopName,
      backend: save.backend,
      detail: save.error?.detail ?? save.error?.message ?? null,
      ...fields,
    });
    const status =
      save.error?.code === "not_configured"
        ? 503
        : save.error?.code === "permission_denied"
          ? 403
          : save.error?.code === "invalid_input"
            ? 400
            : 502;
    return NextResponse.json(
      {
        error: save.error?.message ?? "Could not save the shop application.",
        backend: save.backend,
        ...fields,
      },
      { status, headers: noStore }
    );
  }

  let saved = save.application;
  if (
    ownsDoc &&
    tokenEmail &&
    saved.email.trim().toLowerCase() !== tokenEmail
  ) {
    const synced = await syncStoredApplicantEmail(saved.id, tokenEmail);
    if (synced) saved = { ...saved, email: tokenEmail };
    console.info("[email] seller-application stored recipient corrected", {
      to: tokenEmail,
      ignored: save.application.email.trim().toLowerCase() || null,
      kind: "seller_application",
      template: SELLER_APPLICATION_TEMPLATE,
      applicationId: saved.id,
      synced,
    });
  }
  logSellerApplication("succeeded", {
    uid: saved.id,
    email: (ownsDoc && tokenEmail ? tokenEmail : saved.email) || null,
    shopName: saved.shopName,
    backend: save.backend,
    existed: Boolean(save.existed),
  });

  // Primary path for application-received email (awaited). Failures do not
  // fail submit. Client may also call /api/email/seller-application as backup.
  // Owner mail goes to the signed-in applicant, never the request body.
  const to =
    ownsDoc && tokenEmail
      ? tokenEmail
      : saved.email.trim().toLowerCase();
  let receivedEmailSent = Boolean(saved.receivedEmailSentAt);
  let receivedEmailId: string | undefined;
  let receivedEmailMode: "live" | "demo" | "skipped" | undefined;
  if (!saved.receivedEmailSentAt && (!to || !to.includes("@"))) {
    console.warn("[email] seller-application failed", {
      to: null,
      kind: "seller_application",
      template: SELLER_APPLICATION_TEMPLATE,
      error: "missing_recipient",
      applicationId: saved.id,
      source: "shop-applications-post",
    });
  } else if (to && !saved.receivedEmailSentAt) {
    console.info("[email] seller-application attempt", {
      to,
      kind: "seller_application",
      template: SELLER_APPLICATION_TEMPLATE,
      applicationId: saved.id,
      source: "shop-applications-post",
    });
    try {
      const mail = await sendSellerApplicationReceivedEmail({
        to,
        name: name || saved.shopName,
        shopName: saved.shopName,
        sellerType: saved.sellerType,
        servicesOffered: saved.servicesOffered || null,
        appliedAt: saved.appliedAt,
      });
      if (mail.ok) {
        receivedEmailSent = true;
        receivedEmailId = mail.id;
        receivedEmailMode = mail.mode;
        await markSellerReceivedEmailSent(saved.id, auth).catch((err) => {
          console.warn("[email] seller-application mark-sent failed", err);
        });
        console.info("[email] seller-application succeeded", {
          to,
          template: SELLER_APPLICATION_TEMPLATE,
          mode: mail.mode,
          id: mail.id,
          applicationId: saved.id,
          source: "shop-applications-post",
        });
      } else {
        console.warn("[email] seller-application failed", {
          to,
          template: SELLER_APPLICATION_TEMPLATE,
          error: mail.error,
          applicationId: saved.id,
          source: "shop-applications-post",
        });
      }
    } catch (err) {
      console.warn("[email] seller-application failed", {
        to,
        template: SELLER_APPLICATION_TEMPLATE,
        error: err instanceof Error ? err.message : "send_failed",
        applicationId: saved.id,
        source: "shop-applications-post",
      });
    }
  } else if (saved.receivedEmailSentAt) {
    receivedEmailMode = "skipped";
    console.info("[email] seller-application succeeded", {
      to: to || null,
      template: SELLER_APPLICATION_TEMPLATE,
      skipped: true,
      reason: "already_sent",
      applicationId: saved.id,
      source: "shop-applications-post",
    });
  }

  let adminNotified = false;
  if (
    !isStudioProduct &&
    shouldNotifyAdminOfApplication({
      existed: save.existed,
      status: saved.status,
    })
  ) {
    adminNotified = await notifyAdminSafely(() =>
      sendAdminSellerApplicationNotification({
        applicationId: saved.id,
        shopName: saved.shopName,
        applicantName: name || null,
        applicantEmail: (ownsDoc && tokenEmail ? tokenEmail : saved.email) || null,
        sellerType: saved.sellerType,
        companyName: saved.companyName,
        servicesOffered: saved.servicesOffered || null,
        appliedAt: saved.appliedAt,
      })
    );
  }

  return NextResponse.json(
    {
      application: saved,
      receivedEmailSent,
      receivedEmailId,
      receivedEmailMode,
      adminNotified,
      configured: isEmailConfigured(),
      backend: save.backend,
      existed: Boolean(save.existed),
    },
    { headers: noStore }
  );
}

export async function PATCH(request: Request) {
  const token = bearerToken(request);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: noStore }
    );
  }
  const payload =
    body && typeof body === "object"
      ? (body as Record<string, unknown>)
      : {};

  let adminEmail =
    request.headers.get("x-admin-email")?.trim() ||
    (typeof payload.adminEmail === "string" ? payload.adminEmail.trim() : "") ||
    "";

  // Prefer verified Firebase ID token so Firestore REST can evaluate request.auth.
  const verified = token ? await verifyFirebaseIdToken(token) : null;
  if (verified?.email) {
    adminEmail = verified.email;
  }
  if (!isAdminUser(adminEmail)) {
    return NextResponse.json(
      {
        error: "Forbidden.",
        code: "permission_denied",
        reason: token ? "permission_denied" : "missing_auth",
      },
      { status: 403, headers: noStore }
    );
  }
  if (!token || !verified) {
    return NextResponse.json(
      {
        error: "Sign in required to approve a seller application.",
        code: "permission_denied",
        reason: "missing_auth",
      },
      { status: 401, headers: noStore }
    );
  }

  const auth = authFromToken(token);
  const id = typeof payload.id === "string" ? payload.id.trim() : "";
  const slug = typeof payload.slug === "string" ? payload.slug.trim() : "";
  const emailHint =
    typeof payload.email === "string" ? payload.email.trim() : "";
  const shopNameHint =
    typeof payload.shopName === "string" ? payload.shopName.trim() : "";
  const listingId =
    typeof payload.listingId === "string" ? payload.listingId.trim() : "";
  const listingStatusRaw =
    typeof payload.listingStatus === "string"
      ? payload.listingStatus.trim().toLowerCase()
      : typeof payload.status === "string" && listingId
        ? payload.status.trim().toLowerCase()
        : "";
  const listingStatus =
    listingStatusRaw === "approved" ||
    listingStatusRaw === "rejected" ||
    listingStatusRaw === "pending"
      ? listingStatusRaw
      : null;
  const listingImageUrl =
    typeof payload.imageUrl === "string" ? payload.imageUrl.trim() : "";
  const replaceImageOnly =
    Boolean(listingId) &&
    Boolean(listingImageUrl) &&
    !listingStatus &&
    (payload.action === "replace-listing-image" ||
      payload.replaceImage === true);

  // Admin photo repair: update imageUrl only — keep Live status + liveEmailSentAt.
  if (replaceImageOnly && listingId) {
    if (!id && !slug && !emailHint && !shopNameHint) {
      return NextResponse.json(
        { error: "Missing application." },
        { status: 400, headers: noStore }
      );
    }
    const resolvedListingApp = await findStoredShopApplication(
      {
        id: id || null,
        slug: slug || null,
        email: emailHint || null,
        shopName: shopNameHint || null,
      },
      auth
    );
    if (!resolvedListingApp) {
      return NextResponse.json(
        { error: "Shop application was not found." },
        { status: 404, headers: noStore }
      );
    }
    const save = await updateStoredShopListingImage(
      resolvedListingApp.id,
      listingId,
      listingImageUrl,
      auth
    );
    if (!save.listing || !save.application) {
      const fields = errorJsonFields(
        save.error
          ? {
              ...save.error,
              docId: save.error.docId ?? resolvedListingApp.id,
            }
          : {
              code: "write_failed",
              reason: "write_failed",
              message: "Could not update the listing photo.",
              docId: resolvedListingApp.id,
            }
      );
      const statusCode =
        save.error?.code === "not_configured"
          ? 503
          : save.error?.code === "permission_denied"
            ? 403
            : save.error?.code === "invalid_input"
              ? 400
              : 502;
      return NextResponse.json(
        {
          error: save.error?.message ?? "Could not update the listing photo.",
          backend: save.backend,
          ...fields,
        },
        { status: statusCode, headers: noStore }
      );
    }
    return NextResponse.json(
      {
        listing: save.listing,
        applicationId: save.application.id,
        listings: save.application.listings,
        backend: save.backend,
        imageUpdated: true,
        statusPreserved: save.listing.status,
        liveEmailSentAt: save.listing.liveEmailSentAt ?? null,
      },
      { headers: noStore }
    );
  }

  // Admin listing approve/reject on shopApplications.listings.
  if (listingId && listingStatus) {
    if (!id && !slug && !emailHint && !shopNameHint) {
      return NextResponse.json(
        { error: "Missing application." },
        { status: 400, headers: noStore }
      );
    }
    const resolvedListingApp = await findStoredShopApplication(
      {
        id: id || null,
        slug: slug || null,
        email: emailHint || null,
        shopName: shopNameHint || null,
      },
      auth
    );
    if (!resolvedListingApp) {
      logSellerApplication("listing status failed", {
        uid: verified.uid,
        email: adminEmail,
        reason: "invalid_input",
        listingId,
      });
      return NextResponse.json(
        { error: "Shop application was not found." },
        { status: 404, headers: noStore }
      );
    }

    logSellerApplication("listing status attempt", {
      uid: verified.uid,
      email: adminEmail,
      applicationId: resolvedListingApp.id,
      listingId,
      status: listingStatus,
    });

    const save = await setStoredShopListingStatus(
      resolvedListingApp.id,
      listingId,
      listingStatus,
      auth,
      { verifyReadAfterWrite: true }
    );
    if (!save.listing || !save.application) {
      const fields = errorJsonFields(
        save.error
          ? {
              ...save.error,
              docId: save.error.docId ?? resolvedListingApp.id,
            }
          : {
              code: "write_failed",
              reason: "write_failed",
              message: "Could not update the listing status.",
              docId: resolvedListingApp.id,
            }
      );
      logSellerApplication("listing status failed", {
        uid: verified.uid,
        email: adminEmail,
        applicationId: resolvedListingApp.id,
        listingId,
        backend: save.backend,
        ...fields,
      });
      const statusCode =
        save.error?.code === "not_configured"
          ? 503
          : save.error?.code === "permission_denied"
            ? 403
            : save.error?.code === "invalid_input"
              ? 400
              : 502;
      return NextResponse.json(
        {
          error: save.error?.message ?? "Could not update the listing status.",
          backend: save.backend,
          ...fields,
        },
        { status: statusCode, headers: noStore }
      );
    }

    logSellerApplication("listing status succeeded", {
      uid: verified.uid,
      email: adminEmail,
      applicationId: save.application.id,
      listingId: save.listing.id,
      status: save.listing.status,
      backend: save.backend,
    });

    // Product-live email: only after durable approve; never rolls back status.
    let liveEmail: {
      ok: boolean;
      skipped?: boolean;
      mode?: string;
      error?: string;
    } | null = null;
    if (listingStatus === "approved") {
      const to = (save.application.email || "").trim().toLowerCase();
      const productName = save.listing.name;
      const shopName = save.application.shopName;
      const shopSlug =
        (save.application.slug || save.application.id || "").trim() ||
        save.application.id;
      const appUrl = getAppUrlForEmail();
      const productUrl = buildProductLiveListingUrl(
        appUrl,
        shopSlug,
        save.listing.id
      );
      const sellerHubUrl = `${appUrl}/seller`;

      if (save.listing.liveEmailSentAt) {
        console.info("[email] product-live skipped", {
          template: PRODUCT_LIVE_TEMPLATE,
          to: to || null,
          listingId: save.listing.id,
          applicationId: save.application.id,
          reason: "already_sent",
        });
        liveEmail = { ok: true, skipped: true, mode: "skipped" };
      } else if (!to || !to.includes("@")) {
        console.info("[email] product-live failed", {
          template: PRODUCT_LIVE_TEMPLATE,
          to: null,
          listingId: save.listing.id,
          applicationId: save.application.id,
          error: "Seller email missing on shop application.",
        });
        liveEmail = {
          ok: false,
          error: "Seller email missing on shop application.",
        };
      } else {
        console.info("[email] product-live attempt", {
          template: PRODUCT_LIVE_TEMPLATE,
          to,
          listingId: save.listing.id,
          applicationId: save.application.id,
          productName,
        });
        const mail = await sendProductLiveEmail({
          to,
          name: shopName,
          productName,
          shopName,
          productUrl,
          sellerHubUrl,
          listingType: save.listing.listingType,
          price: save.listing.price,
          imageUrl: save.listing.imageUrl ?? null,
        });
        if (!mail.ok) {
          console.info("[email] product-live failed", {
            template: PRODUCT_LIVE_TEMPLATE,
            to,
            listingId: save.listing.id,
            applicationId: save.application.id,
            error: mail.error,
          });
          liveEmail = { ok: false, error: mail.error };
        } else {
          await markListingLiveEmailSent(
            save.application.id,
            save.listing.id,
            auth
          ).catch((err) => {
            console.warn("[email] product-live mark-sent failed", err);
          });
          console.info("[email] product-live succeeded", {
            template: PRODUCT_LIVE_TEMPLATE,
            to,
            listingId: save.listing.id,
            applicationId: save.application.id,
            mode: mail.mode,
            id: mail.id,
          });
          liveEmail = { ok: true, mode: mail.mode };
        }
      }
    }

    return NextResponse.json(
      {
        listing: save.listing,
        applicationId: save.application.id,
        listings: save.application.listings,
        backend: save.backend,
        ...(liveEmail ? { liveEmail } : {}),
        configured: isEmailConfigured(),
      },
      { headers: noStore }
    );
  }

  if (!id && !slug && !emailHint && !shopNameHint) {
    return NextResponse.json(
      { error: "Missing application." },
      { status: 400, headers: noStore }
    );
  }

  // Resolve Firebase uid / legacy slug / email so approve + email always find
  // the Firestore doc (PR #14 stored slug ids while admin passed uid).
  const resolved = await findStoredShopApplication(
    {
      id: id || null,
      slug: slug || null,
      email: emailHint || null,
      shopName: shopNameHint || null,
    },
    auth
  );
  if (!resolved) {
    return NextResponse.json(
      { error: "Could not approve the shop." },
      { status: 502, headers: noStore }
    );
  }

  const result = await approveStoredShopApplication(resolved.id, auth);
  if (!result?.ok) {
    return NextResponse.json(
      {
        error: "Could not approve the shop.",
        reason: "rules_denied",
      },
      { status: 502, headers: noStore }
    );
  }

  // Primary approval email path — awaited; failures do not roll back approval.
  // Recipient is the stored applicant only. The PATCH body hint is for lookup.
  let approvalEmailSent = result.approvalEmailSent;
  let approvalEmailId: string | undefined;
  let approvalEmailMode: "live" | "demo" | "skipped" | undefined;
  const storedTo = (result.email || "").trim().toLowerCase();
  const hintedTo = emailHint.trim().toLowerCase();
  if (hintedTo && hintedTo !== storedTo) {
    console.info("[email] seller-approved ignored body recipient", {
      to: storedTo || null,
      ignored: hintedTo,
      kind: "seller_approved",
      template: SELLER_APPROVED_TEMPLATE,
      applicationId: result.id,
      reason: "body_email_mismatch",
      source: "shop-applications-patch",
    });
  }
  const to = storedTo;
  if (!result.approvalEmailSent && (!to || !to.includes("@"))) {
    console.warn("[email] seller-approved failed", {
      to: null,
      kind: "seller_approved",
      template: SELLER_APPROVED_TEMPLATE,
      error: "missing_recipient",
      applicationId: result.id,
      source: "shop-applications-patch",
    });
  } else if (to && !result.approvalEmailSent) {
    console.info("[email] seller-approved attempt", {
      to,
      kind: "seller_approved",
      template: SELLER_APPROVED_TEMPLATE,
      applicationId: result.id,
      source: "shop-applications-patch",
    });
    try {
      const mail = await sendSellerApprovedEmail({
        to,
        name: result.shopName,
        shopName: result.shopName,
      });
      if (mail.ok) {
        approvalEmailSent = true;
        approvalEmailId = mail.id;
        approvalEmailMode = mail.mode;
        await markSellerApprovalEmailSent(result.id, auth).catch((err) => {
          console.warn("[email] seller-approved mark-sent failed", err);
        });
        console.info("[email] seller-approved succeeded", {
          to,
          template: SELLER_APPROVED_TEMPLATE,
          mode: mail.mode,
          id: mail.id,
          applicationId: result.id,
          source: "shop-applications-patch",
        });
      } else {
        console.warn("[email] seller-approved failed", {
          to,
          template: SELLER_APPROVED_TEMPLATE,
          error: mail.error,
          applicationId: result.id,
          source: "shop-applications-patch",
        });
      }
    } catch (err) {
      console.warn("[email] seller-approved failed", {
        to,
        template: SELLER_APPROVED_TEMPLATE,
        error: err instanceof Error ? err.message : "send_failed",
        applicationId: result.id,
        source: "shop-applications-patch",
      });
    }
  } else if (result.approvalEmailSent) {
    approvalEmailMode = "skipped";
    console.info("[email] seller-approved succeeded", {
      to: to || null,
      template: SELLER_APPROVED_TEMPLATE,
      skipped: true,
      reason: "already_sent",
      applicationId: result.id,
      source: "shop-applications-patch",
    });
  }

  return NextResponse.json(
    {
      id: result.id,
      status: "approved",
      alreadyApproved: result.alreadyApproved,
      approvalEmailSent,
      approvalEmailId,
      approvalEmailMode,
      email: result.email,
      shopName: result.shopName || shopNameHint,
      sellerType: result.sellerType,
      configured: isEmailConfigured(),
    },
    { headers: noStore }
  );
}

/** Applicant cancels their own pending application (auth required). */
export async function DELETE(request: Request) {
  const token = bearerToken(request);
  if (!token) {
    logSellerApplication("cancel failed", {
      uid: null,
      email: null,
      reason: "missing_auth",
    });
    return NextResponse.json(
      {
        error: "Sign in required to cancel a seller application.",
        reason: "missing_auth",
      },
      { status: 401, headers: noStore }
    );
  }

  const verified = await verifyFirebaseIdToken(token);
  if (!verified) {
    logSellerApplication("cancel failed", {
      uid: null,
      email: null,
      reason: "missing_auth",
    });
    return NextResponse.json(
      {
        error: "Sign in required to cancel a seller application.",
        reason: "missing_auth",
      },
      { status: 401, headers: noStore }
    );
  }

  let slug: string | undefined;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body?.slug === "string" && body.slug.trim()) {
      slug = body.slug.trim();
    }
  } catch {
    // Body is optional for DELETE.
  }

  logSellerApplication("cancel attempt", {
    uid: verified.uid,
    email: verified.email,
    slug: slug || null,
  });

  const result = await cancelStoredShopApplication({
    applicantUid: verified.uid,
    email: verified.email,
    slug,
    idToken: token,
  });

  if (!result.ok) {
    const conflict = Boolean(result.conflictStatus);
    const fields = errorJsonFields(
      result.error
        ? { ...result.error, docId: result.error.docId ?? result.id }
        : {
            code: "write_failed",
            reason: "write_failed",
            message: "Could not cancel the shop application.",
            docId: result.id,
          }
    );
    logSellerApplication("cancel failed", {
      uid: verified.uid,
      email: verified.email || result.email || null,
      applicationId: result.id,
      conflictStatus: result.conflictStatus ?? null,
      backend: result.backend,
      detail: result.error?.detail ?? result.error?.message ?? null,
      ...fields,
    });
    const status =
      result.error?.code === "permission_denied"
        ? 403
        : result.error?.code === "not_configured"
          ? 503
          : result.error?.code === "invalid_input"
            ? 400
            : conflict
              ? 409
              : 502;
    return NextResponse.json(
      {
        error:
          result.error?.message ?? "Could not cancel the shop application.",
        conflictStatus: result.conflictStatus,
        backend: result.backend,
        ...fields,
      },
      { status, headers: noStore }
    );
  }

  logSellerApplication("cancel succeeded", {
    uid: verified.uid,
    email: verified.email || result.email || null,
    applicationId: result.id,
    alreadyCancelled: result.alreadyCancelled,
    backend: result.backend,
  });

  return NextResponse.json(
    {
      id: result.id,
      status: "cancelled",
      alreadyCancelled: result.alreadyCancelled,
      email: result.email || verified.email,
      shopName: result.shopName,
      backend: result.backend,
    },
    { headers: noStore }
  );
}
