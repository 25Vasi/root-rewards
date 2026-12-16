/**
 * Newly approved shops must show on mobile the same way they do on desktop.
 * Run: npx mocha tests/shop-mobile-visibility.test.mjs --timeout 20000
 */

import assert from "node:assert/strict";
import esbuild from "esbuild";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function read(rel) {
  return readFileSync(join(root, rel), "utf8");
}

describe("public shop fetch is not reused from a mobile HTTP cache", () => {
  it("busts the query string and forces no-store", async () => {
    const outfile = join(mkdtempSync(join(tmpdir(), "fresh-fetch-")), "fresh.mjs");
    await esbuild.build({
      entryPoints: [join(root, "src/lib/fresh-fetch.ts")],
      bundle: true,
      format: "esm",
      platform: "node",
      outfile,
    });
    const { cacheBustedUrl, PRIVATE_NO_STORE_HEADERS } = await import(
      pathToFileURL(outfile).href
    );
    const url = cacheBustedUrl("/api/marketplace/public", 42);
    assert.equal(url, "/api/marketplace/public?_=42");
    assert.match(cacheBustedUrl("/api/marketplace/public?x=1", 7), /x=1&_=7/);
    assert.match(PRIVATE_NO_STORE_HEADERS["Cache-Control"], /no-store/);
    assert.match(PRIVATE_NO_STORE_HEADERS["Cache-Control"], /no-cache/);
    assert.equal(PRIVATE_NO_STORE_HEADERS["CDN-Cache-Control"], "no-store");
  });

  it("wires freshFetch into the public marketplace and shop application reads", () => {
    const pub = read("src/lib/public-marketplace.ts");
    assert.match(pub, /freshFetch\("\/api\/marketplace\/public"\)/);
    assert.match(pub, /ok: false/);
    assert.match(pub, /mergeCatalogProduct/);

    const route = read("src/app/api/marketplace/public/route.ts");
    assert.match(route, /PRIVATE_NO_STORE_HEADERS/);
    assert.match(route, /fetchCache = "force-no-store"/);

    const apps = read("src/app/api/shop-applications/route.ts");
    assert.match(apps, /PRIVATE_NO_STORE_HEADERS/);

    const watch = read("src/lib/admin-seller-shops.ts");
    assert.match(watch, /freshFetch\("\/api\/shop-applications"/);

    const catalog = read("src/lib/admin-catalog-products.ts");
    assert.match(catalog, /getDocsFromServer/);
  });
});

describe("marketplace and shop routes are not soft-nav cached", () => {
  it("renders marketplace and the shop directory from a fresh server snapshot", () => {
    for (const rel of [
      "src/app/(marketing)/marketplace/page.tsx",
      "src/app/(marketing)/shop/page.tsx",
      "src/app/(marketing)/shop/layout.tsx",
      "src/app/seller/layout.tsx",
    ]) {
      const source = read(rel);
      assert.match(source, /dynamic = "force-dynamic"/, rel);
      assert.match(source, /revalidate = 0/, rel);
    }
    assert.match(
      read("src/app/(marketing)/marketplace/page.tsx"),
      /loadPublicMarketplaceSnapshot/
    );
    assert.match(
      read("src/app/(marketing)/marketplace/MarketplaceClient.tsx"),
      /initialPublic/
    );
    assert.match(
      read("src/app/(marketing)/marketplace/MarketplaceClient.tsx"),
      /pageshow|useForegroundRefresh/
    );
    assert.match(
      read("src/components/marketplace/SellerShopsStrip.tsx"),
      /durable\.ok/
    );
    assert.match(
      read("src/app/(marketing)/shop/shops-index-client.tsx"),
      /durable\.ok/
    );
    assert.match(
      read("src/app/(marketing)/shop/[slug]/page.tsx"),
      /forest-buddies-sellers-updated/
    );
  });

  it("still only publishes approved shops that have an approved listing", () => {
    const pub = read("src/lib/public-marketplace.ts");
    assert.match(pub, /status !== "approved"/);
    assert.match(pub, /row\.status === "approved"/);
  });
});

describe("signed-in seller sees an approved shop without this device's localStorage", () => {
  let own;

  before(async () => {
    const outfile = join(mkdtempSync(join(tmpdir(), "own-shop-")), "own.mjs");
    await esbuild.build({
      entryPoints: [join(root, "src/lib/admin-seller-shops.ts")],
      bundle: true,
      format: "esm",
      platform: "node",
      outfile,
      alias: { "@": join(root, "src") },
    });
    own = await import(pathToFileURL(outfile).href);
  });

  const application = {
    id: "uid-phone-1",
    shopName: "Moss & Co",
    sellerType: "business",
    companyName: "Moss & Co",
    servicesOffered: "Goods",
    email: "moss@example.com",
    slug: "moss-and-co",
    status: "approved",
    appliedAt: "2026-12-01T00:00:00.000Z",
    reviewedAt: "2026-12-02T00:00:00.000Z",
    listings: [
      {
        id: "listing-1",
        name: "Moss towel",
        price: 18,
        category: "Home",
        listingType: "product",
        status: "approved",
        stock: 4,
      },
    ],
  };

  it("picks the approved uid-keyed application for this account", () => {
    const picked = own.pickOwnShopApplication(
      [
        {
          ...application,
          id: "legacy-slug",
          status: "pending",
          email: "moss@example.com",
        },
        application,
      ],
      { uid: "uid-phone-1", email: "moss@example.com" }
    );
    assert.equal(picked.id, "uid-phone-1");
    assert.equal(picked.status, "approved");
  });

  it("builds a seller profile when the phone has no local shop", () => {
    const profile = own.adoptSignedInShopApplication(
      null,
      application,
      "uid-phone-1",
      "moss@example.com"
    );
    assert.equal(profile.uid, "uid-phone-1");
    assert.equal(profile.slug, "moss-and-co");
    assert.equal(profile.status, "approved");
    assert.equal(profile.products.length, 1);
    assert.equal(profile.products[0].status, "approved");
    assert.equal(profile.products[0].name, "Moss towel");
  });

  it("promotes a pending local profile when Firestore is approved", () => {
    const profile = own.adoptSignedInShopApplication(
      {
        uid: "uid-phone-1",
        email: "moss@example.com",
        shopName: "Moss & Co",
        slug: "moss-and-co",
        status: "pending",
        bio: "Kept from this device",
        products: [],
        earnings: {
          total: 0,
          pending: 0,
          available: 0,
          thisMonth: 0,
          orders: 0,
        },
        analytics: {
          views: 0,
          viewsThisMonth: 0,
          sales: 0,
          salesThisMonth: 0,
          conversionRate: 0,
        },
        payouts: [],
      },
      application,
      "uid-phone-1",
      "moss@example.com"
    );
    assert.equal(profile.status, "approved");
    assert.equal(profile.bio, "Kept from this device");
    assert.equal(profile.products[0].id, "listing-1");
    assert.equal(profile.products[0].status, "approved");
  });

  it("does not downgrade a local approved listing to pending", () => {
    const profile = own.adoptSignedInShopApplication(
      {
        uid: "uid-phone-1",
        email: "moss@example.com",
        shopName: "Moss & Co",
        slug: "moss-and-co",
        status: "approved",
        bio: "",
        products: [
          {
            id: "listing-1",
            name: "Moss towel",
            subtitle: "",
            description: "",
            category: "Home",
            tags: [],
            price: 18,
            ecoScore: 80,
            stock: 4,
            status: "approved",
            views: 0,
            sales: 0,
            createdAt: "2026-12-01T00:00:00.000Z",
          },
        ],
        earnings: {
          total: 0,
          pending: 0,
          available: 0,
          thisMonth: 0,
          orders: 0,
        },
        analytics: {
          views: 0,
          viewsThisMonth: 0,
          sales: 0,
          salesThisMonth: 0,
          conversionRate: 0,
        },
        payouts: [],
      },
      {
        ...application,
        listings: [{ ...application.listings[0], status: "pending" }],
      },
      "uid-phone-1",
      "moss@example.com"
    );
    assert.equal(profile.status, "approved");
    assert.equal(profile.products[0].status, "approved");
  });

  it("leaves a paused shop paused", () => {
    const paused = {
      uid: "uid-phone-1",
      email: "moss@example.com",
      shopName: "Moss & Co",
      slug: "moss-and-co",
      status: "paused",
      bio: "",
      products: [],
      earnings: {
        total: 0,
        pending: 0,
        available: 0,
        thisMonth: 0,
        orders: 0,
      },
      analytics: {
        views: 0,
        viewsThisMonth: 0,
        sales: 0,
        salesThisMonth: 0,
        conversionRate: 0,
      },
      payouts: [],
    };
    const profile = own.adoptSignedInShopApplication(
      paused,
      application,
      "uid-phone-1",
      "moss@example.com"
    );
    assert.equal(profile.status, "paused");
  });

  it("hydrates every signed-in account, not only Studio", () => {
    const seller = read("src/contexts/seller-context.tsx");
    assert.match(seller, /adoptSignedInShopApplication/);
    assert.match(seller, /pickOwnShopApplication/);
    assert.match(seller, /freshFetch\("\/api\/shop-applications"/);
    assert.doesNotMatch(
      seller,
      /if \(!isStudioAccount\(user\.email\)\) \{\s*setLoading\(false\);\s*return;\s*\}/
    );
    assert.match(
      seller,
      /local\.status === "approved" \|\| local\.status === "paused"/
    );
  });
});
