import { NextResponse } from "next/server";

import { isAdminUser } from "@/lib/admin";
import { isEmailConfigured } from "@/lib/email/config";
import { SELLER_APPROVED_TEMPLATE } from "@/lib/email/kinds";
import { sendSellerApprovedEmail } from "@/lib/email/messages";
import {
  findStoredShopApplication,
  markSellerApprovalEmailSent,
  type ShopApplicationAuth,
} from "@/lib/shop-applications-server";
import { validateEmail, validateName } from "@/lib/validation";

export const runtime = "nodejs";

function logSellerApprovedEmail(
  event: "attempt" | "succeeded" | "failed",
  payload: Record<string, unknown>
): void {
  console.info(`[email] seller-approved ${event}`, {
    template: SELLER_APPROVED_TEMPLATE,
    ...payload,
  });
}

function adminEmailFrom(request: Request, body: Record<string, unknown>): string {
  return (
    request.headers.get("x-admin-email")?.trim() ||
    (typeof body.adminEmail === "string" ? body.adminEmail.trim() : "") ||
    ""
  );
}

function authFromRequest(request: Request): ShopApplicationAuth | null {
  const header = request.headers.get("authorization")?.trim() || "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  return token ? { idToken: token } : null;
}

export async function POST(request: Request) {
  const auth = authFromRequest(request);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    console.warn("[email] seller-approved rejected — invalid JSON");
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const raw = (body && typeof body === "object" ? body : {}) as Record<
    string,
    unknown
  >;
  const adminEmail = adminEmailFrom(request, raw);
  if (!isAdminUser(adminEmail)) {
    logSellerApprovedEmail("failed", {
      to: typeof raw.email === "string" ? raw.email.trim() || null : null,
      error: "Forbidden.",
    });
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const emailResult = validateEmail(String(raw.email ?? ""));
  if (!emailResult.ok) {
    logSellerApprovedEmail("failed", {
      to: String(raw.email ?? "").trim() || null,
      error: emailResult.error,
    });
    return NextResponse.json({ error: emailResult.error }, { status: 400 });
  }

  const to = emailResult.value;
  const shopName = String(raw.shopName ?? "").trim().slice(0, 120);
  if (!shopName) {
    logSellerApprovedEmail("failed", {
      to,
      error: "Shop name is required.",
    });
    return NextResponse.json(
      { error: "Shop name is required." },
      { status: 400 }
    );
  }

  const nameResult = validateName(String(raw.name ?? ""), {
    required: false,
    max: 80,
    label: "Name",
  });
  const applicationId = String(raw.applicationId ?? "").trim();
  const slug = String(raw.slug ?? "").trim();

  const existing = await findStoredShopApplication(
    {
      id: applicationId || null,
      slug: slug || null,
      email: to,
      shopName,
    },
    auth
  );
  if (existing?.approvalEmailSentAt) {
    logSellerApprovedEmail("succeeded", {
      to,
      shopName,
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

  logSellerApprovedEmail("attempt", {
    to,
    shopName,
    applicationId: existing?.id ?? (applicationId || null),
  });

  const result = await sendSellerApprovedEmail({
    to,
    name: nameResult.ok ? nameResult.value : null,
    shopName,
  });

  if (!result.ok) {
    logSellerApprovedEmail("failed", {
      to,
      shopName,
      error: result.error,
    });
    return NextResponse.json({ error: result.error }, { status: 502 });
  }

  if (existing?.id) {
    await markSellerApprovalEmailSent(existing.id, auth).catch((err) => {
      console.warn("[email] seller-approved mark-sent failed", err);
    });
  }

  logSellerApprovedEmail("succeeded", {
    to,
    shopName,
    mode: result.mode,
    id: result.id,
    applicationId: existing?.id ?? null,
  });

  return NextResponse.json({
    ok: true,
    mode: result.mode,
    id: result.id,
    configured: isEmailConfigured(),
  });
}
