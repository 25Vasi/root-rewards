/** Shopper marketplace lists load in small batches so phones are not one long catalog. */
export const MARKETPLACE_BATCH_SIZE = 12;

export function clampMarketplaceVisibleCount(
  requested: number,
  total: number,
  batchSize: number = MARKETPLACE_BATCH_SIZE
): number {
  if (total <= 0) return 0;
  const firstBatch = Math.min(batchSize, total);
  if (!Number.isFinite(requested) || requested < firstBatch) return firstBatch;
  return Math.min(Math.floor(requested), total);
}

export function nextMarketplaceVisibleCount(
  current: number,
  total: number,
  batchSize: number = MARKETPLACE_BATCH_SIZE
): number {
  return clampMarketplaceVisibleCount(current + batchSize, total, batchSize);
}

export function marketplaceListingsRemaining(
  visible: number,
  total: number
): number {
  return Math.max(0, total - Math.max(0, visible));
}

export function marketplaceListingQueryKey(parts: {
  section: string;
  search: string;
  category: string;
  minPrice: string;
  maxPrice: string;
  minEcoScore: number;
  bestDealsOnly: boolean;
  providerFilter: string;
}): string {
  return [
    parts.section,
    parts.search,
    parts.category,
    parts.minPrice,
    parts.maxPrice,
    String(parts.minEcoScore),
    parts.bestDealsOnly ? "deals" : "all-deals",
    parts.providerFilter,
  ].join("|");
}
