/**
 * Display-time cleanup for Amazon affiliate catalog rows.
 * Existing Firestore docs may still store “Amazon product {ASIN}” and £0;
 * marketplace cards polish those fields without requiring a re-import.
 */

import {
  amazonCdnImageUrl,
  AMAZON_FALLBACK_DISPLAY_NAME,
  extractAsinFromAmazonUrl,
  titleFromAmazonProductUrl,
} from "@/lib/amazon-affiliate";
import { isAffiliateProduct } from "@/lib/commerce-type";
import { formatListingPrice } from "@/lib/listing-categories";
import type { CommerceType, Product } from "@/types";

export const AMAZON_SEE_PRICE_LABEL = "See price on Amazon";

export const AMAZON_FALLBACK_DESCRIPTION =
  "Sold on Amazon UK. Open the listing for the current price and delivery options.";

const PLACEHOLDER_TITLE_RE =
  /^(?:amazon(?:\s+uk)?\s+product)(?:\s+[A-Z0-9]{8,10})?$/i;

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

export function isRealAmazonProductImage(
  url: string | null | undefined
): boolean {
  const current = String(url ?? "").trim();
  if (!current) return false;
  if (
    current === "/eco-cards.svg" ||
    current === "/eco-tote.svg" ||
    current === "/eco-tent.svg"
  ) {
    return false;
  }
  if (isAmazonCdnPlaceholderImage(current)) return false;
  return /^https:\/\//i.test(current);
}

export type AmazonImportQuality = "full" | "partial" | "fallback";

/** Full = real title + product photo + GBP price. */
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

export function formatAmazonBulkSuccessMessage(opts: {
  added: number;
  full: number;
  partial: number;
  fallback: number;
}): string {
  const noun = opts.added === 1 ? "product" : "products";
  return `Added ${opts.added} Amazon ${noun} (${opts.full} with full details: title, image, and price; ${opts.partial} partial; ${opts.fallback} ASIN fallback).`;
}

export function amazonDisplayDescription(
  description: string | null | undefined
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
  return d;
}

export function amazonDisplayImageUrl(opts: {
  imageUrl?: string | null;
  asin?: string | null;
  amazonAffiliateUrl?: string | null;
}): string {
  const current = String(opts.imageUrl ?? "").trim();
  const asin =
    opts.asin?.replace(/[^A-Za-z0-9]/g, "").toUpperCase() ||
    extractAsinFromAmazonUrl(opts.amazonAffiliateUrl) ||
    null;
  const placeholder =
    !current ||
    current === "/eco-cards.svg" ||
    current === "/eco-tote.svg" ||
    current === "/eco-tent.svg";
  if (!placeholder) return current;
  if (asin && asin.length >= 8) return amazonCdnImageUrl(asin);
  return current || "/eco-cards.svg";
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
  return {
    ...product,
    name,
    description: amazonDisplayDescription(product.description),
    imageUrl: amazonDisplayImageUrl({
      imageUrl: product.imageUrl,
      asin: product.amazonAsin,
      amazonAffiliateUrl: product.amazonAffiliateUrl,
    }),
  };
}

/** Marketplace / detail price: real £ when known, otherwise Amazon CTA copy. */
export function formatCatalogPrice(product: {
  price: number | string;
  priceNote?: string | null;
  commerceType?: CommerceType | string;
  amazonAffiliateUrl?: string;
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
