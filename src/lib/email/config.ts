import "server-only";

import { getAppUrl } from "@/lib/app-url";

/** True when RESEND_API_KEY looks like a Resend secret. */
export function hasResendApiKey(): boolean {
  const key = process.env.RESEND_API_KEY?.trim();
  return Boolean(key && key.startsWith("re_"));
}

/**
 * Production From address.
 * Primary: RESEND_FROM_EMAIL (verified domain).
 * Fallback: EMAIL_FROM (already used by other transactional mail).
 * Expected: Forest Buddies <noreply@forestbuddies.com>
 */
export function getEmailFrom(): string | null {
  const primary = process.env.RESEND_FROM_EMAIL?.trim();
  if (primary) return primary;
  const fallback = process.env.EMAIL_FROM?.trim();
  return fallback || null;
}

export function hasEmailFrom(): boolean {
  return Boolean(getEmailFrom());
}

/** Live sends require API key + RESEND_FROM_EMAIL (or EMAIL_FROM fallback). */
export function isEmailConfigured(): boolean {
  return hasResendApiKey() && hasEmailFrom();
}

export function getAppUrlForEmail(): string {
  return getAppUrl();
}

export type EmailSendResult =
  | { ok: true; mode: "live"; id: string }
  | { ok: true; mode: "demo"; id: string }
  | { ok: false; error: string };
