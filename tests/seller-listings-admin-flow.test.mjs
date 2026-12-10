/**
 * Regression: seller submits listing → Admin shops show Pending →
 * approve/reject updates Admin + seller overlay semantics.
 *
 * Run: npx mocha tests/seller-listings-admin-flow.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function idKey(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function emailKey(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function applicationMatchesSeller(application, shop) {
  const appId = idKey(application.id);
  const appSlug = idKey(application.slug);
  const shopUid = idKey(shop.uid);
  const shopSlug = idKey(shop.slug);
  if (appId && (appId === shopUid || appId === shopSlug)) return true;
  if (appSlug && (appSlug === shopUid || appSlug === shopSlug)) return true;
  const appEmail = emailKey(application.email);
  const shopEmail = emailKey(shop.email);
  return Boolean(appEmail && shopEmail && appEmail === shopEmail);
}

function mergeProductsWithApplicationListings(products, listings, appliedAt) {
  if (!listings?.length) return products;
  const byId = new Map(products.map((product) => [product.id, product]));
  for (const listing of listings) {
    const existing = byId.get(listing.id);
    if (existing) {
      byId.set(listing.id, {
        ...existing,
        status: listing.status,
        name: existing.name || listing.name,
      });
      continue;
    }
    byId.set(listing.id, {
      id: listing.id,
      name: listing.name,
      category: listing.category,
      price: listing.price,
      stock: listing.stock,
      listingType: listing.listingType,
      status: listing.status,
      createdAt: appliedAt || "2026-12-10T00:00:00.000Z",
    });
  }
  return Array.from(byId.values());
}

function mergeSellerWithApplication(shop, application) {
  if (!application) return shop;
  return {
    ...shop,
    email: shop.email?.trim() || application.email,
    products: mergeProductsWithApplicationListings(
      shop.products ?? [],
      application.listings,
      application.appliedAt
    ),
    status:
      application.status === "approved" && shop.status === "pending"
        ? "approved"
        : shop.status,
  };
}

function applicationToSellerProfile(application) {
  return {
    uid: application.id,
    email: application.email,
    shopName: application.shopName,
    slug: application.slug || application.id,
    status: application.status === "approved" ? "approved" : "pending",
    products: (application.listings ?? []).map((listing) => ({
      id: listing.id,
      name: listing.name,
      category: listing.category,
      price: listing.price,
      stock: listing.stock,
      listingType: listing.listingType,
      status: listing.status,
    })),
  };
}

function buildShopsForAdmin(allSellers, apps) {
  const visible = allSellers.map((shop) => {
    const match = apps.find((application) =>
      applicationMatchesSeller(application, shop)
    );
    return mergeSellerWithApplication(shop, match);
  });
  const extras = apps
    .filter(
      (application) =>
        (application.status === "pending" ||
          application.status === "approved") &&
        application.shopName.trim() &&
        !visible.some((shop) => applicationMatchesSeller(application, shop))
    )
    .map(applicationToSellerProfile);
  return [...visible, ...extras];
}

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

/** Mirror API clamp: new listing → pending; keep prior review on edit. */
function safeListingStatus(prior) {
  if (prior?.status === "approved" || prior?.status === "rejected") {
    return prior.status;
  }
  return "pending";
}

function upsertListing(application, listingInput) {
  const prior = application.listings.find((row) => row.id === listingInput.id);
  const status = safeListingStatus(prior);
  const listing = { ...listingInput, status };
  const listings = prior
    ? application.listings.map((row) =>
        row.id === listing.id ? listing : row
      )
    : [...application.listings, listing];
  return { ...application, listings };
}

function setListingStatus(application, listingId, status) {
  const listings = application.listings.map((row) =>
    row.id === listingId ? { ...row, status } : row
  );
  return { ...application, listings };
}

function publicShopsFromApplications(applications) {
  return applications
    .filter((application) => application.status === "approved")
    .map((application) => {
      const listings = (application.listings ?? []).filter(
        (row) => row.status === "approved"
      );
      return { ...application, listings };
    })
    .filter((application) => application.listings.length > 0);
}

function shouldSendProductLiveEmail(listing, nextStatus) {
  if (nextStatus !== "approved") return { send: false, reason: "not_approved" };
  if (listing.liveEmailSentAt) {
    return { send: false, reason: "already_sent" };
  }
  return { send: true };
}

