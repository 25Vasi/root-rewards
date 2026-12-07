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
    console.warn("[email] welcome rejected — invalid JSON");
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const raw = body as {
    email?: string;
    name?: string;
    userId?: string;
    signupMethod?: string;
  };

  // Loud entry log so Vercel shows the route was hit even before validation.
  console.info("[email] welcome received", {
    hasEmail: Boolean(raw.email),
    hasUserId: Boolean(raw.userId),
    signupMethod: String(raw.signupMethod ?? "") || null,
  });

  const emailResult = validateEmail(String(raw.email ?? ""));
  if (!emailResult.ok) {
    console.warn("[email] welcome rejected — invalid email", {
      userId: String(raw.userId ?? "").trim() || null,
      to: String(raw.email ?? "").trim() || null,
      error: emailResult.error,
    });
    return NextResponse.json({ error: emailResult.error }, { status: 400 });
  }

  const userId = String(raw.userId ?? "").trim();
  if (!userId) {
    console.warn("[email] welcome rejected — missing userId", {
      to: emailResult.value,
    });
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
  // Signup email from the client body — never ADMIN_EMAIL / env override.
  const to = emailResult.value;
  console.info("[email] welcome dispatch", {
    userId: dedupeKey,
    to,
    signupMethod,
  });

  if (welcomedByUid.has(dedupeKey)) {
    logWelcomeSkipped("warm_instance_soft_dedupe", {
      userId: dedupeKey,
      to,
      emailDomain: to.split("@")[1] ?? null,
    });
    // Do not claim live/demo — client must not durable-mark without a send id.
    return NextResponse.json({
      ok: true,
      skipped: true,
    });
  }

  const result = await sendWelcomeEmail({
    to,
    name: nameResult.ok ? nameResult.value : null,
    userId: dedupeKey,
    signupMethod,
  });

  if (!result.ok) {
    console.error("[email] welcome failed", {
      userId: dedupeKey,
      to,
      signupMethod,
      error: result.error,
    });
    return NextResponse.json(
      { error: result.error },
      { status: result.status && result.status >= 400 ? result.status : 502 }
    );
  }

  if ("skipped" in result) {
    return NextResponse.json({ ok: true, skipped: true });
  }

  welcomedByUid.add(dedupeKey);
  console.info("[email] welcome succeeded", {
    userId: dedupeKey,
    to,
    signupMethod,
    mode: result.mode,
    id: result.id,
  });
  return NextResponse.json({
    ok: true,
    mode: result.mode,
    id: result.id,
  });
}
