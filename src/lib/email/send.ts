import "server-only";

import { mkdirSync, appendFileSync, existsSync } from "fs";
import path from "path";
import { Resend } from "resend";

import {
  getEmailFrom,
  hasResendApiKey,
  type EmailSendResult,
} from "@/lib/email/config";
import {
  assertSellerSubjectNotWelcome,
  isWelcomeEmailSubject,
  type SellerEmailKind,
} from "@/lib/email/kinds";

let resendSingleton: Resend | null = null;

function getResend(): Resend {
  if (!resendSingleton) {
    resendSingleton = new Resend(process.env.RESEND_API_KEY!.trim());
  }
  return resendSingleton;
}

function logDemoEmail(payload: {
  to: string;
  subject: string;
  text: string;
  kind: string;
}): string {
  const id = `demo_${Date.now().toString(36)}`;
  const entry = {
    id,
    at: new Date().toISOString(),
    kind: payload.kind,
    to: payload.to,
    subject: payload.subject,
    text: payload.text.slice(0, 2000),
  };
  console.info("[email:demo]", entry);
  try {
    const dir = path.join(process.cwd(), ".data");
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    appendFileSync(
      path.join(dir, "email-log.jsonl"),
      `${JSON.stringify(entry)}\n`,
      "utf8"
    );
  } catch {
    // ignore read-only FS
  }
  return id;
}

export async function sendTransactionalEmail(opts: {
  to: string;
  subject: string;
  html: string;
  text: string;
  kind: string;
  /** Stable template name for Vercel logs (seller_* must never be welcome). */
  template?: string;
  replyTo?: string;
}): Promise<EmailSendResult> {
  const to = opts.to.trim().toLowerCase();
  if (!to || !to.includes("@")) {
    return { ok: false, error: "Invalid recipient email." };
  }

  const template = opts.template ?? opts.kind;
  const sellerKind =
    opts.kind === "seller_application" ||
    opts.kind === "seller_approved" ||
    opts.kind === "product_live"
      ? (opts.kind as SellerEmailKind)
      : null;

  // Hard guard: seller flows must never reuse the signup welcome subject.
  if (sellerKind) {
    const collision = assertSellerSubjectNotWelcome(sellerKind, opts.subject);
    if (collision) {
      console.error(`[email] ${sellerKind} refused`, {
        to,
        template,
        error: collision,
      });
      return { ok: false, error: collision };
    }
  } else if (
    opts.kind !== "welcome" &&
    isWelcomeEmailSubject(opts.subject) &&
    (opts.kind.includes("seller") || template.includes("seller"))
  ) {
    const error =
      "Refusing send — seller-related kind cannot use the welcome subject.";
    console.error("[email] refused welcome subject reuse", {
      to,
      kind: opts.kind,
      template,
      error,
    });
    return { ok: false, error };
  }

  // Demo path when Resend is not configured (local / preview without keys).
  // Never silently "succeed" in production — that durable-marks welcome as demo
  // with no inbox delivery and blocks later live retries once an id is stored.
  if (!hasResendApiKey()) {
    if (process.env.VERCEL_ENV === "production") {
      console.error(
        "[email] RESEND_API_KEY missing in production — refusing send",
        { kind: opts.kind, template, to }
      );
      return {
        ok: false,
        error:
          "RESEND_API_KEY is not configured in production. Set a re_… key in Vercel.",
      };
    }
    const id = logDemoEmail({
      to,
      subject: opts.subject,
      text: opts.text,
      kind: opts.kind,
    });
    console.info("[email] sent", {
      kind: opts.kind,
      template,
      id,
      to,
      mode: "demo",
    });
    return { ok: true, mode: "demo", id };
  }

  const from = getEmailFrom();
  if (!from) {
    console.error(
      "[email] EMAIL_FROM is missing — refusing to send. Set EMAIL_FROM to e.g. Forest Buddies <noreply@forestbuddies.com> (RESEND_FROM_EMAIL is optional fallback)."
    );
    return {
      ok: false,
      error:
        "EMAIL_FROM is not configured (RESEND_FROM_EMAIL fallback also empty). Set EMAIL_FROM to Forest Buddies <noreply@forestbuddies.com>.",
    };
  }

  try {
    const resend = getResend();
    const { data, error } = await resend.emails.send({
      from,
      to: [to],
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
      tags: [
        { name: "kind", value: opts.kind.slice(0, 40) },
        { name: "template", value: template.slice(0, 40) },
      ],
    });

    if (error || !data?.id) {
      console.error("[email] Resend error", { error, template, to });
      return {
        ok: false,
        error: error?.message ?? "Email provider rejected the message.",
      };
    }

    console.info("[email] sent", {
      kind: opts.kind,
      template,
      id: data.id,
      to,
      mode: "live",
    });
    return { ok: true, mode: "live", id: data.id };
  } catch (err) {
    console.error("[email] send failed", { err, template, to });
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Email send failed.",
    };
  }
}
