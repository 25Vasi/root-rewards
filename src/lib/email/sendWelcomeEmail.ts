import "server-only";

import { Resend } from "resend";

import { welcomeEmailHtml } from "@/lib/email/templates";

export type WelcomeEmailResult =
  | { ok: true; mode: "live"; id: string }
  | { ok: true; mode: "demo"; id: string }
  | { ok: true; skipped: true; reason: string }
  | { ok: false; error: string; status?: number };

export type WelcomeSignupMethod =
  | "email_password"
  | "google"
  | "auth_bootstrap"
  | "debug";

function emailDomain(email: string): string {
  const at = email.lastIndexOf("@");
  return at >= 0 ? email.slice(at + 1).toLowerCase() : "unknown";
}

function logLine(
  event: "start" | "config" | "sent" | "failed" | "skipped",
  payload: Record<string, unknown>
): void {
  // Single-line JSON for Vercel log filters: [welcome-email] start|config|…
  console.info(
    `[welcome-email] ${event} ${JSON.stringify(payload)}`
  );
}

/** Primary: RESEND_FROM_EMAIL. Fallback: EMAIL_FROM (already used product-wide). */
export function resolveWelcomeFromAddress(): string | null {
  const primary = process.env.RESEND_FROM_EMAIL?.trim();
  if (primary) return primary;
  const fallback = process.env.EMAIL_FROM?.trim();
  return fallback || null;
}

function hasResendKey(): boolean {
  const key = process.env.RESEND_API_KEY?.trim();
  return Boolean(key && key.startsWith("re_"));
}

/**
 * Server-only welcome send via Resend SDK.
 * Never throws into signup — callers always get a result object.
 * Checks Resend `{ data, error }` (SDK often does not throw on API errors).
 */
export async function sendWelcomeEmail(opts: {
  to: string;
  name?: string | null;
  userId: string;
  signupMethod: WelcomeSignupMethod;
}): Promise<WelcomeEmailResult> {
  const to = opts.to.trim().toLowerCase();
  const userId = opts.userId.trim();

  logLine("start", {
    userId: userId || null,
    emailDomain: to.includes("@") ? emailDomain(to) : null,
    signupMethod: opts.signupMethod,
    VERCEL_ENV: process.env.VERCEL_ENV ?? null,
    VERCEL_URL: process.env.VERCEL_URL ?? null,
  });

  const keyPresent = hasResendKey();
  const from = resolveWelcomeFromAddress();
  logLine("config", {
    resendApiKeyPresent: keyPresent,
    fromAddress: from,
    fromSource: process.env.RESEND_FROM_EMAIL?.trim()
      ? "RESEND_FROM_EMAIL"
      : process.env.EMAIL_FROM?.trim()
        ? "EMAIL_FROM"
        : null,
  });

  if (!to || !to.includes("@")) {
    logLine("failed", {
      name: "ValidationError",
      message: "Invalid recipient email.",
      status: 400,
    });
    return { ok: false, error: "Invalid recipient email.", status: 400 };
  }

  if (!userId) {
    logLine("failed", {
      name: "ValidationError",
      message: "userId is required.",
      status: 400,
    });
    return { ok: false, error: "userId is required.", status: 400 };
  }

  if (!keyPresent) {
    const message =
      "RESEND_API_KEY is missing or invalid. Set a re_… key in Vercel.";
    console.error(`[welcome-email] config ${JSON.stringify({
      loud: true,
      missing: "RESEND_API_KEY",
      message,
    })}`);
    if (process.env.VERCEL_ENV === "production") {
      logLine("failed", {
        name: "ConfigError",
        message,
        status: 503,
      });
      return { ok: false, error: message, status: 503 };
    }
    // Non-production: demo id so local signup can complete without Resend.
    const id = `demo_${Date.now().toString(36)}`;
    logLine("sent", { mode: "demo", id, userId, emailDomain: emailDomain(to) });
    return { ok: true, mode: "demo", id };
  }

  if (!from) {
    const message =
      "RESEND_FROM_EMAIL is missing (EMAIL_FROM fallback also empty). Set RESEND_FROM_EMAIL to a verified domain address, e.g. Forest Buddies <noreply@forestbuddies.com>.";
    console.error(`[welcome-email] config ${JSON.stringify({
      loud: true,
      missing: "RESEND_FROM_EMAIL",
      message,
    })}`);
    logLine("failed", {
      name: "ConfigError",
      message,
      status: 503,
    });
    return { ok: false, error: message, status: 503 };
  }

  try {
    const resend = new Resend(process.env.RESEND_API_KEY!.trim());
    const content = welcomeEmailHtml({ name: opts.name });
    const { data, error } = await resend.emails.send({
      from,
      to: [to],
      subject: content.subject,
      html: content.html,
      text: content.text,
      tags: [{ name: "kind", value: "welcome" }],
    });

    if (error || !data?.id) {
      logLine("failed", {
        name: error?.name ?? "ResendError",
        message: error?.message ?? "Email provider rejected the message.",
        status: (error as { statusCode?: number } | null)?.statusCode ?? 502,
      });
      return {
        ok: false,
        error: error?.message ?? "Email provider rejected the message.",
        status: (error as { statusCode?: number } | null)?.statusCode ?? 502,
      };
    }

    logLine("sent", {
      mode: "live",
      id: data.id,
      userId,
      emailDomain: emailDomain(to),
    });
    return { ok: true, mode: "live", id: data.id };
  } catch (err) {
    // Never throw into signup — surface as failed result.
    logLine("failed", {
      name: err instanceof Error ? err.name : "Error",
      message: err instanceof Error ? err.message : "Email send failed.",
      status: 500,
    });
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Email send failed.",
      status: 500,
    };
  }
}

export function logWelcomeSkipped(reason: string, extra?: Record<string, unknown>) {
  logLine("skipped", { reason, ...extra });
}
