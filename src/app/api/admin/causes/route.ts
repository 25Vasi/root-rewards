import { NextResponse } from "next/server";

import { isAdminUser } from "@/lib/admin";
import { listAdminCauseContributions } from "@/lib/stripe/list-admin-cause-gifts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/**
 * Admin overview: cause gifts from paid checkout and donation sessions.
 * An empty list is valid — cards stay at 0 until a gift is paid.
 */
export async function GET(request: Request) {
  const email = request.headers.get("x-admin-email")?.trim() || "";
  if (!isAdminUser(email)) {
    return NextResponse.json(
      { error: "Forbidden." },
      { status: 403, headers: noStore }
    );
  }

  try {
    const contributions = await listAdminCauseContributions();
    return NextResponse.json({ contributions }, { headers: noStore });
  } catch (err) {
    console.error(
      "[admin] cause gifts failed",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { error: "Could not load cause gifts." },
      { status: 502, headers: noStore }
    );
  }
}
