/**
 * Amazon ASIN duplicate matching for admin saves and marketplace display.
 * First-party, service, and rental rows are never collapsed by ASIN.
 */

import {
  catalogAmazonAsin,
  extractAsinFromAmazonUrl,
  isValidAmazonAffiliateUrl,
  normalizeAmazonAsin,
  normalizeAmazonProductUrl,
} from "@/lib/amazon-affiliate";
import {
  AMAZON_FALLBACK_DESCRIPTION,
  amazonHasListedPrice,
  isAmazonPlaceholderTitle,
  isRealAmazonProductImage,
} from "@/lib/amazon-catalog-display";
import { AMAZON_CATEGORY_FALLBACK } from "@/lib/amazon-category";
import { isAffiliateProduct } from "@/lib/commerce-type";

export type AmazonDuplicateProduct = {
  id?: string;
  name?: string | null;
  description?: string | null;
  price?: number | string | null;
  imageUrl?: string | null;
  category?: string | null;
  listingType?: string | null;
  commerceType?: string | null;
  amazonAffiliateUrl?: string | null;
  amazonAsin?: string | null;
  amazonAvailable?: boolean | null;
};

export type AmazonDuplicateAction = "created" | "updated" | "skipped";

function isAmazonCatalogRow(product: AmazonDuplicateProduct): boolean {
  if (product.listingType === "service" || product.listingType === "rental") {
    return false;
  }
  return isAffiliateProduct({
    commerceType:
      product.commerceType === "affiliate" ||
      product.commerceType === "first_party"
        ? product.commerceType
        : undefined,
    amazonAffiliateUrl: product.amazonAffiliateUrl ?? undefined,
  });
}

export function findCatalogProductByAsin<T extends AmazonDuplicateProduct>(
  catalog: readonly T[],
  asin: string | null | undefined,
  opts?: { excludeId?: string | null }
): T | undefined {
  const key = normalizeAmazonAsin(asin);
  if (!key) return undefined;
  const excludeId = opts?.excludeId?.trim() || "";
  return catalog.find((row) => {
    if (!isAmazonCatalogRow(row)) return false;
    if (excludeId && row.id === excludeId) return false;
    return catalogAmazonAsin(row) === key;
  });
}

export function amazonAsinDuplicateCounts(
  catalog: readonly AmazonDuplicateProduct[]
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of catalog) {
    if (!isAmazonCatalogRow(row)) continue;
    const asin = catalogAmazonAsin(row);
    if (!asin) continue;
    counts.set(asin, (counts.get(asin) ?? 0) + 1);
  }
  return counts;
}

function usefulTitle(name: string | null | undefined): boolean {
  const title = String(name ?? "").trim();
  return Boolean(title) && !isAmazonPlaceholderTitle(title);
}

function listedPrice(price: number | string | null | undefined): number {
  const n = typeof price === "string" ? Number(price) : Number(price);
  return amazonHasListedPrice(n) ? n : 0;
}

function usefulCategory(category: string | null | undefined): boolean {
  const value = String(category ?? "").trim();
  if (!value) return false;
  return value.toLowerCase() !== AMAZON_CATEGORY_FALLBACK.toLowerCase();
}

function usefulDescription(description: string | null | undefined): boolean {
  const value = String(description ?? "").trim();
  if (!value) return false;
  return value !== AMAZON_FALLBACK_DESCRIPTION;
}

function taggedAffiliateUrl(raw: string | null | undefined): string | null {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  const normalized = normalizeAmazonProductUrl(value);
  return isValidAmazonAffiliateUrl(normalized) ? normalized : value;
}

function urlHasUkAssociateTag(raw: string | null | undefined): boolean {
  const value = String(raw ?? "");
  return /[?&]tag=forestbuddies-21(?:&|$)/i.test(value);
}

export type AmazonDuplicateMerge<T extends AmazonDuplicateProduct> = {
  product: T;
  changed: boolean;
  action: Exclude<AmazonDuplicateAction, "created">;
};

/**
 * Keep the existing listing and copy over any better title, image, price,
 * category, description, ASIN, or tagged affiliate URL.
 */
