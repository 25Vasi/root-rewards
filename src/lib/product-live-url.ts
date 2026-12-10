/**
 * Canonical public URL for an approved seller listing (product-live email + shop deep links).
 * Path: /shop/{slug}/{listingId}
 * Legacy /shop/{slug}?listing={id} still works via shop-page redirect.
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
  const path = id ? `${base}/${encodeURIComponent(id)}` : base;
  return origin ? `${origin}${path}` : path;
}

/** Legacy query deep-link still accepted on /shop/{slug}. */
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

/** Path helper for client redirects from ?listing= to /shop/{slug}/{id}. */
export function shopListingPath(shopSlug: string, listingId: string): string {
  return buildProductLiveListingUrl("", shopSlug, listingId);
}
