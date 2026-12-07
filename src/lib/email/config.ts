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

export function getAppUrlForEmail(): string {
  return getAppUrl();
}

export type EmailSendResult =
  | { ok: true; mode: "live"; id: string }
  | { ok: true; mode: "demo"; id: string }
  | { ok: false; error: string };