export function mergeAmazonDuplicateFields<T extends AmazonDuplicateProduct>(
  existing: T,
  incoming: AmazonDuplicateProduct
): AmazonDuplicateMerge<T> {
  const next = { ...existing };
  let changed = false;

  const incomingAsin =
    normalizeAmazonAsin(incoming.amazonAsin) ||
    extractAsinFromAmazonUrl(incoming.amazonAffiliateUrl);
  const existingAsin = catalogAmazonAsin(existing);
  if (incomingAsin && incomingAsin !== existingAsin) {
    next.amazonAsin = incomingAsin;
    changed = true;
  } else if (incomingAsin && !normalizeAmazonAsin(existing.amazonAsin)) {
    next.amazonAsin = incomingAsin;
    changed = true;
  }

  if (usefulTitle(incoming.name) && !usefulTitle(existing.name)) {
    next.name = String(incoming.name).trim();
    changed = true;
  }

  if (
    isRealAmazonProductImage(incoming.imageUrl) &&
    !isRealAmazonProductImage(existing.imageUrl)
  ) {
    next.imageUrl = String(incoming.imageUrl).trim();
    changed = true;
  }

  const incomingUnavailable = incoming.amazonAvailable === false;
  if (incomingUnavailable) {
    if (existing.amazonAvailable !== false || listedPrice(existing.price) > 0) {
      next.amazonAvailable = false;
      next.price = 0;
      changed = true;
    }
  } else if (listedPrice(incoming.price) > 0) {
    if (listedPrice(existing.price) !== listedPrice(incoming.price)) {
      next.price = listedPrice(incoming.price);
      changed = true;
    }
    if (incoming.amazonAvailable === true && existing.amazonAvailable !== true) {
      next.amazonAvailable = true;
      changed = true;
    }
  }

  if (usefulCategory(incoming.category) && !usefulCategory(existing.category)) {
    next.category = String(incoming.category).trim();
    changed = true;
  }

  if (
    usefulDescription(incoming.description) &&
    !usefulDescription(existing.description)
  ) {
    next.description = String(incoming.description).trim();
    changed = true;
  }

  const incomingUrl = taggedAffiliateUrl(incoming.amazonAffiliateUrl);
  const existingUrl = taggedAffiliateUrl(existing.amazonAffiliateUrl);
  if (incomingUrl && !existingUrl) {
    next.amazonAffiliateUrl = incomingUrl;
    changed = true;
  } else if (
    incomingUrl &&
    existingUrl &&
    urlHasUkAssociateTag(incomingUrl) &&
    !urlHasUkAssociateTag(existingUrl)
  ) {
    next.amazonAffiliateUrl = incomingUrl;
    changed = true;
  }

  return {
    product: next,
    changed,
    action: changed ? "updated" : "skipped",
  };
}

function marketplaceKeepScore(product: AmazonDuplicateProduct): number {
  return (
    Number(usefulTitle(product.name)) * 8 +
    Number(isRealAmazonProductImage(product.imageUrl)) * 4 +
    Number(listedPrice(product.price) > 0) * 2 +
    Number(product.amazonAvailable === true) +
    Number(urlHasUkAssociateTag(product.amazonAffiliateUrl))
  );
}

/**
 * Marketplace: one customer card per Amazon ASIN. The kept row is the
 * stronger listing (real title, photo, price, UK associate tag).
 */
export function dedupeAmazonMarketplaceProducts<T extends AmazonDuplicateProduct>(
  products: readonly T[]
): T[] {
  const keptByAsin = new Map<string, T>();
  const asinOrder: string[] = [];

  for (const product of products) {
    if (!isAmazonCatalogRow(product)) continue;
    const asin = catalogAmazonAsin(product);
    if (!asin) continue;
    const current = keptByAsin.get(asin);
    if (!current) {
      keptByAsin.set(asin, product);
      asinOrder.push(asin);
      continue;
    }
    if (marketplaceKeepScore(product) > marketplaceKeepScore(current)) {
      keptByAsin.set(asin, product);
    }
  }

  const keptAmazon = asinOrder
    .map((asin) => keptByAsin.get(asin))
    .filter((row): row is T => Boolean(row));
  const amazonIds = new Set(keptAmazon.map((row) => row.id).filter(Boolean));

  const next: T[] = [];
  const seenAmazon = new Set<string>();
  for (const product of products) {
    if (!isAmazonCatalogRow(product)) {
      next.push(product);
      continue;
    }
    const asin = catalogAmazonAsin(product);
    if (!asin) {
      next.push(product);
      continue;
    }
    if (seenAmazon.has(asin)) continue;
    const kept = keptByAsin.get(asin);
    if (kept && (kept.id ? amazonIds.has(kept.id) : true)) {
      next.push(kept);
      seenAmazon.add(asin);
    }
  }
  return next;
}

export function formatAmazonDuplicateSaveMessage(opts: {
  action: AmazonDuplicateAction;
  name: string;
}): string {
  const name = opts.name.trim() || "Amazon product";
  if (opts.action === "updated") {
    return `Updated existing product “${name}” — already listed.`;
  }
  if (opts.action === "skipped") {
    return `Skipped – already exists. “${name}” is already on the marketplace.`;
  }
  return `“${name}” is live on Marketplace (Shop Amazon).`;
}
