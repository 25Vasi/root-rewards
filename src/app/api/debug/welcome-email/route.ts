import { NextResponse } from "next/server";

import { sendWelcomeEmail } from "@/lib/email/sendWelcomeEmail";
import { validateEmail, validateName } from "@/lib/validation";

/** Resend needs Node (not Edge). */
export const runtime = "nodejs";

/**
 * Protected debug send for welcome email.
 *
 * Requires header `x-welcome-email-debug-secret` matching env
 * `WELCOME_EMAIL_DEBUG_SECRET`.
 *
 * Disabled in production unless `WELCOME_EMAIL_DEBUG_SECRET` is set.
 * In non-production, the secret env must still be set and match.
 */
export async function POST(request: Request) {
  const secret = process.env.WELCOME_EMAIL_DEBUG_SECRET?.trim();
  const vercelEnv = process.env.VERCEL_ENV ?? "development";

  if (vercelEnv === "production" && !secret) {
    return NextResponse.json(
      { error: "Debug welcome email is disabled in production." },
      { status: 404 }
    );
  }

  if (!secret) {
    return NextResponse.json(
      {
        error:
          "WELCOME_EMAIL_DEBUG_SECRET is not set. Set it to enable this route.",
      },
      { status: 403 }
    );
  }

  const provided = request.headers.get("x-welcome-email-debug-secret")?.trim();
  if (!provided || provided !== secret) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const raw = body as { email?: string; name?: string; userId?: string };
  const emailResult = validateEmail(String(raw.email ?? ""));
  if (!emailResult.ok) {
    return NextResponse.json({ error: emailResult.error }, { status: 400 });
  }

  const userId = String(raw.userId ?? "").trim() || `debug_${Date.now()}`;
  const nameResult = validateName(String(raw.name ?? ""), {
    required: false,
    max: 80,
    label: "Name",
  });

  const result = await sendWelcomeEmail({
    to: emailResult.value,
    name: nameResult.ok ? nameResult.value : null,
    userId,
    signupMethod: "debug",
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status && result.status >= 400 ? result.status : 502 }
    );
  }

  if ("skipped" in result) {
    return NextResponse.json({ ok: true, skipped: true, reason: result.reason });
  }

  return NextResponse.json({
    ok: true,
    mode: result.mode,
    id: result.id,
  });
}
