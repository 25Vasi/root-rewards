import { NextResponse } from "next/server";

import { PRIVATE_NO_STORE_HEADERS } from "@/lib/fresh-fetch";
import {
  publicProductsFromShops,
  publicShopsFromApplications,
} from "@/lib/public-marketplace";
import {
  listStoredShopApplicationsDetailed,
  recoverMissingListingImagesFromCatalog,
} from "@/lib/shop-applications-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const noStore = PRIVATE_NO_STORE_HEADERS;

/**
 * Public marketplace catalog from durable shopApplications.
 * Filters to approved shops with ≥1 approved listing. Strips seller email.
 * Works with stale rules that still allow collection read (Admin SDK preferred).
 */
export async function GET() {
  try {
    const result = await listStoredShopApplicationsDetailed(null);
    // Best-effort: if products/{id} still has a real photo that never landed on
    // shopApplications.listings (pre-#30), copy it once so anonymous visitors
    // see it. No-op when Admin SDK is down or catalog has no usable image.
    const recovered = await recoverMissingListingImagesFromCatalog(
      result.applications
    ).catch((err) => {
      console.warn("[marketplace] listing image recovery failed", err);
      return {
        recovered: 0,
        checked: 0,
        applications: result.applications,
      };
    });
    const shops = publicShopsFromApplications(recovered.applications);
    const products = publicProductsFromShops(shops);
    return NextResponse.json(
      {
        shops,
        products,
        backend: result.backend,
        ...(recovered.recovered > 0
          ? { imagesRecovered: recovered.recovered }
          : {}),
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
