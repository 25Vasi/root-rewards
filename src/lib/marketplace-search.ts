/**
 * Marketplace listing search + filter helpers.
 * Seller (first-party) approved listings must appear alongside affiliate rows.
 */

import { isAffiliateProduct, isFirstPartyProduct } from "@/lib/commerce-type";
import { isRentalListing, isServiceListing } from "@/lib/listing-categories";
import { listingSearchExtraHaystack } from "@/lib/listing-type-fields";
import type { Product } from "@/types";

export type MarketplaceSearchable = Pick<
  Product,
  | "name"
  | "description"
  | "category"
  | "materials"
  | "availabilityNote"
  | "areaServed"
  | "providerName"
  | "tags"
  | "commerceType"
  | "amazonAffiliateUrl"
  | "sellerUid"
  | "sustainabilityScore"
  | "listingType"
  | "whatsIncluded"
  | "requirements"
  | "condition"
  | "deliveryNote"
  | "hirePeriod"
  | "duration"
  | "groupSize"
> & {
  shopName?: string;
};

/** Case-insensitive match across title, description, category, materials, shop, tags. */
export function matchesMarketplaceSearch(
  product: MarketplaceSearchable,
  rawTerm: string
): boolean {
  const term = String(rawTerm ?? "").trim().toLowerCase();
  if (!term) return true;
  const haystacks: string[] = [
    product.name,
    product.description,
    product.category,
    product.materials ?? "",
    product.availabilityNote ?? "",
    product.areaServed ?? "",
    product.providerName ?? "",
    product.shopName ?? "",
    ...(Array.isArray(product.tags) ? product.tags : []),
    ...listingSearchExtraHaystack(product),
  ];
  return haystacks.some((value) =>
    String(value ?? "")
      .toLowerCase()
      .includes(term)
  );
}

/**
 * Eco-score filter for goods. First-party seller listings are never hidden by
 * the eco slider (their durable rows may still carry score 0 until re-saved).
 * Affiliate / catalog goods still respect minEcoScore.
 */
export function passesMarketplaceEcoFilter(
  product: MarketplaceSearchable,
  minEcoScore: number,
  opts?: { applyEco: boolean }
): boolean {
  const applyEco = opts?.applyEco !== false;
  if (!applyEco) return true;
  if (isServiceListing(product) || isRentalListing(product)) return true;
  if (
    isFirstPartyProduct(product) &&
    Boolean(product.sellerUid?.trim() || product.shopName?.trim())
  ) {
    return true;
  }
  // Affiliate / admin catalog goods
  if (isAffiliateProduct(product)) {
    return (product.sustainabilityScore ?? 0) >= minEcoScore;
  }
  // Unknown first-party without seller marker — still require score
  return (product.sustainabilityScore ?? 0) >= minEcoScore;
}

/** True when the row is an approved seller / first-party shop listing. */
export function isSellerMarketplaceListing(
  product: Pick<
    Product,
    "commerceType" | "amazonAffiliateUrl" | "sellerUid"
  > & { shopName?: string }
): boolean {
  if (isAffiliateProduct(product)) return false;
  return Boolean(product.sellerUid?.trim() || product.shopName?.trim());
}
