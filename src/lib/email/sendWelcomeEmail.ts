import "server-only";

import { Resend } from "resend";

import {
  extractEmailAddress,
  getEmailFrom,
  getEmailFromSource,
  hasResendApiKey,
  isTestOrPersonalFromAddress,
} from "@/lib/email/config";
import {
  SELLER_APPLICATION_SUBJECT,
  SELLER_APPROVED_SUBJECT,
  WELCOME_EMAIL_SUBJECT,
  WELCOME_TEMPLATE,
} from "@/lib/email/kinds";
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

/**
 * Env keys that must NEVER redirect welcome mail away from the signup user.
 * Refuse these in production so a leftover test fixture cannot pin delivery
 * to a single inbox (historically the Resend account owner / admin Gmail).
 */
const FORBIDDEN_RECIPIENT_OVERRIDE_ENVS = [
  "WELCOME_EMAIL_TO",
  "WELCOME_EMAIL_FORCE_TO",
  "EMAIL_TO",
  "RESEND_TO",
  "FORCE_EMAIL_TO",
] as const;

function emailDomain(email: string): string {
  const at = email.lastIndexOf("@");
  return at >= 0 ? email.slice(at + 1).toLowerCase() : "unknown";
}

function logLine(
  event: "attempt" | "succeeded" | "failed" | "skipped" | "config",
  payload: Record<string, unknown>
): void {
  // Filterable in Vercel: [email] welcome attempt|succeeded|failed|…
  console.info(`[email] welcome ${event}`, payload);
}

/** Primary: EMAIL_FROM. Fallback: RESEND_FROM_EMAIL. */
export function resolveWelcomeFromAddress(): string | null {
  return getEmailFrom();
}

function forbiddenRecipientOverride(): string | null {
  for (const key of FORBIDDEN_RECIPIENT_OVERRIDE_ENVS) {
    const value = process.env[key]?.trim();
    if (value) return key;
  }
  return null;
}

/**
 * Resolve the Resend `to` address for a welcome.
 * Always the signup email from the request — never admin, never From,
 * never an env override fixture.
 */
export function resolveWelcomeRecipient(signupEmail: string): {
  ok: true;
  to: string;
} | {
  ok: false;
  error: string;
  status: number;
} {
  const overrideEnv = forbiddenRecipientOverride();
  if (overrideEnv && process.env.VERCEL_ENV === "production") {
    return {
      ok: false,
      error: `${overrideEnv} must not be set in production — welcome emails go to the new user's signup address only.`,
      status: 503,
    };
  }

  const to = signupEmail.trim().toLowerCase();
  if (!to || !to.includes("@")) {
    return { ok: false, error: "Invalid recipient email.", status: 400 };
  }

  return { ok: true, to };
}

/**
 * Server-only welcome send via Resend SDK.
 * Never throws into signup — callers always get a result object.
 * Checks Resend `{ data, error }` (SDK often does not throw on API errors).
 *
 * Recipient is always `opts.to` (the new user's signup email). There is no
 * hardcoded admin / test inbox path.
 */
