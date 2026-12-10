import { NextResponse } from "next/server";

import { isAdminUser } from "@/lib/admin";
import {
  getAdminFirestore,
  getFirebaseAdminInitError,
  isFirebaseAdminConfigured,
  verifyFirebaseIdToken,
} from "@/lib/firebase/admin";
import { firebaseConfig } from "@/lib/firebase/config";
import {
  SHOP_APPLICATION_DIAGNOSTICS_DOC,
  SHOP_APPLICATIONS_COLLECTION,
  SHOP_APPLICATIONS_DATABASE,
  SHOP_APPLICATIONS_PROJECT_ID,
  cleanShopApplicationId,
  shopApplicationDocPath,
} from "@/lib/shop-applications-constants";
import { findDuplicateShopApplicationGroups } from "@/lib/shop-dedupe";
import {
  findStoredShopApplication,
  listStoredShopApplicationsDetailed,
  probeListingsWriteAccess,
} from "@/lib/shop-applications-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

function envPresent(names: string[]): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const name of names) {
    out[name] = Boolean(process.env[name]?.trim());
  }
  return out;
}

/**
 * Ops / applicant diagnostics for seller-application Firestore writes (no secrets).
 * Any signed-in user may call this for their own uid dry-check; admins get the
 * same payload (no admin-only gate — applicants need self-serve diagnosis).
 */
