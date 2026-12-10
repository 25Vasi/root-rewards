import { NextResponse } from "next/server";

import { isAdminUser } from "@/lib/admin";
import {
  logWelcomeSkipped,
  sendWelcomeEmail,
  type WelcomeSignupMethod,
} from "@/lib/email/sendWelcomeEmail";
import {
  getWelcomeEmailDedupeStatus,
  markWelcomeEmailSentDurable,
} from "@/lib/email/welcome-dedupe";
import { verifyFirebaseIdToken } from "@/lib/firebase/admin";
import { validateEmail, validateName } from "@/lib/validation";

/** Resend needs Node (not Edge). Default in Next 15 App Router is nodejs. */
export const runtime = "nodejs";

/**
 * Soft dedupe within one warm instance, keyed by Firebase uid only.
 * Never key by email — recreated accounts reuse email with a new uid and must
 * still receive a welcome. Durable dedupe is welcomeEmail* on the user profile
 * (server-side Admin/REST write after first successful send).
 */
const welcomedByUid = new Set<string>();

const ALLOWED_SIGNUP_METHODS = new Set<WelcomeSignupMethod>([
  "email_password",
  "google",
]);

function parseSignupMethod(raw: unknown): WelcomeSignupMethod | null {
  const v = String(raw ?? "").trim();
  if (v === "email_password" || v === "google") return v;
  return null;
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization")?.trim() || "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  return token || null;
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
    kind?: string;
    template?: string;
    purpose?: string;
  };

  // Seller application / approval must never hit the welcome route.
  const purpose = String(raw.purpose ?? raw.kind ?? raw.template ?? "")
    .trim()
    .toLowerCase();
  if (
    purpose.includes("seller") ||
    purpose.includes("application") ||
    purpose.includes("approved")
  ) {
    console.warn("[email] welcome rejected — seller flow must use seller routes", {
      purpose: purpose || null,
    });
    return NextResponse.json(
      {
        error:
          "Seller application emails use /api/email/seller-application or /api/email/seller-approved — not welcome.",
      },
      { status: 400 }
    );
  }

  // Loud entry log so Vercel shows the route was hit even before validation.
  console.info("[email] welcome received", {
    hasEmail: Boolean(raw.email),
    hasUserId: Boolean(raw.userId),
    signupMethod: String(raw.signupMethod ?? "") || null,
    template: "welcome",
  });

  const idToken = bearerToken(request);
  if (!idToken) {
    logWelcomeSkipped("missing_id_token", {
      userId: String(raw.userId ?? "").trim() || null,
      to: String(raw.email ?? "").trim().toLowerCase() || null,
    });
    return NextResponse.json(
      { error: "Authorization Bearer ID token is required." },
      { status: 401 }
    );
  }

  const verified = await verifyFirebaseIdToken(idToken);
  if (!verified) {
    logWelcomeSkipped("invalid_id_token", {
      userId: String(raw.userId ?? "").trim() || null,
    });
    return NextResponse.json(
      { error: "Invalid or expired ID token." },
      { status: 401 }
    );
  }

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

  // Body uid + email must match the verified token (never spoof recipient).
  if (userId !== verified.uid) {
    logWelcomeSkipped("uid_mismatch", {
      userId,
      tokenUid: verified.uid,
      to: emailResult.value,
    });
    return NextResponse.json(
      { error: "userId does not match authenticated user." },
      { status: 403 }
    );
  }

  const tokenEmail = verified.email?.trim().toLowerCase() || null;
  if (!tokenEmail || tokenEmail !== emailResult.value) {
    logWelcomeSkipped("email_mismatch", {
      userId,
      to: emailResult.value,
      tokenEmail,
    });
    return NextResponse.json(
      {
        error:
          "email does not match the authenticated user's verified ID token.",
      },
      { status: 403 }
    );
  }

  const signupMethod = parseSignupMethod(raw.signupMethod);
  if (!signupMethod || !ALLOWED_SIGNUP_METHODS.has(signupMethod)) {
    logWelcomeSkipped("not_signup_path", {
      userId,
      to: emailResult.value,
      signupMethod: String(raw.signupMethod ?? "") || null,
    });
    return NextResponse.json(
      {
        error:
          "Welcome email is only allowed immediately after signup (email_password or google).",
        skipped: true,
        reason: "not_signup_path",
      },
      { status: 403 }
    );
  }

  const nameResult = validateName(String(raw.name ?? ""), {
    required: false,
    max: 80,
    label: "Name",
  });

  const dedupeKey = userId.toLowerCase();
  // Signup email from verified token — never ADMIN_EMAIL / env override.
  const to = emailResult.value;

  if (isAdminUser(to)) {
    logWelcomeSkipped("admin_email", {
      userId: dedupeKey,
      to,
      signupMethod,
    });
    return NextResponse.json({
      ok: true,
      skipped: true,
      reason: "admin_email",
    });
  }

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
    return NextResponse.json({
      ok: true,
      skipped: true,
      reason: "warm_instance_soft_dedupe",
    });
  }

  const durable = await getWelcomeEmailDedupeStatus(userId, idToken);
  if (durable.alreadySent) {
    welcomedByUid.add(dedupeKey);
    logWelcomeSkipped("already_sent", {
      userId: dedupeKey,
      to,
      backend: durable.backend,
      sentAt: durable.welcomeEmailSentAt,
      id: durable.welcomeEmailId,
      mode: durable.welcomeEmailMode,
    });
    return NextResponse.json({
      ok: true,
      skipped: true,
      reason: "already_sent",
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
    logWelcomeSkipped(result.reason || "send_skipped", {
      userId: dedupeKey,
      to,
    });
    return NextResponse.json({
      ok: true,
      skipped: true,
      reason: result.reason,
    });
  }

  const mark = await markWelcomeEmailSentDurable({
    uid: userId,
    welcomeEmailId: result.id,
    welcomeEmailMode: result.mode,
    idToken,
  });
  if (!mark.ok) {
    console.warn("[email] welcome durable mark failed after send", {
      userId: dedupeKey,
      to,
      mode: result.mode,
      id: result.id,
      backend: mark.backend,
      error: mark.error ?? null,
    });
  } else if (mark.alreadySent) {
    // Another writer won the race after our send — still treat as success.
    logWelcomeSkipped("already_sent_after_send", {
      userId: dedupeKey,
      to,
      backend: mark.backend,
    });
  }

  welcomedByUid.add(dedupeKey);
  console.info("[email] welcome succeeded", {
    userId: dedupeKey,
    to,
    signupMethod,
    mode: result.mode,
    id: result.id,
    durableBackend: mark.backend,
    durableMarked: mark.ok && !mark.alreadySent,
  });
  return NextResponse.json({
    ok: true,
    mode: result.mode,
    id: result.id,
  });
}
