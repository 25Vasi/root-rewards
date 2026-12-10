/**
 * Dedupe public / admin shop lists by seller identity.
 * Prefer uid-keyed durable records; merge listings without duplicating ids;
 * prefer approved status and real listing photos over placeholders.
 */

import {
  isDurableListingPhoto,
  preferListingImageUrl,
} from "@/lib/listing-photo-validation";

export function normalizeSellerKeyPart(value?: string | null): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

/** Doc id is the Firebase uid (not a legacy slug-keyed application). */
export function isUidKeyedShopDoc(app: {
  id?: string | null;
  uid?: string | null;
  slug?: string | null;
}): boolean {
  const id = normalizeSellerKeyPart(app.id || app.uid);
  const slug = normalizeSellerKeyPart(app.slug);
  if (!id) return false;
  if (slug && slug === id) return false;
  if (slug && slug !== id) return true;
  // Firebase Auth UIDs are typically long alphanumeric without kebab segments.
  return !id.includes("-") && id.length >= 20;
}

export function sellerStatusRank(status?: string | null): number {
  switch (String(status ?? "").trim().toLowerCase()) {
    case "approved":
      return 4;
    case "pending":
      return 3;
    case "paused":
      return 2;
    case "cancelled":
    case "canceled":
    case "rejected":
      return 0;
    default:
      return 1;
  }
}

/** Identity keys used to collapse twin shop rows for one seller. */
export function sellerIdentityKeys(shop: {
  id?: string | null;
  uid?: string | null;
  slug?: string | null;
  email?: string | null;
}): string[] {
  const keys: string[] = [];
  const uid = normalizeSellerKeyPart(shop.uid || shop.id);
  const email = normalizeSellerKeyPart(shop.email);
  const slug = normalizeSellerKeyPart(shop.slug);
  if (uid) keys.push(`uid:${uid}`);
  if (email) keys.push(`email:${email}`);
  if (slug) keys.push(`slug:${slug}`);
  return keys;
}

export type ListingLike = {
  id: string;
  imageUrl?: string | null;
  gallery?: Array<string | null | undefined> | null;
  status?: string | null;
};

export function mergeListingById<T extends ListingLike>(a: T, b: T): T {
  const aPhoto =
    preferListingImageUrl(a.imageUrl, a.gallery?.[0] ?? undefined) ??
    undefined;
  const bPhoto =
    preferListingImageUrl(b.imageUrl, b.gallery?.[0] ?? undefined) ??
    undefined;
  const imageUrl = preferListingImageUrl(aPhoto, bPhoto);
  const preferB =
    (isDurableListingPhoto(bPhoto) && !isDurableListingPhoto(aPhoto)) ||
    sellerStatusRank(b.status) > sellerStatusRank(a.status);
  const preferred = preferB ? b : a;
  const other = preferB ? a : b;
  return {
    ...other,
    ...preferred,
    status:
      sellerStatusRank(a.status) >= sellerStatusRank(b.status)
        ? a.status
        : b.status,
    imageUrl: imageUrl ?? preferred.imageUrl ?? other.imageUrl,
  };
}

function mergeListingArrays<T extends ListingLike>(
  a: ReadonlyArray<T> | undefined,
  b: ReadonlyArray<T> | undefined
): T[] {
  const byId = new Map<string, T>();
  for (const row of a ?? []) {
    if (!row?.id) continue;
    byId.set(row.id, row);
  }
  for (const row of b ?? []) {
    if (!row?.id) continue;
    const prev = byId.get(row.id);
    byId.set(row.id, prev ? mergeListingById(prev, row) : row);
  }
  return Array.from(byId.values());
}

function shopRank(shop: {
  id?: string | null;
  uid?: string | null;
  slug?: string | null;
  status?: string | null;
  products?: readonly unknown[] | null;
  listings?: readonly unknown[] | null;
}): number {
  let score = sellerStatusRank(shop.status) * 10;
  if (isUidKeyedShopDoc(shop)) score += 5;
  const listingCount =
    (shop.products?.length ?? 0) + (shop.listings?.length ?? 0);
  score += Math.min(listingCount, 20);
  return score;
}

function pickCanonicalSlug(
  rows: Array<{ id?: string | null; uid?: string | null; slug?: string | null }>
): string {
  const uidKeyed = rows.find((row) => isUidKeyedShopDoc(row) && row.slug);
  if (uidKeyed?.slug?.trim()) return uidKeyed.slug.trim();
  for (const row of rows) {
    const slug = row.slug?.trim();
    if (
      slug &&
      normalizeSellerKeyPart(slug) !==
        normalizeSellerKeyPart(row.id || row.uid)
    ) {
      return slug;
    }
  }
  for (const row of rows) {
    const slug = row.slug?.trim();
    if (slug) return slug;
  }
  return String(rows[0]?.slug || rows[0]?.id || rows[0]?.uid || "").trim();
}

export type DedupeShopLike = {
  id?: string;
  uid?: string;
  slug?: string;
  email?: string;
  status?: string;
  // Readonly so SellerProduct[] / StoredShopListing[] are assignable.
  products?: ReadonlyArray<ListingLike>;
  listings?: ReadonlyArray<ListingLike>;
};

/**
 * Collapse shops that share uid, email, or slug into one canonical row.
 * Deterministic: prefers uid-keyed + approved + more listings.
 */
