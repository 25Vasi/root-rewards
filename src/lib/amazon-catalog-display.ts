/**
 * Display-time cleanup for Amazon affiliate catalog rows.
 * Existing Firestore docs may still store “Amazon product {ASIN}” and £0;
 * marketplace cards polish those fields without requiring a re-import.
 */

import {
  AMAZON_FALLBACK_DISPLAY_NAME,
  extractAsinFromAmazonUrl,
  titleFromAmazonProductUrl,
} from "@/lib/amazon-affiliate";
import { isAffiliateProduct } from "@/lib/commerce-type";
import { formatListingPrice } from "@/lib/listing-categories";
import type { CommerceType, Product } from "@/types";

export const AMAZON_SEE_PRICE_LABEL = "See price on Amazon";

/** Neutral catalog placeholder when a listing has no usable product photo. */
export const PRODUCT_PLACEHOLDER_IMAGE = "/product-placeholder.svg";

export const AMAZON_FALLBACK_DESCRIPTION =
  "Sold on Amazon UK. Open the listing for the current price and delivery options.";

const PLACEHOLDER_TITLE_RE =
  /^(?:amazon(?:\s+uk)?\s+(?:product|listing))(?:\s+[A-Z0-9]{8,10})?$/i;

export function isAmazonPlaceholderTitle(
  name: string | null | undefined
): boolean {
  const t = String(name ?? "").trim();
  if (!t) return true;
  if (PLACEHOLDER_TITLE_RE.test(t)) return true;
  if (/^[A-Z0-9]{8,10}$/i.test(t)) return true;
  return false;
}

/** Strip ASINs, Amazon suffix, and leftover raw codes from a product title. */
export function stripAmazonCodesFromTitle(
  raw: string,
  asin?: string | null
): string {
  let t = String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim();
  t = t
    .replace(/\s*[|:]\s*Amazon\.co\.uk.*$/i, "")
    .replace(/\s*[|:]\s*Amazon\.com.*$/i, "")
    .replace(/\s*:\s*Amazon\.ca.*$/i, "")
    .trim();

  const cleanAsin = asin?.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (cleanAsin && cleanAsin.length >= 8) {
    t = t.replace(new RegExp(`\\(?\\b${cleanAsin}\\b\\)?`, "ig"), " ");
  }
  t = t.replace(/\bB0[A-Z0-9]{8}\b/gi, " ");
  t = t
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-–|:]+|[\s\-–|:]+$/g, "")
    .trim();
  return t;
}

export function amazonDisplayTitle(opts: {
  name?: string | null;
  asin?: string | null;
  amazonAffiliateUrl?: string | null;
}): string {
  const asin =
    opts.asin?.replace(/[^A-Za-z0-9]/g, "").toUpperCase() ||
    extractAsinFromAmazonUrl(opts.amazonAffiliateUrl) ||
    null;

  const cleaned = stripAmazonCodesFromTitle(String(opts.name ?? ""), asin);
  if (cleaned && !isAmazonPlaceholderTitle(cleaned)) {
    return cleaned.slice(0, 200);
  }

  if (opts.amazonAffiliateUrl) {
    const slug = titleFromAmazonProductUrl(opts.amazonAffiliateUrl, null);
    const slugClean = stripAmazonCodesFromTitle(slug, asin);
    if (
      slugClean &&
      !isAmazonPlaceholderTitle(slugClean) &&
      slugClean !== AMAZON_FALLBACK_DISPLAY_NAME
    ) {
      return slugClean.slice(0, 200);
    }
  }

  return AMAZON_FALLBACK_DISPLAY_NAME;
}

