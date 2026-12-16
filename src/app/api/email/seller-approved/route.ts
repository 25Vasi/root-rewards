import { NextResponse } from "next/server";

import { isAdminUser } from "@/lib/admin";
import { isEmailConfigured } from "@/lib/email/config";
import { SELLER_APPROVED_TEMPLATE } from "@/lib/email/kinds";
import { sendSellerApprovedEmail } from "@/lib/email/messages";
import { verifyFirebaseIdToken } from "@/lib/firebase/admin";
import {
  findStoredShopApplication,
  markSellerApprovalEmailSent,
  type ShopApplicationAuth,
} from "@/lib/shop-applications-server";

export const runtime = "nodejs";

function logSellerApprovedEmail(
  event: "attempt" | "succeeded" | "failed",
  payload: Record<string, unknown>
): void {
  console.info(`[email] seller-approved ${event}`, {
    template: SELLER_APPROVED_TEMPLATE,
    source: "email-seller-approved-backup",
    ...payload,
  });
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization")?.trim() || "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  return header.slice(7).trim() || null;
}

/**
 * Backup approval email (primary send is PATCH /api/shop-applications).
 * Admin identity comes from a verified ID token (never a header/body claim) and
 * the recipient is the stored applicant email of an approved application.
 */
export async function POST(request: Request) {
  const token = bearerToken(request);
  const verified = token ? await verifyFirebaseIdToken(token) : null;
  if (!token || !verified || !isAdminUser(verified.email)) {
    logSellerApprovedEmail("failed", {
      error: verified ? "forbidden" : "missing_auth",
    });
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  const auth: ShopApplicationAuth = { idToken: token };

  let raw: Record<string, unknown> = {};
  try {
    const body = await request.json();
    if (body && typeof body === "object") raw = body as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const applicationId = String(raw.applicationId ?? "").trim();
  const slug = String(raw.slug ?? "").trim();
  const emailHint = String(raw.email ?? "").trim();
  const shopNameHint = String(raw.shopName ?? "").trim();
  if (!applicationId && !slug && !emailHint && !shopNameHint) {
    return NextResponse.json(
      { error: "Missing application." },
      { status: 400 }
    );
  }

  const existing = await findStoredShopApplication(
    {
      id: applicationId || null,
      slug: slug || null,
      email: emailHint || null,
      shopName: shopNameHint || null,
    },
    auth
  );
  if (!existing) {
    logSellerApprovedEmail("failed", {
      applicationId: applicationId || null,
      error: "application_not_found",
    });
    return NextResponse.json(
      { error: "Application not found." },
      { status: 404 }
    );
  }
  if (existing.status !== "approved") {
    logSellerApprovedEmail("failed", {
      applicationId: existing.id,
      error: `status_${existing.status}`,
    });
    return NextResponse.json(
      { error: "Application is not approved." },
      { status: 409 }
    );
  }
  if (existing.approvalEmailSentAt) {
    logSellerApprovedEmail("succeeded", {
      applicationId: existing.id,
      skipped: true,
      reason: "already_sent",
    });
    return NextResponse.json({
      ok: true,
      skipped: true,
      mode: "skipped",
      configured: isEmailConfigured(),
    });
  }

  const hinted = String(raw.email ?? "").trim().toLowerCase();
  const to = existing.email.trim().toLowerCase();
  if (hinted && hinted !== to) {
    logSellerApprovedEmail("attempt", {
      to: to || null,
      ignored: hinted,
      kind: "seller_approved",
      applicationId: existing.id,
      reason: "body_email_mismatch",
    });
  }
  if (!to.includes("@")) {
    logSellerApprovedEmail("failed", {
      applicationId: existing.id,
      error: "missing_recipient",
    });
    return NextResponse.json(
      { error: "Application has no email address." },
      { status: 400 }
    );
  }

  logSellerApprovedEmail("attempt", {
    to,
    kind: "seller_approved",
    applicationId: existing.id,
  });
  const result = await sendSellerApprovedEmail({
    to,
    name: existing.shopName,
    shopName: existing.shopName,
  });

  if (!result.ok) {
    logSellerApprovedEmail("failed", {
      to,
      applicationId: existing.id,
      error: result.error,
    });
    return NextResponse.json({ error: result.error }, { status: 502 });
  }

  await markSellerApprovalEmailSent(existing.id, auth).catch((err) => {
    console.warn("[email] seller-approved mark-sent failed", err);
  });

  logSellerApprovedEmail("succeeded", {
    to,
    applicationId: existing.id,
    mode: result.mode,
    id: result.id,
  });

  return NextResponse.json({
    ok: true,
    mode: result.mode,
    id: result.id,
    configured: isEmailConfigured(),
  });
}
