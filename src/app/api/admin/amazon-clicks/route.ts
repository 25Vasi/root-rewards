import { NextResponse } from "next/server";

import { isAdminUser } from "@/lib/admin";
import { AMAZON_CLICK_COUNTS_NOTE } from "@/lib/amazon-click-counts";
import { readAmazonClickSummary } from "@/lib/amazon-click-counts-store";
import { VISITOR_TIME_ZONE } from "@/lib/visitor-counts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/** Admin overview: today's Amazon clicks and the last 7 London days. */
export async function GET(request: Request) {
  const email = request.headers.get("x-admin-email")?.trim() || "";
  if (!isAdminUser(email)) {
    return NextResponse.json(
      { error: "Forbidden." },
      { status: 403, headers: noStore }
    );
  }

  try {
    const summary = await readAmazonClickSummary(new Date());
    return NextResponse.json(
      {
        today: summary.today,
        last7Days: summary.last7Days,
        timeZone: VISITOR_TIME_ZONE,
        storage: summary.storage,
        note: AMAZON_CLICK_COUNTS_NOTE,
      },
      { headers: noStore }
    );
  } catch (err) {
    console.error(
      "[admin] Amazon click counts failed",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { error: "Could not load Amazon click counts." },
      { status: 503, headers: noStore }
    );
  }
}
