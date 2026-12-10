/**
 * Smoke: durable seller listings appear in Admin shops (merge + pending queue).
 * Run: node scripts/smoke-seller-listings-durable.mjs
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

function isAdminListingRow(product) {
  if (product.status === "pending" && product.listingType === "rental") {
    return false;
  }
  return true;
}

function pendingOnAdminShops(shops) {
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

function buildShops(allSellers, apps) {
  return allSellers.map((shop) => {
    const match = apps.find((application) =>
      applicationMatchesSeller(application, shop)
    );
    return mergeSellerWithApplication(shop, match);
  });
}

// --- assertions ---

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

assert.equal(
  applicationMatchesSeller(application, localShop),
  true,
  "uid-keyed application matches local approved shop"
);

const shops = buildShops([localShop], [application]);
assert.equal(shops.length, 1);
assert.equal(shops[0].products.length, 1, "Firestore listing merges into shop");
assert.equal(shops[0].products[0].id, "sp-100");
assert.equal(shops[0].products[0].status, "pending");

const pending = pendingOnAdminShops(shops);
assert.equal(pending.length, 1, "pending listing appears for Admin review");
assert.equal(pending[0].product.name, "Hemp tote");

// Status overlay: admin approve on application updates merged shop
const approvedApp = {
  ...application,
  listings: [{ ...application.listings[0], status: "approved" }],
};
const afterApprove = buildShops(
  [
    {
      ...localShop,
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
  [approvedApp]
);
assert.equal(afterApprove[0].products[0].status, "approved");
assert.equal(pendingOnAdminShops(afterApprove).length, 0);

// Source checks: durable path + fail-loud client
const sellerContext = readFileSync(
  join(root, "src/contexts/seller-context.tsx"),
  "utf8"
);
assert.match(
  sellerContext,
  /action:\s*"upsert-listing"/,
  "seller posts upsert-listing before local Pending"
);
assert.match(
  sellerContext,
  /Durable Firestore write first/,
  "listing submit documents durable-first pattern"
);
assert.match(
  sellerContext,
  /throw new Error\(\s*save\.error/,
  "listing save failures throw to the Seller Hub form"
);
assert.match(
  sellerContext,
  /status:\s*"pending"\s*as const/,
  "new Seller Hub listings force Pending (no trusted auto-approve skip)"
);
assert.match(
  sellerContext,
  /local→firestore resync failed/,
  "local-only products are resynced onto shopApplications.listings"
);

const route = readFileSync(
  join(root, "src/app/api/shop-applications/route.ts"),
  "utf8"
);
assert.match(route, /upsertStoredShopListing/);
assert.match(route, /setStoredShopListingStatus/);
assert.match(route, /listingStatus/);
assert.match(route, /verifyReadAfterWrite:\s*true/);
assert.match(
  route,
  /prior\?\.status === "approved"/,
  "API keeps Admin decisions; new rows stay Pending"
);

const server = readFileSync(
  join(root, "src/lib/shop-applications-server.ts"),
  "utf8"
);
assert.match(server, /export async function upsertStoredShopListing/);
assert.match(server, /export async function setStoredShopListingStatus/);
assert.match(server, /upsert verify failed/);

const rules = readFileSync(join(root, "firestore.rules"), "utf8");
assert.match(
  rules,
  /Owner upserts catalog listings on an approved shop/,
  "rules allow owner listing upsert on approved shops"
);
assert.match(
  rules,
  /Admin approve\/reject \(and live-email stamp\) on listing rows/,
  "rules allow admin listing status updates"
);
assert.match(
  server,
  /probeListingsWriteAccess/,
  "diagnostics listings dry-run probe exists"
);
assert.match(
  server,
  /LISTING_RULES_REMEDIATION/,
  "precise listing remediation copy"
);
assert.match(
  server,
  /updateMask=listings only/,
  "listing upsert documents listings-only write footprint"
);

const form = readFileSync(
  join(root, "src/components/seller/seller-listing-form.tsx"),
  "utf8"
);
assert.match(form, /Listing not saved/);
assert.match(form, /submitError/);

const adminPanel = readFileSync(
  join(root, "src/components/admin/admin-sellers-panel.tsx"),
  "utf8"
);
assert.match(adminPanel, /Pending products/);
assert.match(
  adminPanel,
  /shopsForAdmin\.flatMap/,
  "Listings tab reads shopsForAdmin (Firestore merge), not localStorage alone"
);

const diagnostics = readFileSync(
  join(root, "src/app/api/shop-applications/diagnostics/route.ts"),
  "utf8"
);
assert.match(diagnostics, /adminListingsSummary/);
assert.match(diagnostics, /canUpsertListings/);
assert.match(diagnostics, /listingsDryRun/);
assert.match(diagnostics, /opsAlert/);
assert.match(diagnostics, /probeListingsWriteAccess/);

const adminPage = readFileSync(join(root, "src/app/admin/page.tsx"), "utf8");
assert.match(
  adminPage,
  /AdminFirestoreOpsBanner/,
  "Admin shows Firestore ops banner when diagnostics flag stale rules / missing SA"
);

// Reject path: Admin reject → pending queue empty; seller edit keeps rejected.
const rejectedApp = {
  ...application,
  listings: [{ ...application.listings[0], status: "rejected", name: "Hemp tote" }],
};
const afterReject = buildShops([localShop], [rejectedApp]);
assert.equal(afterReject[0].products[0].status, "rejected");
assert.equal(pendingOnAdminShops(afterReject).length, 0);

console.log("smoke-seller-listings-durable: ok");
