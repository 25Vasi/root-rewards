import { NextRequest, NextResponse } from "next/server";

import { recordAmazonClick } from "@/lib/amazon-click-counts-store";
import { isLikelyAutomatedVisit, visitorDayKey } from "@/lib/visitor-counts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

function isPrefetch(request: NextRequest): boolean {
  const purpose =
    `${request.headers.get("purpose") ?? ""} ${request.headers.get("sec-purpose") ?? ""}`.toLowerCase();
  if (purpose.includes("prefetch")) return true;
  return Boolean(request.headers.get("next-router-prefetch"));
}

function sameOrigin(request: NextRequest): boolean {
  const expected = request.nextUrl.origin;
  const origin = request.headers.get("origin");
  if (origin) return origin === expected;
  const referer = request.headers.get("referer");
  if (!referer) return false;
  try {
    return new URL(referer).origin === expected;
  } catch {
    return false;
  }
}

function json(body: { ok: boolean; counted: boolean }, status = 200) {
  return NextResponse.json(body, { status, headers: noStore });
}

/**
 * Count one Amazon affiliate click-through.
 * The body is ignored. Nothing from the request is stored except the day total.
 */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request) || isPrefetch(request)) {
    return json({ ok: false, counted: false }, 400);
  }
  if (isLikelyAutomatedVisit(request.headers.get("user-agent"))) {
    return json({ ok: true, counted: false });
  }

  const today = visitorDayKey(new Date());
  try {
    await recordAmazonClick(today);
  } catch (err) {
    console.error(
      "[amazon-clicks] record failed",
      err instanceof Error ? err.message : err
    );
    return json({ ok: false, counted: false }, 503);
  }
  return json({ ok: true, counted: true });
}

export function GET() {
  return NextResponse.json(
    { error: "Method not allowed." },
    { status: 405, headers: { ...noStore, Allow: "POST" } }
  );
}
