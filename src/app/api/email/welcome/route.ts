import { NextResponse } from "next/server";

import { sendWelcomeEmail } from "@/lib/email/messages";
import { validateEmail, validateName } from "@/lib/validation";

/** Resend needs Node (not Edge). Default in Next 15 App Router is nodejs. */
export const runtime = "nodejs";

/**
 * Soft dedupe within one warm instance, keyed by Firebase uid only.
 * Never key by email — recreated accounts reuse email with a new uid and must
 * still receive a welcome. Durable dedupe is welcomeEmail* on the user profile.
 */
const welcomedByUid = new Set<string>();

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    console.warn("[email] welcome attempt rejected — invalid JSON");
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const raw = body as { email?: string; name?: string; userId?: string };
  const emailResult = validateEmail(String(raw.email ?? ""));
  if (!emailResult.ok) {
    console.warn("[email] welcome attempt rejected — invalid email", {
      userId: String(raw.userId ?? "").trim() || null,
      error: emailResult.error,
    });
    return NextResponse.json({ error: emailResult.error }, { status: 400 });
  }

  const userId = String(raw.userId ?? "").trim();
  if (!userId) {
    // Require uid so soft dedupe cannot fall back to email and block recreations.
    console.warn("[email] welcome attempt rejected — missing userId", {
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

  const dedupeKey = userId.toLowerCase();
  // Always visible in Vercel logs when the client reached this route.
  console.info("[email] welcome attempt", {
    userId: dedupeKey,
    to: emailResult.value,
    hasName: Boolean(nameResult.ok && nameResult.value),
    vercelEnv: process.env.VERCEL_ENV ?? "unknown",
  });

  if (welcomedByUid.has(dedupeKey)) {
    console.info("[email] welcome soft-skipped (already sent this instance)", {
      userId: dedupeKey,
      to: emailResult.value,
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
  });

  if (!result.ok) {
    // Do not mark as welcomed — client retries via ensureWelcomeEmail.
    console.error("[email] welcome send failed", {
      userId: dedupeKey,
      to: emailResult.value,
      error: result.error,
    });
    return NextResponse.json({ error: result.error }, { status: 502 });
  }

  welcomedByUid.add(dedupeKey);
  console.info("[email] welcome send succeeded", {
    userId: dedupeKey,
    to: emailResult.value,
    mode: result.mode,
    id: result.id,
  });
  return NextResponse.json({
    ok: true,
    mode: result.mode,
    id: result.id,
  });
}
