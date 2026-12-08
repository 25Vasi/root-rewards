import { NextResponse } from "next/server";

import { isEmailConfigured } from "@/lib/email/config";
import { SELLER_APPLICATION_TEMPLATE } from "@/lib/email/kinds";
import { sendSellerApplicationReceivedEmail } from "@/lib/email/messages";
import {
  findStoredShopApplication,
  markSellerReceivedEmailSent,
  type ShopApplicationAuth,
} from "@/lib/shop-applications-server";
import { validateEmail, validateName } from "@/lib/validation";

export const runtime = "nodejs";

function logSellerApplicationEmail(
  event: "attempt" | "succeeded" | "failed",
  payload: Record<string, unknown>
): void {
  console.info(`[email] seller-application ${event}`, {
    template: SELLER_APPLICATION_TEMPLATE,
    ...payload,
  });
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
    console.warn("[email] seller-application rejected — invalid JSON");
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const raw = body as {
    email?: string;
    name?: string;
    shopName?: string;
    sellerType?: string;
    servicesOffered?: string;
    applicationId?: string;
    slug?: string;
  };

  const emailResult = validateEmail(String(raw.email ?? ""));
  if (!emailResult.ok) {
    logSellerApplicationEmail("failed", {
      to: String(raw.email ?? "").trim() || null,
      error: emailResult.error,
    });
    return NextResponse.json({ error: emailResult.error }, { status: 400 });
  }

  const to = emailResult.value;
  const shopName = String(raw.shopName ?? "").trim().slice(0, 120);
  if (!shopName) {
    logSellerApplicationEmail("failed", {
      to,
      error: "Shop name is required.",
    });
    return NextResponse.json(
      { error: "Shop name is required." },
      { status: 400 }
    );
  }

  const sellerType =
    raw.sellerType === "individual" ? "individual" : "business";
  const nameResult = validateName(String(raw.name ?? ""), {
    required: false,
    max: 80,
    label: "Name",
  });
  const servicesOffered = String(raw.servicesOffered ?? "")
    .trim()
    .slice(0, 400);

  const existing = await findStoredShopApplication(
    {
      id: raw.applicationId ?? null,
      slug: raw.slug ?? null,
      email: to,
      shopName,
    },
    auth
  );
  if (existing?.receivedEmailSentAt) {
    logSellerApplicationEmail("succeeded", {
      to,
      shopName,
      sellerType,
      skipped: true,
      reason: "already_sent",
      applicationId: existing.id,
    });
    return NextResponse.json({
      ok: true,
      skipped: true,
      mode: "skipped",
      configured: isEmailConfigured(),
    });
  }

  logSellerApplicationEmail("attempt", {
    to,
    shopName,
    sellerType,
    hasServices: Boolean(servicesOffered),
    applicationId: existing?.id ?? null,
  });

  const result = await sendSellerApplicationReceivedEmail({
    to,
    name: nameResult.ok ? nameResult.value : null,
    shopName,
    sellerType,
    servicesOffered: servicesOffered || null,
  });

  if (!result.ok) {
    logSellerApplicationEmail("failed", {
      to,
      shopName,
      sellerType,
      error: result.error,
    });
    return NextResponse.json({ error: result.error }, { status: 502 });
  }

  if (existing?.id) {
    await markSellerReceivedEmailSent(existing.id, auth).catch((err) => {
      console.warn("[email] seller-application mark-sent failed", err);
    });
  }

  logSellerApplicationEmail("succeeded", {
    to,
    shopName,
    sellerType,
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
