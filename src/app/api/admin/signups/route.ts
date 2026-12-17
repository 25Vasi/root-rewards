import { NextResponse } from "next/server";

import { isAdminUser } from "@/lib/admin";
import { listRecentSignups } from "@/lib/admin-recent-signups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/** Newest account sign-ups for the admin overview activity list. */
export async function GET(request: Request) {
  const email = request.headers.get("x-admin-email")?.trim() || "";
  if (!isAdminUser(email)) {
    return NextResponse.json(
      { error: "Forbidden." },
      { status: 403, headers: noStore }
    );
  }

  const signups = await listRecentSignups(12);
  return NextResponse.json({ signups }, { headers: noStore });
}
