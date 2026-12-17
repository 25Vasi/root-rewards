import { NextResponse } from "next/server";

import { isAdminUser } from "@/lib/admin";
import { listAdminDirectoryUsers } from "@/lib/admin-directory-users-server";
import { searchAdminUsersByEmail } from "@/lib/admin-user-search";
import { getAdminFirestore } from "@/lib/firebase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/**
 * Admin users:
 * - `?q=` → overview quick search by email (existing)
 * - no `q` → full Users directory from Firestore `users`
 */
export async function GET(request: Request) {
  const email =
    request.headers.get("x-admin-email")?.trim() ||
    new URL(request.url).searchParams.get("email")?.trim() ||
    "";
  if (!isAdminUser(email)) {
    return NextResponse.json(
      { error: "Forbidden." },
      { status: 403, headers: noStore }
    );
  }

  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query) {
    const users = await searchAdminUsersByEmail(query);
    return NextResponse.json({ users }, { headers: noStore });
  }

  const configured = Boolean(getAdminFirestore());
  const users = await listAdminDirectoryUsers();
  return NextResponse.json(
    {
      users,
      source: configured ? "firestore" : "unconfigured",
      ...(configured
        ? {}
        : {
            error:
              "Firebase Admin is not configured (set FIREBASE_SERVICE_ACCOUNT).",
          }),
    },
    { headers: noStore }
  );
}