function markLiveEmailSent(application, listingId, at = "2026-12-10T12:00:00.000Z") {
  return {
    ...application,
    listings: application.listings.map((row) =>
      row.id === listingId ? { ...row, liveEmailSentAt: at } : row
    ),
  };
}

describe("seller listings → Admin Pending → approve/reject", () => {
  it("seller submit lands as Pending on Admin shop (cross-device / Firestore-only)", () => {
    let application = {
      id: "selleruidabc",
      slug: "moss-thread",
      email: "seller@example.com",
      shopName: "Moss & Thread",
      status: "approved",
      appliedAt: "2026-12-01T00:00:00.000Z",
      listings: [],
    };

    // Trusted auto-approve on the client must not stick — API forces pending.
    application = upsertListing(application, {
      id: "sp-100",
      name: "Hemp tote",
      price: 28,
      category: "Apparel",
      listingType: "product",
      status: "approved",
      stock: 12,
    });
    assert.equal(application.listings[0].status, "pending");

    // Admin browser has no local seller row — shop comes from application only.
    const shops = buildShopsForAdmin([], [application]);
    assert.equal(shops.length, 1);
    assert.equal(shops[0].shopName, "Moss & Thread");
    assert.equal(shops[0].products.length, 1);
    assert.equal(shops[0].products[0].status, "pending");

    const pending = pendingProductsOnShops(shops);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].product.name, "Hemp tote");
  });

  it("merges Firestore listings onto a local approved shop (uid case mismatch)", () => {
    const localShop = {
      uid: "SellerUidABC",
      email: "seller@example.com",
      shopName: "Moss & Thread",
      slug: "moss-thread",
      status: "approved",
      products: [],
    };
    const application = {
      id: "selleruidabc",
      slug: "moss-thread",
      email: "seller@example.com",
      shopName: "Moss & Thread",
      status: "approved",
      appliedAt: "2026-12-01T00:00:00.000Z",
      listings: [
        {
          id: "sp-100",
          name: "Hemp tote",
          price: 28,
          category: "Apparel",
          listingType: "product",
          status: "pending",
          stock: 12,
        },
      ],
    };
    const shops = buildShopsForAdmin([localShop], [application]);
    assert.equal(shops.length, 1);
    assert.equal(shops[0].uid, "SellerUidABC");
    assert.equal(shops[0].products[0].status, "pending");
  });

  it("approve clears Pending and keeps listing on shop + seller overlay", () => {
    let application = {
      id: "selleruidabc",
      slug: "moss-thread",
      email: "seller@example.com",
      shopName: "Moss & Thread",
      status: "approved",
      appliedAt: "2026-12-01T00:00:00.000Z",
      listings: [
        {
          id: "sp-100",
          name: "Hemp tote",
          price: 28,
          category: "Apparel",
          listingType: "product",
          status: "pending",
          stock: 12,
        },
      ],
    };

    application = setListingStatus(application, "sp-100", "approved");
    const shops = buildShopsForAdmin(
      [
        {
          uid: "SellerUidABC",
          email: "seller@example.com",
          shopName: "Moss & Thread",
          slug: "moss-thread",
          status: "approved",
          products: [
            {
              id: "sp-100",
              name: "Hemp tote",
              status: "pending",
              listingType: "product",
            },
          ],
        },
      ],
      [application]
    );
    assert.equal(shops[0].products[0].status, "approved");
    assert.equal(pendingProductsOnShops(shops).length, 0);

    // Seller Hub overlay: local pending → approved from application.listings
    const localStatus = "pending";
    const remote = application.listings.find((row) => row.id === "sp-100");
    assert.equal(remote.status, "approved");
    assert.notEqual(localStatus, remote.status);
  });

  it("reject clears Pending and does not reappear as Pending", () => {
    let application = {
      id: "selleruidabc",
      slug: "moss-thread",
      email: "seller@example.com",
      shopName: "Moss & Thread",
      status: "approved",
      appliedAt: "2026-12-01T00:00:00.000Z",
      listings: [
        {
          id: "sp-200",
          name: "Scrap scarf",
          price: 18,
          category: "Apparel",
          listingType: "product",
          status: "pending",
          stock: 3,
        },
      ],
    };
    application = setListingStatus(application, "sp-200", "rejected");
    // Seller edit must not undo Admin reject.
    application = upsertListing(application, {
      id: "sp-200",
      name: "Scrap scarf (edited)",
      price: 19,
      category: "Apparel",
      listingType: "product",
      status: "pending",
      stock: 3,
    });
    assert.equal(application.listings[0].status, "rejected");
    assert.equal(application.listings[0].name, "Scrap scarf (edited)");

    const shops = buildShopsForAdmin([], [application]);
    assert.equal(pendingProductsOnShops(shops).length, 0);
    assert.equal(shops[0].products[0].status, "rejected");
  });

  it("approve → Live publicly; reject/pending stay off marketplace; email once", () => {
    let application = {
      id: "selleruidabc",
      slug: "moss-thread",
      email: "seller@example.com",
      shopName: "Moss & Thread",
      status: "approved",
      appliedAt: "2026-12-01T00:00:00.000Z",
      listings: [
        {
          id: "sp-100",
          name: "Hemp tote",
          price: 28,
          category: "Apparel",
          listingType: "product",
          status: "pending",
          stock: 12,
        },
        {
          id: "sp-200",
          name: "Scrap scarf",
          price: 18,
          category: "Apparel",
          listingType: "product",
          status: "pending",
          stock: 3,
        },
      ],
    };

    assert.equal(publicShopsFromApplications([application]).length, 0);

    application = setListingStatus(application, "sp-100", "approved");
    let publicShops = publicShopsFromApplications([application]);
    assert.equal(publicShops.length, 1);
    assert.equal(publicShops[0].listings.length, 1);
    assert.equal(publicShops[0].listings[0].id, "sp-100");
    assert.equal(publicShops[0].listings[0].status, "approved");

    const first = shouldSendProductLiveEmail(
      application.listings[0],
      "approved"
    );
    assert.equal(first.send, true);
    application = markLiveEmailSent(application, "sp-100");
    const second = shouldSendProductLiveEmail(
      application.listings.find((row) => row.id === "sp-100"),
      "approved"
    );
    assert.equal(second.send, false);
    assert.equal(second.reason, "already_sent");

    application = setListingStatus(application, "sp-200", "rejected");
    publicShops = publicShopsFromApplications([application]);
    assert.equal(publicShops[0].listings.length, 1);
    assert.ok(!publicShops[0].listings.some((row) => row.id === "sp-200"));
    assert.equal(
      shouldSendProductLiveEmail(
        application.listings.find((row) => row.id === "sp-200"),
        "rejected"
      ).send,
      false
    );
  });

  it("source: durable-first submit, Admin merge, Pending section, live email, public API", () => {
    const sellerContext = readFileSync(
      join(root, "src/contexts/seller-context.tsx"),
      "utf8"
    );
    assert.match(sellerContext, /status:\s*"pending"\s*as const/);
    assert.match(sellerContext, /local→firestore resync failed/);
    assert.match(sellerContext, /action:\s*"upsert-listing"/);

    const route = readFileSync(
      join(root, "src/app/api/shop-applications/route.ts"),
      "utf8"
    );
    assert.match(route, /prior\?\.status === "approved"/);
    assert.match(route, /verifyReadAfterWrite:\s*true/);
    assert.match(route, /product-live/);
    assert.match(route, /markListingLiveEmailSent/);

    const adminPanel = readFileSync(
      join(root, "src/components/admin/admin-sellers-panel.tsx"),
      "utf8"
    );
    assert.match(adminPanel, /Pending products/);
    assert.match(adminPanel, /shopsForAdmin\.flatMap/);
    assert.match(adminPanel, /s\.uid\.trim\(\)\.toLowerCase\(\) === key/);
    assert.match(adminPanel, /Listing approved, email failed/);

    const diagnostics = readFileSync(
      join(root, "src/app/api/shop-applications/diagnostics/route.ts"),
      "utf8"
    );
    assert.match(diagnostics, /listingsProbe|listings:/);
    assert.match(diagnostics, /adminListingsSummary/);
    assert.match(diagnostics, /Pending products/);

    const publicRoute = readFileSync(
      join(root, "src/app/api/marketplace/public/route.ts"),
      "utf8"
    );
    assert.match(publicRoute, /publicShopsFromApplications/);
    assert.match(publicRoute, /approved/);

    const hubUtils = readFileSync(
      join(root, "src/components/seller/seller-hub-utils.ts"),
      "utf8"
    );
    assert.match(hubUtils, /label:\s*"Live"/);
  });
});
