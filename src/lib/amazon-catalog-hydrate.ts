import {
  extractAsinFromAmazonUrl,
} from "@/lib/amazon-affiliate";
import {
  amazonListingNeedsHydration,
  isRealAmazonProductImage,
  mergeHydratedAmazonDetails,
  polishAmazonCatalogProduct,
} from "@/lib/amazon-catalog-display";
import type { Product } from "@/types";

type HydratePayload = {
  title?: string | null;
  imageUrl?: string | null;
  price?: number | null;
  description?: string | null;
  available?: boolean | null;
};

async function fetchHydration(asin: string): Promise<HydratePayload | null> {
  try {
    const res = await fetch(
      `/api/marketplace/amazon-details?asin=${encodeURIComponent(asin)}`,
      { cache: "no-store" }
    );
    if (!res.ok) return null;
    return (await res.json()) as HydratePayload;
  } catch {
    return null;
  }
}

/** Fill missing Amazon title / photo / price on marketplace rows that still fall back. */
export async function hydrateAmazonMarketplaceProducts(
  products: Product[]
): Promise<Product[]> {
  const next = products.map((product) =>
    polishAmazonCatalogProduct({ ...product })
  );
  const jobs = next
    .map((product, index) => ({ product, index }))
    .filter(({ product }) => amazonListingNeedsHydration(product));

  const concurrency = 2;
  let cursor = 0;

  async function worker() {
    while (cursor < jobs.length) {
      const job = jobs[cursor];
      cursor += 1;
      if (!job) break;
      const asin =
        job.product.amazonAsin?.replace(/[^A-Za-z0-9]/g, "").toUpperCase() ||
        extractAsinFromAmazonUrl(job.product.amazonAffiliateUrl);
      if (!asin) continue;
      let fetched = await fetchHydration(asin);
      if (
        fetched &&
        !isRealAmazonProductImage(fetched.imageUrl) &&
        amazonListingNeedsHydration(job.product)
      ) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        fetched = (await fetchHydration(asin)) || fetched;
      }
      if (!fetched) continue;
      next[job.index] = mergeHydratedAmazonDetails(job.product, fetched);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, jobs.length) }, () => worker())
  );
  return next.map((product) => polishAmazonCatalogProduct(product));
}
