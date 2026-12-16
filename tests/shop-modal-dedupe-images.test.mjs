/**
 * Regression: shop page no auto-open modal, seller-identity shop dedupe,
 * and shared listing image resolver consistency.
 *
 * Run: npx mocha tests/shop-modal-dedupe-images.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const LISTING_PLACEHOLDER_IMAGE = "/shop/cover-grove.svg";

function isDurableListingPhoto(url) {
  const value = String(url ?? "").trim();
  if (!value) return false;
  if (value === LISTING_PLACEHOLDER_IMAGE) return false;
  return true;
}

function preferListingImageUrl(preferred, fallback) {
  const a = String(preferred ?? "").trim();
  const b = String(fallback ?? "").trim();
  if (isDurableListingPhoto(a)) return a;
  if (isDurableListingPhoto(b)) return b;
  return a || b || undefined;
}

function localListingPhotoCandidate(product) {
  const hero = String(product.imageUrl ?? "").trim();
  if (isDurableListingPhoto(hero)) return hero;
  for (const entry of product.gallery ?? []) {
    const value = String(entry ?? "").trim();
    if (isDurableListingPhoto(value)) return value;
  }
  return undefined;
}

function resolvePublicListingImage(product) {
  return localListingPhotoCandidate(product) || LISTING_PLACEHOLDER_IMAGE;
}

function normalizeSellerKeyPart(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function isUidKeyedShopDoc(app) {
  const id = normalizeSellerKeyPart(app.id || app.uid);
  const slug = normalizeSellerKeyPart(app.slug);
  if (!id) return false;
  if (slug && slug === id) return false;
  if (slug && slug !== id) return true;
  return !id.includes("-") && id.length >= 20;
}

function sellerStatusRank(status) {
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

function sellerIdentityKeys(shop) {
  const keys = [];
  const uid = normalizeSellerKeyPart(shop.uid || shop.id);
  const email = normalizeSellerKeyPart(shop.email);
  const slug = normalizeSellerKeyPart(shop.slug);
  if (uid) keys.push(`uid:${uid}`);
  if (email) keys.push(`email:${email}`);
  if (slug) keys.push(`slug:${slug}`);
  return keys;
}

function mergeListingById(a, b) {
  const aPhoto = preferListingImageUrl(a.imageUrl, a.gallery?.[0]);
  const bPhoto = preferListingImageUrl(b.imageUrl, b.gallery?.[0]);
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

function mergeListingArrays(a, b) {
  const byId = new Map();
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

function shopRank(shop) {
  let score = sellerStatusRank(shop.status) * 10;
  if (isUidKeyedShopDoc(shop)) score += 5;
  score += Math.min((shop.products?.length ?? 0) + (shop.listings?.length ?? 0), 20);
  return score;
}

function pickCanonicalSlug(rows) {
  const uidKeyed = rows.find((row) => isUidKeyedShopDoc(row) && row.slug);
  if (uidKeyed?.slug?.trim()) return uidKeyed.slug.trim();
  for (const row of rows) {
    const slug = row.slug?.trim();
    if (slug) return slug;
  }
  return String(rows[0]?.slug || rows[0]?.id || rows[0]?.uid || "").trim();
}

function dedupeShopsBySellerIdentity(shops) {
  const groups = [];
  const keyToGroup = new Map();
  for (const shop of shops) {
    const keys = sellerIdentityKeys(shop);
    let groupIdx;
    for (const key of keys) {
      if (keyToGroup.has(key)) {
        groupIdx = keyToGroup.get(key);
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
  return groups.map((rows) => {
    if (rows.length === 1) {
      const only = rows[0];
      return { ...only, slug: pickCanonicalSlug(rows) || only.slug || only.id || only.uid };
    }
    const ordered = [...rows].sort((a, b) => shopRank(b) - shopRank(a));
    const keeper = ordered[0];
    let products = keeper.products ?? [];
    let listings = keeper.listings ?? [];
    let email = keeper.email ?? "";
    let status = keeper.status;
    for (const row of ordered.slice(1)) {
      products = mergeListingArrays(products, row.products);
      listings = mergeListingArrays(listings, row.listings);
      if (!email?.trim() && row.email?.trim()) email = row.email;
      if (sellerStatusRank(row.status) > sellerStatusRank(status)) status = row.status;
    }
    return {
      ...keeper,
      email,
      status,
      slug: pickCanonicalSlug(ordered),
      products,
      listings,
    };
  });
}

function mergeLocalAndDurableShops(local, durable) {
  const durableDeduped = dedupeShopsBySellerIdentity(durable);
  const durableKeys = new Set();
  for (const shop of durableDeduped) {
    for (const key of sellerIdentityKeys(shop)) durableKeys.add(key);
  }
  const extras = [];
  for (const shop of local) {
    const keys = sellerIdentityKeys(shop);
    const overlaps = keys.some((key) => durableKeys.has(key));
    if (overlaps) {
      const match = durableDeduped.find((row) =>
        sellerIdentityKeys(row).some((key) => keys.includes(key))
      );
      if (!match) continue;
      match.products = mergeListingArrays(match.products, shop.products);
      continue;
    }
    extras.push(shop);
  }
  return dedupeShopsBySellerIdentity([...durableDeduped, ...extras]);
}

function buildProductLiveListingUrl(appUrl, shopSlug, listingId) {
  const origin = String(appUrl ?? "").trim().replace(/\/$/, "");
  const slug = String(shopSlug ?? "")
    .trim()
    .replace(/^\/+|\/+$/g, "");
  const id = String(listingId ?? "").trim();
  if (!slug) {
    const path = "/shop";
    return origin ? `${origin}${path}` : path;
  }
  const base = `/shop/${encodeURIComponent(slug)}`;
  const path = id ? `${base}/${encodeURIComponent(id)}` : base;
  return origin ? `${origin}${path}` : path;
}

describe("shop page does not auto-open product modal", () => {
  const shopPage = readFileSync(
    join(root, "src/app/(marketing)/shop/[slug]/page.tsx"),
    "utf8"
  );

  it("removes single-listing and query auto-open setActiveProduct effect", () => {
    assert.doesNotMatch(
      shopPage,
      /approved\.length === 1 \? approved\[0\]\.id/
    );
    assert.doesNotMatch(
      shopPage,
      /Deep-link from product-live email[\s\S]*setActiveProduct\(match\)/
    );
  });

  it("redirects legacy ?listing= to /shop/{slug}/{id} instead of opening a modal", () => {
    assert.match(shopPage, /shopListingPath/);
    assert.match(shopPage, /router\.replace/);
    assert.match(shopPage, /listingIdFromSearchParams/);
  });

  it("keeps modal state in memory only (no URL / storage persistence)", () => {
    assert.match(shopPage, /never written to the URL/);
    assert.doesNotMatch(shopPage, /localStorage\.setItem\([^\)]*activeProduct/);
    assert.doesNotMatch(shopPage, /sessionStorage\.setItem\([^\)]*listing/);
  });

  it("ships a dedicated product detail route", () => {
    const listingPage = readFileSync(
      join(root, "src/app/(marketing)/shop/[slug]/[listingId]/page.tsx"),
      "utf8"
    );
    assert.match(listingPage, /ShopProductDetail/);
    assert.match(listingPage, /listingId/);
  });
});

describe("product-live URL uses /shop/{slug}/{listingId}", () => {
  it("builds path-style listing URLs", () => {
    assert.equal(
      buildProductLiveListingUrl(
        "https://www.forestbuddies.com",
        "moss-thread",
        "sp-bamboo-1"
      ),
      "https://www.forestbuddies.com/shop/moss-thread/sp-bamboo-1"
    );
  });

  it("source no longer uses ?listing= as the canonical email path", () => {
    const source = readFileSync(
      join(root, "src/lib/product-live-url.ts"),
      "utf8"
    );
    assert.match(source, /\/shop\/\{slug\}\/\{listingId\}/);
    assert.doesNotMatch(
      source,
      /\$\{base\}\?listing=\$\{encodeURIComponent\(id\)\}/
    );
  });
});

describe("shop dedupe by seller identity", () => {
  it("collapses uid-keyed + slug-keyed docs for the same email", () => {
    const shops = dedupeShopsBySellerIdentity([
      {
        id: "green-leaf-test",
        slug: "green-leaf-test",
        email: "seller@example.com",
        shopName: "Green Leaf Test",
        status: "approved",
        listings: [
          { id: "a1", name: "Bag", status: "approved", imageUrl: "" },
        ],
      },
      {
        id: "abcdefghijklmnopqrstuvwx",
        slug: "green-leaf-test",
        email: "seller@example.com",
        shopName: "Green Leaf Test",
        status: "approved",
        listings: [
          {
            id: "a1",
            name: "Bag",
            status: "approved",
            imageUrl: "data:image/jpeg;base64,abc",
          },
          { id: "b2", name: "Tote", status: "approved" },
        ],
      },
    ]);
    assert.equal(shops.length, 1);
    assert.equal(shops[0].id, "abcdefghijklmnopqrstuvwx");
    assert.equal(shops[0].slug, "green-leaf-test");
    assert.equal(shops[0].listings.length, 2);
    assert.equal(
      shops[0].listings.find((row) => row.id === "a1").imageUrl,
      "data:image/jpeg;base64,abc"
    );
  });

  it("merges stale local shop into durable without a second card", () => {
    const local = [
      {
        uid: "local-uid-123456789012345678",
        slug: "green-leaf-test",
        email: "seller@example.com",
        shopName: "Green Leaf Test",
        status: "approved",
        products: [{ id: "a1", status: "approved", imageUrl: "" }],
      },
      {
        uid: "demo-green-grove",
        slug: "green-grove",
        email: "",
        shopName: "Green Grove",
        status: "approved",
        products: [{ id: "demo-gg-1", status: "approved" }],
      },
    ];
    const durable = [
      {
        id: "abcdefghijklmnopqrstuvwx",
        uid: "abcdefghijklmnopqrstuvwx",
        slug: "green-leaf-test",
        email: "seller@example.com",
        shopName: "Green Leaf Test",
        status: "approved",
        products: [
          {
            id: "a1",
            status: "approved",
            imageUrl: "https://cdn.example/photo.jpg",
          },
        ],
      },
    ];
    const merged = mergeLocalAndDurableShops(local, durable);
    const names = merged.map((shop) => shop.shopName).sort();
    assert.deepEqual(names, ["Green Grove", "Green Leaf Test"]);
    const leaf = merged.find((shop) => shop.shopName === "Green Leaf Test");
    assert.equal(leaf.products[0].imageUrl, "https://cdn.example/photo.jpg");
  });

  it("wires dedupe into public marketplace + shop directory sources", () => {
    const publicLib = readFileSync(
      join(root, "src/lib/public-marketplace.ts"),
      "utf8"
    );
    assert.match(publicLib, /dedupeShopsBySellerIdentity/);

    const shopIndex = readFileSync(
      join(root, "src/app/(marketing)/shop/shops-index-client.tsx"),
      "utf8"
    );
    assert.match(shopIndex, /mergeLocalAndDurableShops/);

    const strip = readFileSync(
      join(root, "src/components/marketplace/SellerShopsStrip.tsx"),
      "utf8"
    );
    assert.match(strip, /mergeLocalAndDurableShops/);

    const admin = readFileSync(
      join(root, "src/lib/admin-seller-shops.ts"),
      "utf8"
    );
    assert.match(admin, /dedupeShopsBySellerIdentity/);

    const create = readFileSync(
      join(root, "src/lib/shop-applications-server.ts"),
      "utf8"
    );
    assert.match(create, /Write-time dedupe/);

    const diagnostics = readFileSync(
      join(root, "src/app/api/shop-applications/diagnostics/route.ts"),
      "utf8"
    );
    assert.match(diagnostics, /duplicateShops/);
    assert.match(diagnostics, /findDuplicateShopApplicationGroups/);
  });
});

describe("listing image resolver consistency", () => {
  it("uses imageUrl, then gallery[0], then placeholder only", () => {
    assert.equal(
      resolvePublicListingImage({
        imageUrl: "data:image/jpeg;base64,hero",
        gallery: ["data:image/jpeg;base64,g0"],
      }),
      "data:image/jpeg;base64,hero"
    );
    assert.equal(
      resolvePublicListingImage({
        imageUrl: LISTING_PLACEHOLDER_IMAGE,
        gallery: ["data:image/jpeg;base64,g0"],
      }),
      "data:image/jpeg;base64,g0"
    );
    assert.equal(
      resolvePublicListingImage({ imageUrl: "", gallery: [] }),
      LISTING_PLACEHOLDER_IMAGE
    );
  });

  it("preferListingImageUrl keeps a photo when merging an imageless twin", () => {
    assert.equal(
      preferListingImageUrl("", "data:image/jpeg;base64,keep"),
      "data:image/jpeg;base64,keep"
    );
    assert.equal(
      preferListingImageUrl(LISTING_PLACEHOLDER_IMAGE, "https://x/y.jpg"),
      "https://x/y.jpg"
    );
  });

  it("source exports shared resolver used by public + shop presentation paths", () => {
    const validation = readFileSync(
      join(root, "src/lib/listing-photo-validation.ts"),
      "utf8"
    );
    assert.match(validation, /export function resolvePublicListingImage/);
    assert.match(validation, /export function preferListingImageUrl/);

    const publicLib = readFileSync(
      join(root, "src/lib/public-marketplace.ts"),
      "utf8"
    );
    assert.match(publicLib, /resolvePublicListingImage/);

    const presentation = readFileSync(
      join(root, "src/lib/shop-presentation.ts"),
      "utf8"
    );
    assert.match(presentation, /resolvePublicListingImage/);

    const storage = readFileSync(
      join(root, "src/lib/seller-storage.ts"),
      "utf8"
    );
    assert.match(storage, /resolvePublicListingImage/);
  });
});