export async function sendWelcomeEmail(opts: {
  to: string;
  name?: string | null;
  userId: string;
  signupMethod: WelcomeSignupMethod;
}): Promise<WelcomeEmailResult> {
  const userId = opts.userId.trim();
  const recipient = resolveWelcomeRecipient(opts.to);

  if (!recipient.ok) {
    logLine("failed", {
      userId: userId || null,
      to: opts.to.trim().toLowerCase() || null,
      signupMethod: opts.signupMethod,
      error: recipient.error,
      status: recipient.status,
    });
    return {
      ok: false,
      error: recipient.error,
      status: recipient.status,
    };
  }

  const { to } = recipient;

  logLine("attempt", {
    userId: userId || null,
    to,
    emailDomain: emailDomain(to),
    signupMethod: opts.signupMethod,
    template: WELCOME_TEMPLATE,
    vercelEnv: process.env.VERCEL_ENV ?? null,
  });

  const keyPresent = hasResendApiKey();
  const from = resolveWelcomeFromAddress();
  const fromSource = getEmailFromSource();
  logLine("config", {
    resendApiKeyPresent: keyPresent,
    fromSource,
    fromAddress: from,
    fromIsTestOrPersonal: from ? isTestOrPersonalFromAddress(from) : null,
    template: WELCOME_TEMPLATE,
  });

  if (!userId) {
    logLine("failed", {
      to,
      template: WELCOME_TEMPLATE,
      error: "userId is required.",
      status: 400,
    });
    return { ok: false, error: "userId is required.", status: 400 };
  }

  if (!keyPresent) {
    const message =
      "RESEND_API_KEY is missing or invalid. Set a re_… key in Vercel.";
    if (process.env.VERCEL_ENV === "production") {
      logLine("failed", {
        to,
        userId,
        template: WELCOME_TEMPLATE,
        error: message,
        status: 503,
      });
      return { ok: false, error: message, status: 503 };
    }
    // Non-production: demo id so local signup can complete without Resend.
    const id = `demo_${Date.now().toString(36)}`;
    logLine("succeeded", {
      mode: "demo",
      id,
      userId,
      to,
      template: WELCOME_TEMPLATE,
      emailDomain: emailDomain(to),
    });
    return { ok: true, mode: "demo", id };
  }

  if (!from) {
    const message =
      "EMAIL_FROM is missing (RESEND_FROM_EMAIL fallback also empty). Set EMAIL_FROM to a verified domain address, e.g. Forest Buddies <noreply@forestbuddies.com>.";
    logLine("failed", {
      to,
      userId,
      error: message,
      status: 503,
    });
    return { ok: false, error: message, status: 503 };
  }

  // Personal Gmail / resend.dev From → Resend only delivers to the account
  // owner. Refuse in production so we never silently "succeed" only for that
  // one inbox while other signups get 403s (or look like a hardcoded to).
  if (
    process.env.VERCEL_ENV === "production" &&
    isTestOrPersonalFromAddress(from)
  ) {
    const message =
      `EMAIL_FROM (${extractEmailAddress(from)}) is a personal/test sender. Resend will only deliver to the account owner inbox. Set EMAIL_FROM to a verified domain address such as Forest Buddies <noreply@forestbuddies.com>.`;
    logLine("failed", {
      to,
      userId,
      fromAddress: from,
      error: message,
      status: 503,
    });
    return { ok: false, error: message, status: 503 };
  }

  try {
    const resend = new Resend(process.env.RESEND_API_KEY!.trim());
    const content = welcomeEmailHtml({ name: opts.name });
    // Guard: this path is signup-only — never emit seller application subjects.
    const subject = `${content.subject}`;
    const sellerSubjects = new Set<string>([
      SELLER_APPLICATION_SUBJECT,
      SELLER_APPROVED_SUBJECT,
    ]);
    if (
      subject !== WELCOME_EMAIL_SUBJECT ||
      sellerSubjects.has(subject) ||
      /seller application/i.test(subject)
    ) {
      const message =
        "Welcome email refused — subject/template mismatch (seller subjects are separate).";
      logLine("failed", {
        to,
        userId,
        template: WELCOME_TEMPLATE,
        error: message,
        status: 500,
      });
      return { ok: false, error: message, status: 500 };
    }
    // Recipient is always the signup email — never ADMIN_EMAIL / From / env override.
    const { data, error } = await resend.emails.send({
      from,
      to: [to],
      subject: content.subject,
      html: content.html,
      text: content.text,
      tags: [
        { name: "kind", value: "welcome" },
        { name: "template", value: WELCOME_TEMPLATE },
      ],
    });

    if (error || !data?.id) {
      const message =
        error?.message ?? "Email provider rejected the message.";
      const status =
        (error as { statusCode?: number } | null)?.statusCode ?? 502;
      const ownerOnly =
        /only send testing emails to your own email address/i.test(message);
      logLine("failed", {
        to,
        userId,
        name: error?.name ?? "ResendError",
        error: message,
        status,
        ownerOnlyRestriction: ownerOnly,
        hint: ownerOnly
          ? "Set EMAIL_FROM to a verified domain (noreply@forestbuddies.com). Do not rewrite `to` to the account owner."
          : undefined,
      });
      return {
        ok: false,
        error: ownerOnly
          ? `${message} Fix: use a verified-domain EMAIL_FROM; keep sending to the signup user (${to}), not the Resend account owner.`
          : message,
        status,
      };
    }

    logLine("succeeded", {
      mode: "live",
      id: data.id,
      userId,
      to,
      template: WELCOME_TEMPLATE,
      emailDomain: emailDomain(to),
    });
    return { ok: true, mode: "live", id: data.id };
  } catch (err) {
    // Never throw into signup — surface as failed result.
    const message =
      err instanceof Error ? err.message : "Email send failed.";
    logLine("failed", {
      to,
      userId,
      name: err instanceof Error ? err.name : "Error",
      error: message,
      status: 500,
    });
    return {
      ok: false,
      error: message,
      status: 500,
    };
  }
}

export function logWelcomeSkipped(
  reason: string,
  extra?: Record<string, unknown>
) {
  logLine("skipped", { reason, ...extra });
}