export function dedupeShopsBySellerIdentity<T extends DedupeShopLike>(
  shops: T[]
): T[] {
  const groups: T[][] = [];
  const keyToGroup = new Map<string, number>();

  for (const shop of shops) {
    const keys = sellerIdentityKeys(shop);
    let groupIdx: number | undefined;
    for (const key of keys) {
      const hit = keyToGroup.get(key);
      if (hit !== undefined) {
        groupIdx = hit;
        break;
      }
    }
    if (groupIdx === undefined) {
      groupIdx = groups.length;
      groups.push([shop]);
    } else {
      groups[groupIdx].push(shop);
    }
    for (const key of keys) {
      keyToGroup.set(key, groupIdx);
    }
  }

  return groups.map((rows) => {
    if (rows.length === 1) {
      const only = rows[0];
      const slug = pickCanonicalSlug(rows) || only.slug || only.id || only.uid;
      return { ...only, slug } as T;
    }
    const ordered = [...rows].sort((a, b) => shopRank(b) - shopRank(a));
    const keeper = ordered[0];
    let products = (keeper.products ?? []) as NonNullable<T["products"]>;
    let listings = (keeper.listings ?? []) as NonNullable<T["listings"]>;
    let email = keeper.email ?? "";
    let status = keeper.status;
    for (const row of ordered.slice(1)) {
      products = mergeListingArrays(
        products,
        row.products as NonNullable<T["products"]>
      ) as NonNullable<T["products"]>;
      listings = mergeListingArrays(
        listings,
        row.listings as NonNullable<T["listings"]>
      ) as NonNullable<T["listings"]>;
      if (!email?.trim() && row.email?.trim()) email = row.email;
      if (sellerStatusRank(row.status) > sellerStatusRank(status)) {
        status = row.status;
      }
    }
    const slug = pickCanonicalSlug(ordered);
    const uid = isUidKeyedShopDoc(keeper)
      ? keeper.uid || keeper.id
      : ordered.find((row) => isUidKeyedShopDoc(row))?.id ||
        keeper.uid ||
        keeper.id;
    const merged = {
      ...keeper,
      uid: uid || keeper.uid,
      id: keeper.id || uid,
      email,
      status,
      slug,
      ...(keeper.products || ordered.some((row) => row.products)
        ? { products }
        : {}),
      ...(keeper.listings || ordered.some((row) => row.listings)
        ? { listings }
        : {}),
    } as T;
    return merged;
  });
}

/**
 * Public directory merge: durable rows win; local/demo rows only appear when
 * they do not share seller identity with a durable shop (avoids twin cards from
 * stale localStorage once the public API has loaded).
 */
export function mergeLocalAndDurableShops<T extends DedupeShopLike>(
  local: T[],
  durable: T[]
): T[] {
  const durableDeduped = dedupeShopsBySellerIdentity(durable);
  const durableKeys = new Set<string>();
  for (const shop of durableDeduped) {
    for (const key of sellerIdentityKeys(shop)) durableKeys.add(key);
  }

  const extras: T[] = [];
  for (const shop of local) {
    const keys = sellerIdentityKeys(shop);
    const overlaps = keys.some((key) => durableKeys.has(key));
    if (overlaps) {
      // Fold local listings into the matching durable row (images / demos).
      const match = durableDeduped.find((row) =>
        sellerIdentityKeys(row).some((key) => keys.includes(key))
      );
      if (!match) continue;
      match.products = mergeListingArrays(
        match.products as ListingLike[] | undefined,
        shop.products as ListingLike[] | undefined
      ) as T["products"];
      if (shop.listings || match.listings) {
        match.listings = mergeListingArrays(
          match.listings as ListingLike[] | undefined,
          shop.listings as ListingLike[] | undefined
        ) as T["listings"];
      }
      if (!match.email?.trim() && shop.email?.trim()) {
        match.email = shop.email;
      }
      continue;
    }
    extras.push(shop);
  }

  return dedupeShopsBySellerIdentity([...durableDeduped, ...extras]);
}

/** Non-destructive diagnostic: groups of 2+ applications for one seller. */
export function findDuplicateShopApplicationGroups<
  T extends {
    id: string;
    shopName?: string;
    email?: string;
    slug?: string;
    status?: string;
    listings?: unknown[];
  },
>(applications: T[]): {
  shopName: string;
  keys: string[];
  docs: {
    id: string;
    slug?: string;
    email?: string;
    status?: string;
    uidKeyed: boolean;
    listingsCount: number;
  }[];
  preferredId: string;
}[] {
  const shops = applications.filter(
    (row) => !String(row.id).startsWith("studio-product-")
  );
  const groups: T[][] = [];
  const keyToGroup = new Map<string, number>();

  for (const shop of shops) {
    const keys = sellerIdentityKeys(shop);
    if (keys.length === 0) continue;
    let groupIdx: number | undefined;
    for (const key of keys) {
      const hit = keyToGroup.get(key);
      if (hit !== undefined) {
        groupIdx = hit;
        break;
      }
    }
    if (groupIdx === undefined) {
      groupIdx = groups.length;
      groups.push([shop]);
    } else {
      groups[groupIdx].push(shop);
    }
    for (const key of keys) keyToGroup.set(key, groupIdx);
  }

  return groups
    .filter((rows) => rows.length > 1)
    .map((rows) => {
      const ordered = [...rows].sort(
        (a, b) =>
          shopRank({
            id: a.id,
            slug: a.slug,
            status: a.status,
            listings: a.listings,
          }) -
          shopRank({
            id: b.id,
            slug: b.slug,
            status: b.status,
            listings: b.listings,
          })
      );
      ordered.reverse();
      const preferred = ordered[0];
      return {
        shopName: preferred.shopName?.trim() || preferred.id,
        keys: [...new Set(rows.flatMap((row) => sellerIdentityKeys(row)))],
        preferredId: preferred.id,
        docs: ordered.map((row) => ({
          id: row.id,
          slug: row.slug,
          email: row.email,
          status: row.status,
          uidKeyed: isUidKeyedShopDoc(row),
          listingsCount: row.listings?.length ?? 0,
        })),
      };
    });
}
