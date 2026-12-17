import { NextResponse } from "next/server";

import { isAdminUser } from "@/lib/admin";
import { searchAdminUsersByEmail } from "@/lib/admin-user-search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/** Admin overview quick search: users by email. */
export async function GET(request: Request) {
  const email = request.headers.get("x-admin-email")?.trim() || "";
  if (!isAdminUser(email)) {
    return NextResponse.json(
      { error: "Forbidden." },
      { status: 403, headers: noStore }
    );
  }

  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  const users = await searchAdminUsersByEmail(query);
  return NextResponse.json({ users }, { headers: noStore });
}