export async function GET(request: Request) {
  const header = request.headers.get("authorization")?.trim() || "";
  const token = header.toLowerCase().startsWith("bearer ")
    ? header.slice(7).trim()
    : "";
  if (!token) {
    return NextResponse.json(
      { error: "Sign in required.", reason: "missing_auth" },
      { status: 401, headers: noStore }
    );
  }
  const verified = await verifyFirebaseIdToken(token);
  if (!verified) {
    return NextResponse.json(
      { error: "Sign in required.", reason: "missing_auth" },
      { status: 401, headers: noStore }
    );
  }

  const adminConfigured = isFirebaseAdminConfigured();
  const adminInitError = adminConfigured ? getFirebaseAdminInitError() : null;
  const adminDb = getAdminFirestore();
  const projectId =
    firebaseConfig.projectId?.trim() || SHOP_APPLICATIONS_PROJECT_ID || null;
  const hasApiKey = Boolean(firebaseConfig.apiKey?.trim());
  const uidDoc = cleanShopApplicationId(verified.uid);
  const credentialPath = adminDb
    ? "admin-sdk"
    : projectId
      ? "rest+idToken"
      : "none";

  const dryCheck: {
    attempted: boolean;
    allowed: boolean | null;
    detail: string | null;
    path: string;
  } = {
    attempted: false,
    allowed: null,
    detail: null,
    path: `${shopApplicationDocPath(uidDoc)}/diagnostics/${SHOP_APPLICATION_DIAGNOSTICS_DOC}`,
  };

  // Safe write-and-delete under diagnostics/ping (rules allow owner delete there).
  if (uidDoc) {
    dryCheck.attempted = true;
    try {
      if (adminDb) {
        const ref = adminDb
          .collection(SHOP_APPLICATIONS_COLLECTION)
          .doc(uidDoc)
          .collection("diagnostics")
          .doc(SHOP_APPLICATION_DIAGNOSTICS_DOC);
        await ref.set({
          ok: true,
          at: new Date().toISOString(),
          source: "diagnostics",
        });
        await ref.delete();
        dryCheck.allowed = true;
        dryCheck.detail = "admin-sdk write+delete ok";
      } else if (projectId) {
        const base =
          `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
          `/databases/${SHOP_APPLICATIONS_DATABASE}/documents/` +
          `${SHOP_APPLICATIONS_COLLECTION}/${encodeURIComponent(uidDoc)}` +
          `/diagnostics`;
        const createUrl = `${base}?documentId=${encodeURIComponent(SHOP_APPLICATION_DIAGNOSTICS_DOC)}`;
        const createRes = await fetch(createUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            fields: {
              ok: { booleanValue: true },
              at: { stringValue: new Date().toISOString() },
              source: { stringValue: "diagnostics" },
            },
          }),
          cache: "no-store",
        });
        if (!createRes.ok && createRes.status !== 409) {
          const detail = (await createRes.text()).slice(0, 500);
          dryCheck.allowed = false;
          dryCheck.detail = `${createRes.status} ${detail}`;
        } else {
          const delUrl = `${base}/${encodeURIComponent(SHOP_APPLICATION_DIAGNOSTICS_DOC)}`;
          const delRes = await fetch(delUrl, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          });
          dryCheck.allowed = delRes.ok || delRes.status === 404;
          dryCheck.detail = dryCheck.allowed
            ? "rest+idToken write+delete ok"
            : `delete ${delRes.status} ${(await delRes.text()).slice(0, 300)}`;
        }
      } else {
        dryCheck.allowed = false;
        dryCheck.detail = "no project id / credential path";
      }
    } catch (err) {
      dryCheck.allowed = false;
      dryCheck.detail =
        err instanceof Error ? err.message.slice(0, 500) : "dry_check_failed";
    }
  }

  const auth = { idToken: token };
  const ownApplication = uidDoc
    ? await findStoredShopApplication(
        {
          id: uidDoc,
          email: verified.email,
        },
        auth
      )
    : null;

  const listingsDryRun = await probeListingsWriteAccess(ownApplication, auth);

  const listingsProbe = {
    applicationFound: Boolean(ownApplication),
    applicationId: ownApplication?.id ?? null,
    applicationStatus: ownApplication?.status ?? null,
    applicationPath: ownApplication
      ? shopApplicationDocPath(ownApplication.id)
      : shopApplicationDocPath(uidDoc),
    listingsCount: ownApplication?.listings.length ?? 0,
    pendingCount:
      ownApplication?.listings.filter((row) => row.status === "pending")
        .length ?? 0,
    approvedCount:
      ownApplication?.listings.filter((row) => row.status === "approved")
        .length ?? 0,
    rejectedCount:
      ownApplication?.listings.filter((row) => row.status === "rejected")
        .length ?? 0,
    sampleListingIds: (ownApplication?.listings ?? [])
      .slice(0, 8)
      .map((row) => row.id),
    canUpsertListings: ownApplication?.status === "approved",
    writePath: "POST /api/shop-applications action=upsert-listing",
    writeFootprint: "PATCH updateMask=listings only (nested: id,name,price,category,listingType,status,stock[,liveEmailSentAt])",
    readPath: "GET /api/shop-applications → application.listings",
    adminUiPath: "Admin → Sellers → [shop name] → Pending products",
    note:
      ownApplication?.status === "approved"
        ? "Approved shop: Seller Hub listing submits must appear under application.listings as pending."
        : ownApplication
          ? "Shop application is not approved yet — listing upserts are rejected until Admin approves the shop."
          : "No shopApplications doc found for this uid/email. Finish Become a seller first.",
  };

  const opsAlert = {
    show:
      listingsDryRun.missingServiceAccount ||
      listingsDryRun.rulesLikelyStale === true ||
      listingsDryRun.allowed === false,
    missingServiceAccount: listingsDryRun.missingServiceAccount,
    rulesLikelyStale: listingsDryRun.rulesLikelyStale,
    deniedField: listingsDryRun.deniedField,
    deniedClause: listingsDryRun.deniedClause,
    message:
      listingsDryRun.rulesLikelyStale === true
        ? "Deployed Firestore rules look stale (listings update denied). Seller listing saves will fail until rules are deployed or FIREBASE_SERVICE_ACCOUNT is set."
        : listingsDryRun.missingServiceAccount
          ? "FIREBASE_SERVICE_ACCOUNT is missing or failed to init. Listing saves fall back to REST + rules — deploy rules if production still runs a pre-#24 ruleset."
          : listingsDryRun.allowed === false
            ? "Listing write probe failed. Check diagnostics.listingsDryRun for the denied field/clause."
            : null,
    remediation: listingsDryRun.remediation,
  };

  let adminListingsSummary: {
    applicationsTotal: number;
    withListings: number;
    pendingListings: number;
    backend: string;
    error: string | null;
    sample: {
      id: string;
      shopName: string;
      status: string;
      listingsCount: number;
      pendingCount: number;
    }[];
    duplicateShops: {
      shopName: string;
      preferredId: string;
      keys: string[];
      docs: {
        id: string;
        slug?: string;
        email?: string;
        status?: string;
        uidKeyed: boolean;
        listingsCount: number;
      }[];
      note: string;
    }[];
  } | null = null;

  if (isAdminUser(verified.email)) {
    const listed = await listStoredShopApplicationsDetailed(auth);
    const apps = listed.applications.filter(
      (row) => !row.id.startsWith("studio-product-")
    );
    const duplicateShops = findDuplicateShopApplicationGroups(apps).map(
      (group) => ({
        ...group,
        note:
          "Non-destructive diagnostic only. Prefer the uid-keyed approved doc (preferredId). Do not delete docs from this endpoint — merge listings onto preferredId in Admin/Firestore Console if safe.",
      })
    );
    adminListingsSummary = {
      applicationsTotal: apps.length,
      withListings: apps.filter((row) => row.listings.length > 0).length,
      pendingListings: apps.reduce(
        (sum, row) =>
          sum + row.listings.filter((item) => item.status === "pending").length,
        0
      ),
      backend: listed.backend,
      error: listed.error?.message ?? null,
      sample: apps
        .filter((row) => row.listings.length > 0)
        .slice(0, 12)
        .map((row) => ({
          id: row.id,
          shopName: row.shopName,
          status: row.status,
          listingsCount: row.listings.length,
          pendingCount: row.listings.filter((item) => item.status === "pending")
            .length,
        })),
      duplicateShops,
    };
  }

  const body = {
    ok: true,
    collection: SHOP_APPLICATIONS_COLLECTION,
    database: SHOP_APPLICATIONS_DATABASE,
    expectedProjectId: SHOP_APPLICATIONS_PROJECT_ID,
    projectId,
    projectIdPresent: Boolean(projectId),
    projectIdMatchesExpected: projectId === SHOP_APPLICATIONS_PROJECT_ID,
    applicantUidDocId: uidDoc,
    applicantPath: shopApplicationDocPath(uidDoc),
    credentialPath,
    apiKeyPresent: hasApiKey,
    adminSdk: {
      envPresent: adminConfigured,
      initOk: Boolean(adminDb),
      initError: adminInitError,
      preferred: true,
      note: "When FIREBASE_SERVICE_ACCOUNT is set and healthy, creates and listing updates bypass security rules.",
    },
    restFallback: {
      available: Boolean(projectId),
      omitsApiKeyWhenBearerPresent: true,
      note: "Authenticated REST uses Authorization: Bearer <ID token> and omits the browser API key. Listing updates need deployed rules with the listings allow clause (or Admin SDK).",
    },
    envVarsPresent: envPresent([
      "FIREBASE_SERVICE_ACCOUNT",
      "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
      "NEXT_PUBLIC_FIREBASE_API_KEY",
      "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
      "NEXT_PUBLIC_FIREBASE_APP_ID",
      "GOOGLE_APPLICATION_CREDENTIALS",
      "FIREBASE_TOKEN",
      "RESEND_API_KEY",
    ]),
    dryCheck,
    listings: listingsProbe,
    listingsDryRun,
    opsAlert,
    adminListingsSummary,
    createFieldAllowlist: [
      "shopName",
      "sellerType",
      "companyName",
      "servicesOffered",
      "email",
      "slug",
      "status",
      "autoApproved",
      "appliedAt",
      // uid optional — omitted on uid-keyed API creates for older-rules compat
      "uid",
    ],
    listingUpdateField: "listings",
    listingNestedFields: [
      "id",
      "name",
      "price",
      "category",
      "listingType",
      "status",
      "stock",
      "liveEmailSentAt",
    ],
    note:
      "Uid-keyed creates omit the uid field (doc id is the lowercased auth uid). Listing upserts PATCH listings only. Deploy rules: firebase login && firebase use rootrewards-76775 && npm run deploy:rules. Prefer Vercel FIREBASE_SERVICE_ACCOUNT (single-line JSON, Cloud Datastore User on rootrewards-76775) so Admin SDK bypasses rules. Healthy check: adminSdk.initOk true and/or listingsDryRun.allowed true.",
    rulesDeploy:
      "firebase login && firebase use rootrewards-76775 && npm run deploy:rules",
    rulesDeployCi:
      "GitHub Actions workflow .github/workflows/deploy-firestore-rules.yml (needs repo secret FIREBASE_TOKEN or FIREBASE_SERVICE_ACCOUNT)",
  };

  console.info("[seller-application] diagnostics", {
    uidDoc,
    credentialPath: body.credentialPath,
    adminEnvPresent: body.adminSdk.envPresent,
    adminInitOk: body.adminSdk.initOk,
    projectId: body.projectId,
    dryCheckAllowed: dryCheck.allowed,
    listingsCount: listingsProbe.listingsCount,
    pendingListings: listingsProbe.pendingCount,
    applicationStatus: listingsProbe.applicationStatus,
    listingsDryRunAllowed: listingsDryRun.allowed,
    rulesLikelyStale: listingsDryRun.rulesLikelyStale,
    opsAlert: opsAlert.show,
  });

  return NextResponse.json(body, { headers: noStore });
}
