import { NextResponse } from "next/server";

import { isEmailConfigured } from "@/lib/email/config";
import { sendSellerApplicationReceivedEmail } from "@/lib/email/messages";
import { validateEmail, validateName } from "@/lib/validation";

export const runtime = "nodejs";

function logSellerApplicationEmail(
  event: "attempt" | "succeeded" | "failed",
  payload: Record<string, unknown>
): void {
  console.info(`[email] seller-application ${event}`, payload);
}

export async function POST(request: Request) {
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

  logSellerApplicationEmail("attempt", {
    to,
    shopName,
    sellerType,
    hasServices: Boolean(servicesOffered),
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

  logSellerApplicationEmail("succeeded", {
    to,
    shopName,
    sellerType,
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
