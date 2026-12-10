import { NextResponse } from "next/server";

import {
  publicProductsFromShops,
  publicShopsFromApplications,
} from "@/lib/public-marketplace";
import { listStoredShopApplicationsDetailed } from "@/lib/shop-applications-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

/**
 * Public marketplace catalog from durable shopApplications.
 * Filters to approved shops with ≥1 approved listing. Strips seller email.
 * Works with stale rules that still allow collection read (Admin SDK preferred).
 */
export async function GET() {
  try {
    const result = await listStoredShopApplicationsDetailed(null);
    const shops = publicShopsFromApplications(result.applications);
    const products = publicProductsFromShops(shops);
    return NextResponse.json(
      {
        shops,
        products,
        backend: result.backend,
      },
      { headers: noStore }
    );
  } catch (err) {
    console.error("[marketplace] public list failed", err);
    return NextResponse.json(
      {
        shops: [],
        products: [],
        error: "Could not load public marketplace.",
      },
      { status: 503, headers: noStore }
    );
  }
}
