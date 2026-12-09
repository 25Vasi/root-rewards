import { NextResponse } from "next/server";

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
      note: "When FIREBASE_SERVICE_ACCOUNT is set and healthy, creates bypass security rules.",
    },
    restFallback: {
      available: Boolean(projectId),
      omitsApiKeyWhenBearerPresent: true,
      note: "Authenticated REST uses Authorization: Bearer <ID token> and omits the browser API key.",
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
    note:
      "Uid-keyed creates omit the uid field (doc id is the lowercased auth uid). Deploy rules with npm run deploy:rules after merging.",
    rulesDeploy: "firebase deploy --only firestore:rules (npm run deploy:rules)",
  };

  console.info("[seller-application] diagnostics", {
    uidDoc,
    credentialPath: body.credentialPath,
    adminEnvPresent: body.adminSdk.envPresent,
    adminInitOk: body.adminSdk.initOk,
    projectId: body.projectId,
    dryCheckAllowed: dryCheck.allowed,
  });

  return NextResponse.json(body, { headers: noStore });
}
