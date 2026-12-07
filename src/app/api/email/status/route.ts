import { NextResponse } from "next/server";

import {
  hasEmailFrom,
  hasResendApiKey,
  isEmailConfigured,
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

  let mode: "live" | "demo" | "missing_from" = "demo";
  if (configured) mode = "live";
  else if (hasKey && !hasFrom) mode = "missing_from";

  return NextResponse.json({
    configured,
    hasResendApiKey: hasKey,
    hasEmailFrom: hasFrom,
    hasResendFromEmail,
    hasEmailFromEnv,
    fromSource: hasResendFromEmail
      ? "RESEND_FROM_EMAIL"
      : hasEmailFromEnv
        ? "EMAIL_FROM"
        : null,
    provider: "resend",
    mode,
  });
}
