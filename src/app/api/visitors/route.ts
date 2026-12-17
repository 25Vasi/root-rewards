import { NextRequest, NextResponse } from "next/server";

import { recordVisitorDay } from "@/lib/visitor-counts-store";
import {
  VISITOR_COOKIE_MAX_AGE,
  VISITOR_COOKIE_NAME,
  visitorCookieSecure,
  visitorDayKey,
  visitorVisitPlan,
} from "@/lib/visitor-counts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

function isPrefetch(request: NextRequest): boolean {
  const purpose =
    `${request.headers.get("purpose") ?? ""} ${request.headers.get("sec-purpose") ?? ""}`.toLowerCase();
  if (purpose.includes("prefetch")) return true;
  return Boolean(request.headers.get("next-router-prefetch"));
}

function json(body: { ok: boolean; counted: boolean }, status = 200) {
  return NextResponse.json(body, { status, headers: noStore });
}

/**
 * Count one unique browser per London day on public pages.
 * The body is ignored. Nothing from the request is stored except the day total.
 */
export async function POST(request: NextRequest) {
  const today = visitorDayKey(new Date());
  const plan = visitorVisitPlan({
    cookieDay: request.cookies.get(VISITOR_COOKIE_NAME)?.value,
    today,
    userAgent: request.headers.get("user-agent"),
    prefetch: isPrefetch(request),
  });

  if (plan.count) {
    try {
      await recordVisitorDay(today);
    } catch (err) {
      console.error(
        "[visitors] record failed",
        err instanceof Error ? err.message : err
      );
      return json({ ok: false, counted: false }, 503);
    }
  }

  const response = json({ ok: true, counted: plan.count });
  if (plan.setCookie) {
    // Readable by the page so a later navigation can skip this request.
    // The value is the London date already counted, not an identifier.
    response.cookies.set(VISITOR_COOKIE_NAME, today, {
      path: "/",
      maxAge: VISITOR_COOKIE_MAX_AGE,
      sameSite: "lax",
      secure: visitorCookieSecure({
        forwardedProto: request.headers.get("x-forwarded-proto"),
        requestProtocol: request.nextUrl.protocol,
        nodeEnv: process.env.NODE_ENV,
      }),
      httpOnly: false,
    });
  }
  return response;
}

export function GET() {
  return NextResponse.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...noStore, Allow: "POST" } }
  );
}
