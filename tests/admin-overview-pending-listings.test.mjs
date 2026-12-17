/**
 * Admin Overview pending-listings alert copy + same queue as Sellers.
 * Run: npx mocha tests/admin-overview-pending-listings.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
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
    assert.match(lib, /export function summarizeAdminPendingQueue/);
    assert.match(lib, /waiting for approval/);
    assert.match(lib, /All caught up/);

    const hook = readFileSync(
      join(root, "src/components/admin/use-admin-pending-queue.ts"),
      "utf8"
    );
    assert.match(hook, /watchShopApplications/);
    assert.match(hook, /buildShopsForAdmin/);
    assert.match(hook, /pendingOnAdminShops/);
    assert.match(hook, /summarizeAdminPendingQueue/);

    const overview = readFileSync(
      join(root, "src/components/admin/admin-overview-panel.tsx"),
      "utf8"
    );
    assert.match(overview, /Review on Sellers/);
    assert.match(overview, /Review application/);
    assert.match(overview, /onNavigate\("sellers", null, "listings"\)/);
    assert.match(overview, /onNavigate\("sellers", singlePendingShopUid, "shops"\)/);
    assert.match(overview, /adminSellersHref\(\{ view: "listings" \}\)/);
    assert.match(overview, /Needs attention/);
    assert.match(
      overview,
      /no seller applications, listings, or reports/
    );
    assert.match(overview, /listing reports waiting for review/);
  });

  it("source: admin page shares one pending queue, deep-links view, badges Sellers nav", () => {
    const page = readFileSync(join(root, "src/app/admin/page.tsx"), "utf8");
    assert.match(page, /useAdminPendingQueue\(isAdmin\)/);
    assert.match(page, /pending=\{pending\}/);
    assert.match(page, /parseAdminSellersView\(params\.get\("view"\)\)/);
    assert.match(page, /initialSubView=\{sellersView\}/);
    assert.match(page, /item\.id === "sellers" && sellersPendingCount > 0/);
  });
});

describe("Admin Overview pending queue (real module)", () => {
  let lib;
  before(async () => {
    register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));
    lib = await import("../src/lib/admin-seller-shops.ts");
  });

  const approvedShop = (uid, products = []) => ({
    uid,
    shopName: uid,
    status: "approved",
    products,
  });
  const pendingShop = (uid) => ({
    uid,
    shopName: uid,
    status: "pending",
    products: [],
  });

  it("pluralises seller applications and listings separately", () => {
    const one = lib.summarizeAdminPendingQueue(
      lib.pendingOnAdminShops([
        pendingShop("moss"),
        approvedShop("fern", [
          { id: "p1", listingType: "product", status: "pending" },
        ]),
      ])
    );
    assert.equal(one.applications, 1);
    assert.equal(
      one.applicationsHeadline,
      "1 seller application waiting for approval"
    );
    assert.equal(one.listings.headline, "1 listing waiting for approval");
    assert.equal(one.total, 2);

    const many = lib.summarizeAdminPendingQueue(
      lib.pendingOnAdminShops([pendingShop("a"), pendingShop("b")])
    );
    assert.equal(
      many.applicationsHeadline,
      "2 seller applications waiting for approval"
    );
    assert.equal(many.listings.total, 0);
    assert.equal(many.total, 2);
  });

  it("is calm and empty once nothing is pending (e.g. after approvals)", () => {
    const waiting = lib.summarizeAdminPendingQueue(
      lib.pendingOnAdminShops([
        pendingShop("moss"),
        approvedShop("fern", [
          { id: "p1", listingType: "service", status: "pending" },
        ]),
      ])
    );
    assert.equal(waiting.total, 2);

    const cleared = lib.summarizeAdminPendingQueue(
      lib.pendingOnAdminShops([
        approvedShop("moss"),
        approvedShop("fern", [
          { id: "p1", listingType: "service", status: "approved" },
        ]),
      ])
    );
    assert.equal(cleared.total, 0);
    assert.equal(cleared.applicationsHeadline, null);
    assert.match(cleared.emptyHeadline, /^All caught up/);
  });

  it("counts match buildShopsForAdmin + pendingOnAdminShops (Sellers sources)", () => {
    const applications = [
      {
        id: "uid-new-shop",
        shopName: "Bramble & Co",
        sellerType: "business",
        companyName: "Bramble Ltd",
        servicesOffered: "",
        email: "bramble@example.com",
        status: "pending",
        appliedAt: "2026-12-01T10:00:00.000Z",
        listings: [],
      },
    ];
    const local = [
      approvedShop("uid-fern", [
        { id: "p1", name: "Tote", listingType: "product", status: "pending" },
        { id: "r1", name: "Bike", listingType: "rental", status: "pending" },
      ]),
    ];
    const { shops } = lib.buildShopsForAdmin(local, applications, {
      studioFallback: true,
    });
    const queue = lib.pendingOnAdminShops(shops);
    const summary = lib.summarizeAdminPendingQueue(queue);
    assert.equal(
      summary.applications,
      shops.filter((s) => s.status === "pending").length
    );
    assert.equal(summary.listings.total, queue.products.length);
    assert.equal(summary.listings.total, 1);
  });

  it("builds Admin → Sellers deep links the admin page understands", () => {
    assert.equal(lib.adminSellersHref(), "/admin?tab=sellers");
    assert.equal(
      lib.adminSellersHref({ view: "listings" }),
      "/admin?tab=sellers&view=listings"
    );
    assert.equal(
      lib.adminSellersHref({ view: "shops", shop: " moss " }),
      "/admin?tab=sellers&view=shops&shop=moss"
    );
    assert.equal(lib.parseAdminSellersView("listings"), "listings");
    assert.equal(lib.parseAdminSellersView("shops"), "shops");
    assert.equal(lib.parseAdminSellersView("bogus"), null);
    assert.equal(lib.parseAdminSellersView(null), null);
  });
});
