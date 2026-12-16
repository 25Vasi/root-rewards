import "server-only";

import { getAppUrl } from "@/lib/app-url";

/** True when RESEND_API_KEY looks like a Resend secret. */
export function hasResendApiKey(): boolean {
  const key = process.env.RESEND_API_KEY?.trim();
  return Boolean(key && key.startsWith("re_"));
}

export type EmailFromSource = "EMAIL_FROM" | "RESEND_FROM_EMAIL";

/**
 * Production From address.
 * Primary: EMAIL_FROM (product-wide / what ops already set on Vercel).
 * Fallback: RESEND_FROM_EMAIL (optional alias).
 * Expected: Forest Buddies <noreply@forestbuddies.com>
 *
 * Personal Gmail / resend.dev test senders only deliver to the Resend
 * account owner — never use those as From for real signup welcomes.
 */
export function getEmailFrom(): string | null {
  const primary = process.env.EMAIL_FROM?.trim();
  if (primary) return primary;
  const fallback = process.env.RESEND_FROM_EMAIL?.trim();
  return fallback || null;
}

export function getEmailFromSource(): EmailFromSource | null {
  if (process.env.EMAIL_FROM?.trim()) return "EMAIL_FROM";
  if (process.env.RESEND_FROM_EMAIL?.trim()) return "RESEND_FROM_EMAIL";
  return null;
}

export function hasEmailFrom(): boolean {
  return Boolean(getEmailFrom());
}

/** Live sends require API key + EMAIL_FROM (or RESEND_FROM_EMAIL fallback). */
export function isEmailConfigured(): boolean {
  return hasResendApiKey() && hasEmailFrom();
}

/**
 * Extract the bare address from `Name <addr@host>` or `addr@host`.
 */
export function extractEmailAddress(fromOrTo: string): string {
  const trimmed = fromOrTo.trim();
  const angle = trimmed.match(/<([^>]+)>/);
  return (angle?.[1] ?? trimmed).trim().toLowerCase();
}

/**
 * Resend only delivers beyond the account owner when From uses a verified
 * domain. Personal Gmail and onboarding@resend.dev are test senders — using
 * them makes every successful welcome appear to "only go to" the account
 * inbox (e.g. cvasi.crisan@gmail.com).
 */
export function isTestOrPersonalFromAddress(from: string): boolean {
  const addr = extractEmailAddress(from);
  if (!addr.includes("@")) return true;
  const domain = addr.slice(addr.lastIndexOf("@") + 1);
  if (domain === "resend.dev") return true;
  if (domain === "gmail.com" || domain === "googlemail.com") return true;
  return false;
}

/**
 * One mailbox. Rejects display names, lists, and header injection so a
 * send cannot be copied to a second address (admin, hardcoded, or otherwise).
 */
export function normalizeSingleRecipient(raw: string): string | null {
  const to = raw.trim().toLowerCase();
  if (!to || to.length > 320) return null;
  if (/[\s,;<>()[\]"]/.test(to)) return null;
  const at = to.indexOf("@");
  if (at <= 0 || at !== to.lastIndexOf("@")) return null;
  const domain = to.slice(at + 1);
  if (!domain.includes(".") || domain.startsWith(".") || domain.endsWith(".")) {
    return null;
  }
  return to;
}

export function emailDomain(address: string): string | null {
  const at = address.lastIndexOf("@");
  return at >= 0 ? address.slice(at + 1).toLowerCase() : null;
}

/**
 * Resend delivers a personal Gmail or onboarding@resend.dev From only to the
 * account owner. Refuse that in production for every live send.
 * Returns null when the From may be used.
 */
export function personalFromProductionError(from: string): string | null {
  if (process.env.VERCEL_ENV !== "production") return null;
  if (!isTestOrPersonalFromAddress(from)) return null;
  return `EMAIL_FROM (${extractEmailAddress(from)}) is a personal/test sender. Resend will only deliver to the account owner inbox. Set EMAIL_FROM to a verified domain address such as Forest Buddies <noreply@forestbuddies.com>.`;
}

export function getAppUrlForEmail(): string {
  return getAppUrl();
}

export type EmailSendResult =
  | { ok: true; mode: "live"; id: string }
  | { ok: true; mode: "demo"; id: string }
  | { ok: false; error: string };
