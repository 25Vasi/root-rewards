import { NextResponse } from "next/server";

import {
  getEmailFrom,
  getEmailFromSource,
  hasEmailFrom,
  hasResendApiKey,
  isEmailConfigured,
  isTestOrPersonalFromAddress,
} from "@/lib/email/config";

/**
 * Debug: whether Resend + From are present.
 * Booleans only — never returns API key or From value.
 */
export async function GET() {
  const hasKey = hasResendApiKey();
  const hasFrom = hasEmailFrom();
  const configured = isEmailConfigured();
  const hasResendFromEmail = Boolean(process.env.RESEND_FROM_EMAIL?.trim());
  const hasEmailFromEnv = Boolean(process.env.EMAIL_FROM?.trim());
  const from = getEmailFrom();

  let mode: "live" | "demo" | "missing_from" = "demo";
  if (configured) mode = "live";
  else if (hasKey && !hasFrom) mode = "missing_from";

  return NextResponse.json({
    configured,
    hasResendApiKey: hasKey,
    hasEmailFrom: hasFrom,
    hasEmailFromEnv,
    hasResendFromEmail,
    // Prefer EMAIL_FROM; RESEND_FROM_EMAIL is fallback only.
    fromSource: getEmailFromSource(),
    // True when From is Gmail or resend.dev — Resend would only deliver to
    // the account owner. The address itself is not returned.
    fromIsTestOrPersonal: from ? isTestOrPersonalFromAddress(from) : null,
    provider: "resend",
    mode,
  });
}
