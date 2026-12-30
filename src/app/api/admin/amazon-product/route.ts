import { NextResponse } from "next/server";

import { isAdminUser } from "@/lib/admin";
import {
  extractAsinFromAmazonUrl,
  isBareAmazonAsin,
  isValidAmazonAffiliateUrl,
  normalizeAmazonProductUrl,
} from "@/lib/amazon-affiliate";
import {
  amazonCdnImageUrl,
  fetchAmazonProductDetails,
} from "@/lib/amazon-product-fetch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const noStore = { "Cache-Control": "no-store" };

type Body = {
  url?: string;
  asin?: string;
};

/**
 * Admin: fetch Amazon product title / image / price / description for bulk import.
 * Best-effort HTML parse — never throws a hard failure for Amazon blocks;
 * returns detailsFetched: false so the client can save ASIN fallback.
 */
export async function POST(request: Request) {
  const email = request.headers.get("x-admin-email")?.trim() || "";
  if (!isAdminUser(email)) {
    return NextResponse.json(
      { error: "Forbidden." },
      { status: 403, headers: noStore }
    );
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: noStore }
    );
  }

  const urlRaw = typeof body.url === "string" ? body.url.trim() : "";
  const asinRaw = typeof body.asin === "string" ? body.asin.trim() : "";
  const input = urlRaw || asinRaw;

  if (!input) {
    return NextResponse.json(
      { error: "Provide url or asin." },
      { status: 400, headers: noStore }
    );
  }

  if (urlRaw) {
    const normalized = normalizeAmazonProductUrl(urlRaw);
    if (
      !isBareAmazonAsin(urlRaw) &&
      !isValidAmazonAffiliateUrl(normalized)
    ) {
      return NextResponse.json(
        { error: "Not a valid Amazon URL or ASIN." },
        { status: 400, headers: noStore }
      );
    }
  } else if (!isBareAmazonAsin(asinRaw)) {
    return NextResponse.json(
      { error: "Not a valid Amazon URL or ASIN." },
      { status: 400, headers: noStore }
    );
  }

  try {
    const details = await fetchAmazonProductDetails({
      urlOrAsin: input,
      asin:
        asinRaw ||
        (urlRaw ? extractAsinFromAmazonUrl(urlRaw) : null) ||
        null,
    });

    return NextResponse.json(
      {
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
        sourceUrl: details.sourceUrl,
      },
      { headers: noStore }
    );
  } catch (err) {
    console.error(
      "[admin] Amazon product fetch failed",
      err instanceof Error ? err.message : err
    );
    const fallbackAsin =
      asinRaw.replace(/[^A-Za-z0-9]/g, "").toUpperCase() ||
      extractAsinFromAmazonUrl(urlRaw) ||
      null;
    return NextResponse.json(
      {
        asin: fallbackAsin,
        title: null,
        imageUrl: fallbackAsin ? amazonCdnImageUrl(fallbackAsin) : null,
        price: null,
        currency: null,
        description: null,
        category: null,
        categoryDetected: false,
        available: null,
        detailsFetched: false,
        sourceUrl: urlRaw || null,
        error: "Could not fetch product details.",
      },
      { status: 200, headers: noStore }
    );
  }
}
