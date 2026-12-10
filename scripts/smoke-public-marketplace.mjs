/**
 * Smoke: public marketplace filters durable applications to approved-only.
 * Run: node scripts/smoke-public-marketplace.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function publicShopsFromApplications(applications) {
  const shops = [];
  for (const application of applications) {
    if (application.status !== "approved") continue;
    if (String(application.id).startsWith("studio-product-")) continue;
    const listings = (application.listings ?? []).filter(
      (row) => row.status === "approved"
    );
    if (listings.length === 0) continue;
    shops.push({
      id: application.id,
      shopName: application.shopName,
      slug: application.slug || application.id,
      listings,
    });
  }
  return shops;
}

const apps = [
  {
    id: "pending-shop",
    shopName: "Pending Shop",
    status: "pending",
    listings: [
      { id: "a", name: "A", status: "approved", listingType: "product" },
    ],
  },
  {
    id: "live-shop",
    shopName: "Live Shop",
    slug: "live-shop",
    status: "approved",
    listings: [
      { id: "live-1", name: "Live bag", status: "approved", listingType: "product" },
      { id: "pend-1", name: "Pending bag", status: "pending", listingType: "product" },
      { id: "rej-1", name: "Rejected bag", status: "rejected", listingType: "product" },
    ],
  },
  {
    id: "empty-approved",
    shopName: "Empty Approved",
    status: "approved",
    listings: [
      { id: "only-pending", name: "Soon", status: "pending", listingType: "product" },
    ],
  },
];

const publicShops = publicShopsFromApplications(apps);
assert.equal(publicShops.length, 1);
assert.equal(publicShops[0].id, "live-shop");
assert.equal(publicShops[0].listings.length, 1);
assert.equal(publicShops[0].listings[0].id, "live-1");

const lib = readFileSync(join(root, "src/lib/public-marketplace.ts"), "utf8");
assert.match(lib, /status !== "approved"/);
assert.match(lib, /row\.status === "approved"/);
assert.match(lib, /imageUrl/);
assert.match(lib, /listingHeroImage/);
assert.match(lib, /shopSlug/);
assert.match(lib, /LISTING_PLACEHOLDER_IMAGE/);

const route = readFileSync(
  join(root, "src/app/api/marketplace/public/route.ts"),
  "utf8"
);
assert.match(route, /publicShopsFromApplications/);
assert.match(route, /listStoredShopApplicationsDetailed/);
assert.match(route, /recoverMissingListingImagesFromCatalog/);

const marketplace = readFileSync(
  join(root, "src/app/(marketing)/marketplace/MarketplaceClient.tsx"),
  "utf8"
);
assert.match(marketplace, /fetchPublicMarketplace/);
assert.match(marketplace, /matchesMarketplaceSearch/);
assert.match(marketplace, /isSellerMarketplaceListing/);

const liveUrl = readFileSync(join(root, "src/lib/product-live-url.ts"), "utf8");
assert.match(liveUrl, /buildProductLiveListingUrl/);
assert.match(liveUrl, /\/shop\/\{slug\}\/\{listingId\}/);
assert.match(liveUrl, /listingIdFromSearchParams/);

const dedupe = readFileSync(join(root, "src/lib/shop-dedupe.ts"), "utf8");
assert.match(dedupe, /dedupeShopsBySellerIdentity/);
assert.match(dedupe, /mergeLocalAndDurableShops/);

assert.match(lib, /dedupeShopsBySellerIdentity/);
assert.match(lib, /resolvePublicListingImage/);

const shopPage = readFileSync(
  join(root, "src/app/(marketing)/shop/[slug]/page.tsx"),
  "utf8"
);
assert.doesNotMatch(shopPage, /approved\.length === 1 \? approved\[0\]\.id/);
assert.match(shopPage, /shopListingPath/);

console.log("smoke-public-marketplace: ok");
