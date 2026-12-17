/** Status chips on Admin → Products. "Live" is an approved seller listing or a catalog row. */
export type AdminProductStatus = "pending" | "live" | "rejected";

export type AdminProductStatusFilter = "all" | AdminProductStatus;

/** Status chips on Admin → Sellers shops. */
export type AdminShopStatusFilter = "all" | "pending" | "approved" | "paused";

/** Map a seller listing's stored status onto the Products page chips. */
export function sellerListingStatus(
  status: string | null | undefined
): AdminProductStatus {
  if (status === "approved") return "live";
  if (status === "rejected") return "rejected";
  return "pending";
}

/**
 * Case-insensitive substring match across the given fields.
 * An empty query matches everything. Product search passes the name first
 * and still includes the older category / type / provider fields.
 */
export function matchesAdminTextSearch(
  query: string,
  fields: Array<string | null | undefined>
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((field) => (field ?? "").toLowerCase().includes(q));
}

export function matchesProductStatus(
  status: AdminProductStatus,
  filter: AdminProductStatusFilter
): boolean {
  return filter === "all" || status === filter;
}

export function matchesShopStatus(
  status: string | null | undefined,
  filter: AdminShopStatusFilter
): boolean {
  if (filter === "all") return true;
  return status === filter;
}

/** Shop name or contact email. */
export function matchesShopSearch(
  shop: { shopName?: string | null; email?: string | null },
  query: string
): boolean {
  return matchesAdminTextSearch(query, [shop.shopName, shop.email]);
}
