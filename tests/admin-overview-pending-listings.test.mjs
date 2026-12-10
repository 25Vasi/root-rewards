/**
 * Admin Overview pending-listings alert copy + same queue as Sellers.
 * Run: npx mocha tests/admin-overview-pending-listings.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function isAdminListingRow(product) {
  if (product.status === "pending" && product.listingType === "rental") {
    return false;
  }
  return true;
}

function pendingProductsOnShops(shops) {
  return shops.flatMap((seller) =>
    (seller.products ?? [])
      .filter(
        (product) =>
          (product.status ?? "pending") === "pending" &&
          isAdminListingRow(product)
      )
      .map((product) => ({ seller, product }))
  );
}

function countPhrase(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Mirror of summarizePendingAdminListings in admin-seller-shops.ts */
function summarizePendingAdminListings(pending) {
  let products = 0;
  let services = 0;
  for (const row of pending) {
    if (row.product.listingType === "service") services += 1;
    else products += 1;
  }
  const total = products + services;
  const emptyHeadline = "All caught up — no listings waiting for approval";

  let headline = emptyHeadline;
  if (total > 0) {
    if (products > 0 && services > 0) {
      headline = `${countPhrase(products, "product", "products")} and ${countPhrase(services, "service", "services")} waiting for approval`;
    } else if (services > 0) {
      headline = `${countPhrase(services, "service", "services")} waiting for approval`;
    } else {
      headline = `${countPhrase(products, "listing", "listings")} waiting for approval`;
    }
  }

  return { total, products, services, headline, emptyHeadline };
}

describe("Admin Overview pending listings alert", () => {
  it("pluralises and splits products vs services", () => {
    const shop = { uid: "s1", shopName: "Moss", status: "approved" };
    assert.deepEqual(
      summarizePendingAdminListings([
        { seller: shop, product: { id: "a", listingType: "product", status: "pending" } },
      ]),
      {
        total: 1,
        products: 1,
        services: 0,
        headline: "1 listing waiting for approval",
        emptyHeadline: "All caught up — no listings waiting for approval",
      }
    );

    assert.equal(
      summarizePendingAdminListings([
        { seller: shop, product: { id: "a", listingType: "product", status: "pending" } },
        { seller: shop, product: { id: "b", listingType: "product", status: "pending" } },
      ]).headline,
      "2 listings waiting for approval"
    );

    assert.equal(
      summarizePendingAdminListings([
        { seller: shop, product: { id: "c", listingType: "service", status: "pending" } },
      ]).headline,
      "1 service waiting for approval"
    );

    assert.equal(
      summarizePendingAdminListings([
        { seller: shop, product: { id: "a", listingType: "product", status: "pending" } },
        { seller: shop, product: { id: "c", listingType: "service", status: "pending" } },
        { seller: shop, product: { id: "d", listingType: "service", status: "pending" } },
      ]).headline,
      "1 product and 2 services waiting for approval"
    );

    assert.equal(summarizePendingAdminListings([]).total, 0);
    assert.equal(
      summarizePendingAdminListings([]).headline,
      "All caught up — no listings waiting for approval"
    );
  });

  it("counts match Sellers pendingOnAdminShops queue (skips pending rentals)", () => {
    const shops = [
      {
        uid: "s1",
        shopName: "Moss",
        status: "approved",
        products: [
          { id: "p1", listingType: "product", status: "pending" },
          { id: "s1", listingType: "service", status: "pending" },
          { id: "r1", listingType: "rental", status: "pending" },
          { id: "ok", listingType: "product", status: "approved" },
        ],
      },
    ];
    const pending = pendingProductsOnShops(shops);
    const summary = summarizePendingAdminListings(pending);
    assert.equal(summary.total, 2);
    assert.equal(summary.products, 1);
    assert.equal(summary.services, 1);
    assert.equal(
      summary.headline,
      "1 product and 1 service waiting for approval"
    );
  });

  it("source: Overview uses shopsForAdmin pending queue + Sellers CTA", () => {
    const lib = readFileSync(
      join(root, "src/lib/admin-seller-shops.ts"),
      "utf8"
    );
    assert.match(lib, /export function summarizePendingAdminListings/);
    assert.match(lib, /waiting for approval/);
    assert.match(lib, /All caught up/);

    const overview = readFileSync(
      join(root, "src/components/admin/admin-overview-panel.tsx"),
      "utf8"
    );
    assert.match(overview, /summarizePendingAdminListings/);
    assert.match(overview, /pendingOnAdminShops/);
    assert.match(overview, /buildShopsForAdmin/);
    assert.match(overview, /Review on Sellers/);
    assert.match(overview, /onNavigate\(\s*"sellers"/);
    assert.match(overview, /emptyHeadline/);
  });
});
