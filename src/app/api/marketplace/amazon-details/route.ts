import { NextRequest, NextResponse } from "next/server";

import { isBareAmazonAsin } from "@/lib/amazon-affiliate";
import { isRealAmazonProductImage } from "@/lib/amazon-catalog-display";
import { fetchAmazonProductDetails } from "@/lib/amazon-product-fetch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const noStore = { "Cache-Control": "no-store" };
const cache = new Map<
  string,
  { at: number; body: Record<string, unknown> }
>();
const CACHE_MS = 6 * 60 * 60 * 1000;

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

/**
 * Public, same-origin hydrate for marketplace Amazon cards that still have a
 * placeholder title, ad-strip photo, or missing price. Does not invent details
 * for ASINs Amazon cannot resolve.
 */
export async function GET(request: NextRequest) {
  if (!sameOrigin(request)) {
    return NextResponse.json(
      { error: "Forbidden." },
      { status: 403, headers: noStore }
    );
  }

  const asin = (request.nextUrl.searchParams.get("asin") || "")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase();
  if (!isBareAmazonAsin(asin)) {
    return NextResponse.json(
      { error: "Provide a valid ASIN." },
      { status: 400, headers: noStore }
    );
  }

  const cached = cache.get(asin);
  if (cached && Date.now() - cached.at < CACHE_MS) {
    return NextResponse.json(cached.body, { headers: noStore });
  }

  try {
    const details = await fetchAmazonProductDetails({
      urlOrAsin: asin,
      asin,
    });
    const body = {
      asin: details.asin,
      title: details.title,
      imageUrl: details.imageUrl,
      price: details.price,
      currency: details.currency,
      description: details.description,
      category: details.category,
      categoryDetected: details.categoryDetected,
      available: details.available,
      detailsFetched: details.detailsFetched,
    };
    // Do not cache a CDN placeholder photo — a later retry often gets the real image.
    if (details.detailsFetched && isRealAmazonProductImage(details.imageUrl)) {
      cache.set(asin, { at: Date.now(), body });
    }
    return NextResponse.json(body, { headers: noStore });
  } catch (err) {
    console.error(
      "[marketplace] Amazon hydrate failed",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      {
        asin,
        title: null,
        imageUrl: null,
        price: null,
        currency: null,
        description: null,
        category: null,
        categoryDetected: false,
        available: null,
        detailsFetched: false,
      },
      { headers: noStore }
    );
  }
}