export function amazonHasListedPrice(
  price: number | string | null | undefined
): boolean {
  const n = typeof price === "string" ? Number(price) : price;
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

export function isAmazonCdnPlaceholderImage(
  url: string | null | undefined
): boolean {
  return Boolean(url && /\/images\/P\/[A-Z0-9]+\./i.test(url));
}

/**
 * Amazon pages often put a 320×45 sponsored strip (`images/I/….jpg` with no
 * size token) ahead of the product photo. Those URLs are not catalog images.
 */
export function isWeakAmazonProductImage(
  url: string | null | undefined
): boolean {
  const current = String(url ?? "").trim();
  if (!current) return true;
  if (isAmazonCdnPlaceholderImage(current)) return true;
  if (/play-button-overlay/i.test(current)) return true;
  if (/_AC_US40_|_AC_UL165_|_AC_SF\d+,\d+_/i.test(current)) return true;
  // Unsized /images/I/{id}.jpg is almost always an ad or nav sprite.
  if (
    /\/images\/I\/[A-Za-z0-9+\-%]+\.(?:jpg|png)(?:\?|$)/i.test(current) &&
    !/\._/.test(current)
  ) {
    return true;
  }
  return false;
}

export function isRealAmazonProductImage(
  url: string | null | undefined
): boolean {
  const current = String(url ?? "").trim();
  if (!current) return false;
  if (
    current === PRODUCT_PLACEHOLDER_IMAGE ||
    current === "/eco-cards.svg" ||
    current === "/eco-tote.svg" ||
    current === "/eco-tent.svg"
  ) {
    return false;
  }
  if (isWeakAmazonProductImage(current)) return false;
  return /^https:\/\//i.test(current);
}

export type AmazonImportQuality = "full" | "partial" | "fallback";

/** Full = real title + product photo + GBP price. */
export function countAmazonImportQuality(
  products: ReadonlyArray<{
    name?: string | null;
    imageUrl?: string | null;
    price?: number | string | null;
    commerceType?: string | null;
    amazonAffiliateUrl?: string | null;
  }>
): { listed: number; full: number; partial: number; fallback: number } {
  let listed = 0;
  let full = 0;
  let partial = 0;
  let fallback = 0;
  for (const product of products) {
    const affiliate =
      product.commerceType === "affiliate" ||
      Boolean(product.amazonAffiliateUrl?.trim());
    if (!affiliate) continue;
    listed += 1;
    const quality = amazonImportQuality({
      title: product.name,
      imageUrl: product.imageUrl,
      price: product.price,
    });
    if (quality === "full") full += 1;
    else if (quality === "partial") partial += 1;
    else fallback += 1;
  }
  return { listed, full, partial, fallback };
}

export function amazonImportQuality(opts: {
  title?: string | null;
  imageUrl?: string | null;
  price?: number | string | null;
}): AmazonImportQuality {
  const title = String(opts.title ?? "").trim();
  const hasTitle = Boolean(title) && !isAmazonPlaceholderTitle(title);
  const hasImage = isRealAmazonProductImage(opts.imageUrl);
  const hasPrice = amazonHasListedPrice(opts.price);
  if (hasTitle && hasImage && hasPrice) return "full";
  if (hasTitle || hasImage || hasPrice) return "partial";
  return "fallback";
}

/** Title for duplicate feedback, or the ASIN when the saved name is a placeholder. */
export function amazonExistingListingLabel(opts: {
  name?: string | null;
  asin?: string | null;
  amazonAffiliateUrl?: string | null;
}): string {
  const asin =
    opts.asin?.replace(/[^A-Za-z0-9]/g, "").toUpperCase() ||
    extractAsinFromAmazonUrl(opts.amazonAffiliateUrl) ||
    null;
  const title = amazonDisplayTitle({
    name: opts.name,
    asin,
    amazonAffiliateUrl: opts.amazonAffiliateUrl,
  });
  if (
    title &&
    title !== AMAZON_FALLBACK_DISPLAY_NAME &&
    !isAmazonPlaceholderTitle(title)
  ) {
    return title;
  }
  return asin || title || "Amazon product";
}

function formatNamedProductList(labels: readonly string[] | undefined): string {
  const unique = [
    ...new Set(
      (labels ?? []).map((label) => label.replace(/\s+/g, " ").trim()).filter(Boolean)
    ),
  ];
  if (unique.length === 0) return "";
  if (unique.length <= 8) return unique.join(", ");
  return `${unique.slice(0, 8).join(", ")}, and ${unique.length - 8} more`;
}

function alreadyExistedSentence(
  count: number,
  verb: "updated" | "skipped",
  labels: readonly string[] | undefined
): string {
  if (count <= 0) return "";
  const auxiliary = count === 1 ? "was" : "were";
  const list = formatNamedProductList(labels);
  return ` ${count} already existed and ${auxiliary} ${verb}${list ? `: ${list}` : ""}.`;
}

/** True when a bulk re-save improved title, image, price, category, or availability. */
export function amazonBulkExistingListingChanged(
  existing: {
    name?: string | null;
    imageUrl?: string | null;
    price?: number | string | null;
    category?: string | null;
    amazonAvailable?: boolean | null;
  },
  next: {
    name?: string | null;
    imageUrl?: string | null;
    price?: number | string | null;
    category?: string | null;
    amazonAvailable?: boolean | null;
  }
): boolean {
  const existingPrice = amazonHasListedPrice(existing.price)
    ? Number(existing.price)
    : 0;
  const nextPrice = amazonHasListedPrice(next.price) ? Number(next.price) : 0;
  return (
    String(existing.name ?? "").trim() !== String(next.name ?? "").trim() ||
    String(existing.imageUrl ?? "").trim() !== String(next.imageUrl ?? "").trim() ||
    existingPrice !== nextPrice ||
    String(existing.category ?? "").trim() !== String(next.category ?? "").trim() ||
    (existing.amazonAvailable ?? null) !== (next.amazonAvailable ?? null)
  );
}

export function formatAmazonBulkSuccessMessage(opts: {
  added: number;
  full: number;
  partial: number;
  fallback: number;
  priced?: number;
  priceFallback?: number;
  categoryDetected?: number;
  categoryFallback?: number;
  available?: number;
  unavailable?: number;
  created?: number;
  updated?: number;
  skipped?: number;
  failed?: number;
  skippedProducts?: readonly string[];
  updatedProducts?: readonly string[];
  totalProducts?: number;
}): string {
  const created =
    typeof opts.created === "number" ? opts.created : opts.added;
  const updated = typeof opts.updated === "number" ? opts.updated : 0;
  const skipped = typeof opts.skipped === "number" ? opts.skipped : 0;
  const failed = typeof opts.failed === "number" ? opts.failed : 0;
  const processed = created + updated;
  const createdNoun = created === 1 ? "product" : "products";
  const priced =
    typeof opts.priced === "number" ? opts.priced : opts.full;
  const priceFallback =
    typeof opts.priceFallback === "number"
      ? opts.priceFallback
      : Math.max(0, processed - priced);
  const detected =
    typeof opts.categoryDetected === "number" ? opts.categoryDetected : 0;
  const categoryFallback =
    typeof opts.categoryFallback === "number"
      ? opts.categoryFallback
      : Math.max(0, processed - detected);
  const available =
    typeof opts.available === "number" ? opts.available : priced;
  const unavailable =
    typeof opts.unavailable === "number"
      ? opts.unavailable
      : Math.max(0, processed - available);
  let message = `Added ${created} new ${createdNoun}.`;
  message += alreadyExistedSentence(updated, "updated", opts.updatedProducts);
  message += alreadyExistedSentence(skipped, "skipped", opts.skippedProducts);
  if (processed > 0) {
    message += ` Failed: ${failed}. Unavailable: ${unavailable}. ${available} available. ${opts.full} with full details (title, image, and price); ${opts.partial} partial; ${opts.fallback} fallback. ${priced} with a real GBP price; ${priceFallback} fell back to See price on Amazon. ${detected} with a detected category; ${categoryFallback} fell back to Home.`;
  } else if (failed > 0) {
    message += ` Failed: ${failed}.`;
  }
  if (typeof opts.totalProducts === "number" && opts.totalProducts >= 0) {
    const totalNoun = opts.totalProducts === 1 ? "product" : "products";
    message += ` Catalog now has ${opts.totalProducts} ${totalNoun}.`;
  }
  return message;
}

/** Product rows only — services and rentals are excluded from the product total. */
export function catalogProductCount(
  rows: readonly { listingType?: string | null }[]
): number {
  return rows.filter((row) => {
    const type = String(row.listingType ?? "product").trim() || "product";
    return type !== "service" && type !== "rental";
  }).length;
}

export function formatAmazonRefreshSuccessMessage(opts: {
  refreshed: number;
  full: number;
  partial: number;
  fallback: number;
  priced: number;
  priceFallback: number;
  categoryDetected?: number;
  categoryFallback?: number;
  available?: number;
  unavailable?: number;
}): string {
  const noun = opts.refreshed === 1 ? "listing" : "listings";
  const detected =
    typeof opts.categoryDetected === "number" ? opts.categoryDetected : 0;
  const categoryFallback =
    typeof opts.categoryFallback === "number"
      ? opts.categoryFallback
      : Math.max(0, opts.refreshed - detected);
  const available =
    typeof opts.available === "number" ? opts.available : opts.priced;
  const unavailable =
    typeof opts.unavailable === "number"
      ? opts.unavailable
      : Math.max(0, opts.refreshed - available);
  return `Refreshed ${opts.refreshed} Amazon ${noun}. ${available} available; ${unavailable} unavailable. ${opts.full} with full details (title, image, and price); ${opts.partial} partial; ${opts.fallback} fallback. ${opts.priced} with a real GBP price; ${opts.priceFallback} fell back to See price on Amazon. ${detected} with a detected category; ${categoryFallback} kept Home or an existing category.`;
}

export const AMAZON_AVAILABLE_LABEL = "Available";
export const AMAZON_UNAVAILABLE_LABEL = "Unavailable";

/** Admin Products status for Amazon rows. First-party / service / rental return null. */
export function amazonAdminAvailabilityStatus(product: {
  commerceType?: CommerceType | string | null;
  amazonAffiliateUrl?: string | null;
  amazonAvailable?: boolean | null;
  price?: number | string | null;
}): "Available" | "Unavailable" | "See price on Amazon" | null {
  if (
    !isAffiliateProduct({
      commerceType:
        product.commerceType === "affiliate" ||
        product.commerceType === "first_party"
          ? product.commerceType
          : undefined,
      amazonAffiliateUrl: product.amazonAffiliateUrl ?? undefined,
    })
  ) {
    return null;
  }
  if (product.amazonAvailable === false) return AMAZON_UNAVAILABLE_LABEL;
  if (amazonHasListedPrice(product.price)) {
    return AMAZON_AVAILABLE_LABEL;
  }
  return AMAZON_SEE_PRICE_LABEL;
}

export function amazonDisplayDescription(
  description: string | null | undefined,
  title?: string | null
): string {
  let d = String(description ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!d) return AMAZON_FALLBACK_DESCRIPTION;
  d = d
    .replace(
      /Free (?:UK )?delivery and returns on eligible orders of £?\s*[0-9]+(?:\.[0-9]{2})? or more\.?/gi,
      " "
    )
    .replace(/\bBuy .{8,180}? at Amazon UK\.?/gi, " ")
    .replace(/\bVisit the .{2,60} Store\.?/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!d || d.length < 24) return AMAZON_FALLBACK_DESCRIPTION;
  if (isAmazonPlaceholderTitle(d)) return AMAZON_FALLBACK_DESCRIPTION;
  if (/^https?:\/\//i.test(d) && d.length < 120) {
    return AMAZON_FALLBACK_DESCRIPTION;
  }
  if (/\bB0[A-Z0-9]{8}\b/i.test(d) && d.length < 48) {
    return AMAZON_FALLBACK_DESCRIPTION;
  }
  if (
    /shop at amazon\.co\.uk/i.test(d) ||
    /find the biggest selection of products/i.test(d) ||
    /great prices on .{0,80}home brands/i.test(d) ||
    /free next day delivery on prime/i.test(d) ||
    /^amazon\.co\.uk[:\s]/i.test(d) ||
    /:\s*amazon\.co\.uk\b/i.test(d) ||
    /\bamazon\.co\.uk\s*:/i.test(d)
  ) {
    return AMAZON_FALLBACK_DESCRIPTION;
  }
  const cleanTitle = String(title ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (cleanTitle.length >= 16) {
    const head = d.toLowerCase();
    const titleHead = cleanTitle.slice(0, 48);
    if (
      head === cleanTitle ||
      head.startsWith(titleHead) ||
      head.includes(titleHead)
    ) {
      return AMAZON_FALLBACK_DESCRIPTION;
    }
  }
  return d;
}

export function amazonDisplayImageUrl(opts: {
  imageUrl?: string | null;
  asin?: string | null;
  amazonAffiliateUrl?: string | null;
}): string {
  const current = String(opts.imageUrl ?? "").trim();
  if (isRealAmazonProductImage(current)) return current;
  // Neutral catalog placeholder when no real product photo is available.
  // Amazon CDN /images/P/ crops are not treated as finished card photos.
  return PRODUCT_PLACEHOLDER_IMAGE;
}

export type AmazonDisplayProduct = Pick<
  Product,
  | "name"
  | "description"
  | "price"
  | "imageUrl"
  | "commerceType"
  | "amazonAffiliateUrl"
  | "amazonAsin"
  | "amazonAvailable"
  | "priceNote"
>;

/** Polish one catalog row for marketplace / cart display. */
export function polishAmazonCatalogProduct<T extends AmazonDisplayProduct>(
  product: T
): T {
  if (!isAffiliateProduct(product)) return product;
  const name = amazonDisplayTitle({
    name: product.name,
    asin: product.amazonAsin,
    amazonAffiliateUrl: product.amazonAffiliateUrl,
  });
  const unavailable = product.amazonAvailable === false;
  return {
    ...product,
    name,
    description: amazonDisplayDescription(product.description, name),
    imageUrl: amazonDisplayImageUrl({
      imageUrl: product.imageUrl,
      asin: product.amazonAsin,
      amazonAffiliateUrl: product.amazonAffiliateUrl,
    }),
    // Stale stored GBP must not show once Amazon reports the listing unavailable.
    price: unavailable ? 0 : product.price,
  };
}

export function amazonListingNeedsHydration(product: {
  name?: string | null;
  price?: number | string | null;
  imageUrl?: string | null;
  commerceType?: CommerceType | string;
  amazonAffiliateUrl?: string | null;
  amazonAsin?: string | null;
  amazonAvailable?: boolean | null;
}): boolean {
  if (
    !isAffiliateProduct({
      commerceType:
        product.commerceType === "affiliate" ||
        product.commerceType === "first_party"
          ? product.commerceType
          : undefined,
      amazonAffiliateUrl: product.amazonAffiliateUrl ?? undefined,
    })
  ) {
    return false;
  }
  if (isAmazonPlaceholderTitle(product.name)) return true;
  if (!isRealAmazonProductImage(product.imageUrl)) return true;
  if (!amazonHasListedPrice(product.price)) return true;
  // Recheck stock on priced rows that have not been marked available yet, so a
  // listing that went out of stock does not keep showing a stale GBP amount.
  if (product.amazonAvailable !== true) return true;
  return false;
}

export function mergeHydratedAmazonDetails<T extends AmazonDisplayProduct>(
  product: T,
  fetched: {
    title?: string | null;
    imageUrl?: string | null;
    price?: number | null;
    description?: string | null;
    available?: boolean | null;
  }
): T {
  const name = amazonDisplayTitle({
    name: fetched.title || product.name,
    asin: product.amazonAsin,
    amazonAffiliateUrl: product.amazonAffiliateUrl,
  });
  const imageUrl = isRealAmazonProductImage(fetched.imageUrl)
    ? String(fetched.imageUrl)
    : product.imageUrl;
  const unavailable = fetched.available === false;
  const price = unavailable
    ? 0
    : amazonHasListedPrice(fetched.price)
      ? Number(fetched.price)
      : product.amazonAvailable === false
        ? 0
        : product.price;
  const amazonAvailable =
    fetched.available === false
      ? false
      : fetched.available === true
        ? true
        : product.amazonAvailable;
  return polishAmazonCatalogProduct({
    ...product,
    name,
    imageUrl,
    price,
    amazonAvailable,
    description: fetched.description || product.description,
  });
}

/** Marketplace / detail price: real £ when known, otherwise Amazon CTA copy. */
export function formatCatalogPrice(product: {
  price: number | string;
  priceNote?: string | null;
  commerceType?: CommerceType | string;
  amazonAffiliateUrl?: string;
  amazonAvailable?: boolean | null;
}): string {
  const amount =
    typeof product.price === "string" ? Number(product.price) : product.price;
  const affiliate = isAffiliateProduct({
    commerceType:
      product.commerceType === "affiliate" ||
      product.commerceType === "first_party"
        ? product.commerceType
        : undefined,
    amazonAffiliateUrl: product.amazonAffiliateUrl,
  });
  if (affiliate && product.amazonAvailable === false) {
    return AMAZON_SEE_PRICE_LABEL;
  }
  if (affiliate && !amazonHasListedPrice(amount)) {
    return AMAZON_SEE_PRICE_LABEL;
  }
  if (affiliate && amazonHasListedPrice(amount)) {
    const formatted = `£${amount.toFixed(2)}`;
    const note = product.priceNote?.trim();
    return note ? `${formatted} ${note}` : formatted;
  }
  return formatListingPrice(
    Number.isFinite(amount) ? amount : 0,
    product.priceNote
  );
}
