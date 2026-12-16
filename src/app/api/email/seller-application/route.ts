import { NextResponse } from "next/server";

import { isEmailConfigured } from "@/lib/email/config";
import { SELLER_APPLICATION_TEMPLATE } from "@/lib/email/kinds";
import { sendSellerApplicationReceivedEmail } from "@/lib/email/messages";
import { verifyFirebaseIdToken } from "@/lib/firebase/admin";
import { cleanShopApplicationId } from "@/lib/shop-applications-constants";
import {
  findStoredShopApplication,
  markSellerReceivedEmailSent,
  type ShopApplicationAuth,
} from "@/lib/shop-applications-server";
import { validateName } from "@/lib/validation";

export const runtime = "nodejs";

function logSellerApplicationEmail(
  event: "attempt" | "succeeded" | "failed",
  payload: Record<string, unknown>
): void {
  console.info(`[email] seller-application ${event}`, {
    template: SELLER_APPLICATION_TEMPLATE,
    source: "email-seller-application-backup",
    ...payload,
  });
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization")?.trim() || "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  return header.slice(7).trim() || null;
}

/**
 * Backup applicant confirmation (primary send is POST /api/shop-applications).
 * Recipient and content come from the stored application owned by the caller —
 * never from the request body — so this cannot mail arbitrary addresses.
 */
export async function POST(request: Request) {
  const token = bearerToken(request);
  const verified = token ? await verifyFirebaseIdToken(token) : null;
  if (!token || !verified) {
    logSellerApplicationEmail("failed", { error: "missing_auth" });
    return NextResponse.json(
      { error: "Sign in required." },
      { status: 401 }
    );
  }
  const auth: ShopApplicationAuth = { idToken: token };

  let raw: { name?: string; applicationId?: string; slug?: string } = {};
  try {
    raw = ((await request.json()) ?? {}) as typeof raw;
  } catch {
    // Body is optional; the caller's uid identifies the application.
  }

  const tokenEmail = verified.email?.trim().toLowerCase() || "";
  const existing = await findStoredShopApplication(
    {
      id: verified.uid,
      slug: typeof raw.slug === "string" ? raw.slug : null,
      email: tokenEmail || null,
    },
    auth
  );
  const owns =
    Boolean(existing) &&
    (cleanShopApplicationId(existing!.id) ===
      cleanShopApplicationId(verified.uid) ||
      (Boolean(tokenEmail) &&
        existing!.email.trim().toLowerCase() === tokenEmail));
  if (!existing || !owns) {
    logSellerApplicationEmail("failed", {
      uid: verified.uid,
      error: "application_not_found",
    });
    return NextResponse.json(
      { error: "No seller application found for this account." },
      { status: 404 }
    );
  }

  if (existing.receivedEmailSentAt) {
    logSellerApplicationEmail("succeeded", {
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

  if (existing.status !== "pending") {
    logSellerApplicationEmail("succeeded", {
      applicationId: existing.id,
      skipped: true,
      reason: `status_${existing.status}`,
    });
    return NextResponse.json({
      ok: true,
      skipped: true,
      mode: "skipped",
      configured: isEmailConfigured(),
    });
  }

  const storedEmail = existing.email.trim().toLowerCase();
  // The signed-in applicant wins over a stored address that does not match.
  const to = tokenEmail || storedEmail;
  if (tokenEmail && storedEmail && tokenEmail !== storedEmail) {
    logSellerApplicationEmail("attempt", {
      to: tokenEmail,
      ignored: storedEmail,
      applicationId: existing.id,
      kind: "seller_application",
      reason: "stored_email_mismatch",
    });
  }
  if (!to.includes("@")) {
    logSellerApplicationEmail("failed", {
      applicationId: existing.id,
      error: "missing_recipient",
    });
    return NextResponse.json(
      { error: "Application has no email address." },
      { status: 400 }
    );
  }

  const nameResult = validateName(String(raw.name ?? ""), {
    required: false,
    max: 80,
    label: "Name",
  });

  logSellerApplicationEmail("attempt", {
    to,
    kind: "seller_application",
    applicationId: existing.id,
  });
  const result = await sendSellerApplicationReceivedEmail({
    to,
    name: (nameResult.ok && nameResult.value) || existing.shopName,
    shopName: existing.shopName,
    sellerType: existing.sellerType,
    servicesOffered: existing.servicesOffered || null,
    appliedAt: existing.appliedAt,
  });

  if (!result.ok) {
    logSellerApplicationEmail("failed", {
      to,
      applicationId: existing.id,
      error: result.error,
    });
    return NextResponse.json({ error: result.error }, { status: 502 });
  }

  await markSellerReceivedEmailSent(existing.id, auth).catch((err) => {
    console.warn("[email] seller-application mark-sent failed", err);
  });

  logSellerApplicationEmail("succeeded", {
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
