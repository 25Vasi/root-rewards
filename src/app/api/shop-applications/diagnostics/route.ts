import { NextResponse } from "next/server";

import { isAdminUser } from "@/lib/admin";
import {
  getFirebaseAdminInitError,
  isFirebaseAdminConfigured,
  verifyFirebaseIdToken,
} from "@/lib/firebase/admin";
import { firebaseConfig } from "@/lib/firebase/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/**
 * Ops diagnostics for seller-application Firestore writes (no secrets).
 * Requires admin Firebase ID token. Logs which backend/path would be used.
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
  if (!verified || !isAdminUser(verified.email)) {
    return NextResponse.json(
      { error: "Forbidden.", reason: "permission_denied" },
      { status: 403, headers: noStore }
    );
  }

  const adminConfigured = isFirebaseAdminConfigured();
  const adminInitError = adminConfigured ? getFirebaseAdminInitError() : null;
  const projectId = firebaseConfig.projectId?.trim() || null;
  const hasApiKey = Boolean(firebaseConfig.apiKey?.trim());

  const body = {
    ok: true,
    collection: "shopApplications",
    database: "(default)",
    projectIdPresent: Boolean(projectId),
    projectIdLength: projectId?.length ?? 0,
    apiKeyPresent: hasApiKey,
    adminSdk: {
      envPresent: adminConfigured,
      initOk: adminConfigured && !adminInitError,
      initError: adminInitError,
      preferred: true,
      note: "When FIREBASE_SERVICE_ACCOUNT is set, creates bypass security rules.",
    },
    restFallback: {
      available: Boolean(projectId) && (adminConfigured ? true : hasApiKey),
      omitsApiKeyWhenBearerPresent: true,
      note: "Authenticated REST uses Authorization: Bearer <ID token> and omits the browser API key so HTTP referrer restrictions cannot 403 the call.",
    },
    createFieldAllowlist: [
      "uid",
      "shopName",
      "sellerType",
      "companyName",
      "servicesOffered",
      "email",
      "slug",
      "status",
      "autoApproved",
      "appliedAt",
    ],
    rulesDeploy: "firebase deploy --only firestore:rules (npm run deploy:rules)",
  };

  console.info("[seller-application] diagnostics", {
    adminEnvPresent: body.adminSdk.envPresent,
    adminInitOk: body.adminSdk.initOk,
    projectIdPresent: body.projectIdPresent,
    apiKeyPresent: body.apiKeyPresent,
  });

  return NextResponse.json(body, { headers: noStore });
}
