/**
 * Canonical public URL for an approved seller listing (product-live email + shop deep links).
 * Path: /shop/{slug}?listing={listingId}
 * Legacy /shop/{slug} (no query) still resolves on the shop page (images + optional auto-open).
 */

export function normalizeShopSlug(slug: string): string {
  return String(slug ?? "")
    .trim()
    .replace(/^\/+|\/+$/g, "");
}

export function normalizeListingId(listingId: string): string {
  return String(listingId ?? "").trim();
}

/**
 * Build the absolute (or path-only when appUrl empty) live listing URL.
 */
export function buildProductLiveListingUrl(
  appUrl: string,
  shopSlug: string,
  listingId: string
): string {
  const origin = String(appUrl ?? "").trim().replace(/\/$/, "");
  const slug = normalizeShopSlug(shopSlug);
  const id = normalizeListingId(listingId);
  if (!slug) {
    const path = "/shop";
    return origin ? `${origin}${path}` : path;
  }
  const base = `/shop/${encodeURIComponent(slug)}`;
  const path = id
    ? `${base}?listing=${encodeURIComponent(id)}`
    : base;
  return origin ? `${origin}${path}` : path;
}

/** Read listing id from a shop page search string or URLSearchParams. */
export function listingIdFromSearchParams(
  params: URLSearchParams | { get(name: string): string | null }
): string | null {
  const raw =
    params.get("listing")?.trim() ||
    params.get("product")?.trim() ||
    params.get("id")?.trim() ||
    "";
  return raw || null;
}
