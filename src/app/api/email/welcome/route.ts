import { NextResponse } from "next/server";

import {
  logWelcomeSkipped,
  sendWelcomeEmail,
  type WelcomeSignupMethod,
} from "@/lib/email/sendWelcomeEmail";
import { validateEmail, validateName } from "@/lib/validation";

/** Resend needs Node (not Edge). Default in Next 15 App Router is nodejs. */
export const runtime = "nodejs";

/**
 * Soft dedupe within one warm instance, keyed by Firebase uid only.
 * Never key by email — recreated accounts reuse email with a new uid and must
 * still receive a welcome. Durable dedupe is welcomeEmail* on the user profile.
 */
const welcomedByUid = new Set<string>();

function parseSignupMethod(raw: unknown): WelcomeSignupMethod {
  const v = String(raw ?? "").trim();
  if (v === "email_password" || v === "google" || v === "debug") return v;
  return "auth_bootstrap";
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const raw = body as {
    email?: string;
    name?: string;
    userId?: string;
    signupMethod?: string;
  };
  const emailResult = validateEmail(String(raw.email ?? ""));
  if (!emailResult.ok) {
    return NextResponse.json({ error: emailResult.error }, { status: 400 });
  }

  const userId = String(raw.userId ?? "").trim();
  if (!userId) {
    return NextResponse.json(
      { error: "userId is required for welcome email." },
      { status: 400 }
    );
  }

  const nameResult = validateName(String(raw.name ?? ""), {
    required: false,
    max: 80,
    label: "Name",
  });

  const signupMethod = parseSignupMethod(raw.signupMethod);
  const dedupeKey = userId.toLowerCase();

  if (welcomedByUid.has(dedupeKey)) {
    logWelcomeSkipped("warm_instance_soft_dedupe", {
      userId: dedupeKey,
      emailDomain: emailResult.value.split("@")[1] ?? null,
    });
    // Do not claim live/demo — client must not durable-mark without a send id.
    return NextResponse.json({
      ok: true,
      skipped: true,
    });
  }

  const result = await sendWelcomeEmail({
    to: emailResult.value,
    name: nameResult.ok ? nameResult.value : null,
    userId: dedupeKey,
    signupMethod,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status && result.status >= 400 ? result.status : 502 }
    );
  }

  if ("skipped" in result) {
    return NextResponse.json({ ok: true, skipped: true });
  }

  welcomedByUid.add(dedupeKey);
  return NextResponse.json({
    ok: true,
    mode: result.mode,
    id: result.id,
  });
}
