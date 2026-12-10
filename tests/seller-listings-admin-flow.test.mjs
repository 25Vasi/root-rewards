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

    const routeLive = readFileSync(
      join(root, "src/app/api/shop-applications/route.ts"),
      "utf8"
    );
    assert.match(routeLive, /buildProductLiveListingUrl/);
    assert.match(routeLive, /imageUrl:\s*listing\.imageUrl/);

    const publicLib = readFileSync(
      join(root, "src/lib/public-marketplace.ts"),
      "utf8"
    );
    assert.match(publicLib, /imageUrl:\s*listingHeroImage/);
    assert.match(publicLib, /shopSlug:\s*shop\.slug/);
  });
});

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

function matchesMarketplaceSearch(product, rawTerm) {
  const term = String(rawTerm ?? "").trim().toLowerCase();
  if (!term) return true;
  const haystacks = [
    product.name,
    product.description,
    product.category,
    product.materials ?? "",
    product.providerName ?? "",
    product.shopName ?? "",
    ...(Array.isArray(product.tags) ? product.tags : []),
  ];
  return haystacks.some((value) =>
    String(value ?? "")
      .toLowerCase()
      .includes(term)
  );
}

function passesMarketplaceEcoFilter(product, minEcoScore, opts = {}) {
  const applyEco = opts.applyEco !== false;
  if (!applyEco) return true;
  if (product.listingType === "service" || product.listingType === "rental") {
    return true;
  }
  const isAffiliate =
    product.commerceType === "affiliate" ||
    Boolean(product.amazonAffiliateUrl?.trim());
  if (!isAffiliate && (product.sellerUid || product.shopName)) return true;
  return (product.sustainabilityScore ?? 0) >= minEcoScore;
}

function publicProductsFromShops(shops) {
  const out = [];
  for (const shop of shops) {
    for (const listing of shop.listings) {
      if (listing.status !== "approved") continue;
      out.push({
        id: listing.id,
        name: listing.name,
        description: listing.description || shop.shopName,
        category: listing.category,
        materials: listing.materials,
        tags: listing.tags,
        shopName: shop.shopName,
        shopSlug: shop.slug,
        sellerUid: shop.id,
        commerceType: "first_party",
        sustainabilityScore: listing.ecoScore ?? 0,
        imageUrl: listing.imageUrl || "/shop/cover-grove.svg",
        listingType: listing.listingType || "product",
        status: listing.status,
      });
    }
  }
  return out;
}

describe("product-live email URL builder", () => {
  it("builds /shop/{slug}/{id} absolute URLs", () => {
    const url = buildProductLiveListingUrl(
      "https://www.forestbuddies.com",
      "moss-thread",
      "sp-bamboo-1"
    );
    assert.equal(
      url,
      "https://www.forestbuddies.com/shop/moss-thread/sp-bamboo-1"
    );
  });

  it("encodes slug and listing id", () => {
    const url = buildProductLiveListingUrl(
      "https://www.forestbuddies.com/",
      "moss & thread",
      "sp 1"
    );
    assert.equal(
      url,
      "https://www.forestbuddies.com/shop/moss%20%26%20thread/sp%201"
    );
  });

  it("source wires builder into product-live email", () => {
    const source = readFileSync(
      join(root, "src/lib/product-live-url.ts"),
      "utf8"
    );
    assert.match(source, /buildProductLiveListingUrl/);
    assert.match(source, /\/shop\/\{slug\}\/\{listingId\}/);

    const route = readFileSync(
      join(root, "src/app/api/shop-applications/route.ts"),
      "utf8"
    );
    assert.match(route, /buildProductLiveListingUrl\(/);
    assert.doesNotMatch(
      route,
      /productUrl = `\$\{appUrl\}\/shop\/\$\{encodeURIComponent\(shopSlug\)\}`/
    );

    const shopPage = readFileSync(
      join(root, "src/app/(marketing)/shop/[slug]/page.tsx"),
      "utf8"
    );
    assert.match(shopPage, /listingIdFromSearchParams/);
    assert.match(shopPage, /deepListingId/);
    assert.match(shopPage, /shopListingPath/);
  });
});

describe("marketplace search includes approved seller listings", () => {
  const shops = publicShopsFromApplications([
    {
      id: "seller-1",
      shopName: "Bamboo Grove",
      slug: "bamboo-grove",
      status: "approved",
      listings: [
        {
          id: "sell-bamboo",
          name: "Bamboo utensil set",
          description: "Zero-waste kitchen tools",
          category: "Kitchen",
          materials: "organic bamboo",
          tags: ["bamboo", "kitchen"],
          ecoScore: 0,
          status: "approved",
          listingType: "product",
          imageUrl: "data:image/jpeg;base64,abc",
        },
        {
          id: "sell-pending",
          name: "Bamboo pending bowl",
          status: "pending",
          listingType: "product",
        },
        {
          id: "sell-rejected",
          name: "Bamboo rejected bowl",
          status: "rejected",
          listingType: "product",
        },
      ],
    },
  ]);

  const sellerProducts = publicProductsFromShops(shops);
  const affiliate = {
    id: "amz-bamboo",
    name: "Bamboo cutting board",
    description: "Amazon kitchen",
    category: "Kitchen",
    commerceType: "affiliate",
    amazonAffiliateUrl: "https://amazon.example/x",
    sustainabilityScore: 92,
    listingType: "product",
  };
  const catalog = [...sellerProducts, affiliate];

  it("exposes only approved seller listings from public shops", () => {
    assert.equal(shops.length, 1);
    assert.equal(shops[0].listings.length, 1);
    assert.equal(shops[0].listings[0].id, "sell-bamboo");
    assert.equal(sellerProducts.length, 1);
    assert.equal(sellerProducts[0].imageUrl, "data:image/jpeg;base64,abc");
  });

  it("search 'bamboo' returns seller + affiliate; never pending/rejected", () => {
    const hits = catalog.filter((product) =>
      matchesMarketplaceSearch(product, "bamboo")
    );
    assert.ok(hits.some((p) => p.id === "sell-bamboo"));
    assert.ok(hits.some((p) => p.id === "amz-bamboo"));
    assert.ok(!hits.some((p) => p.id === "sell-pending"));
    assert.ok(!hits.some((p) => p.id === "sell-rejected"));
  });

  it("seller rows pass eco filter even with sustainabilityScore 0", () => {
    const seller = sellerProducts[0];
    assert.equal(seller.sustainabilityScore, 0);
    assert.equal(passesMarketplaceEcoFilter(seller, 70, { applyEco: true }), true);
    assert.equal(
      passesMarketplaceEcoFilter(
        { ...affiliate, sustainabilityScore: 40 },
        70,
        { applyEco: true }
      ),
      false
    );
  });

  it("matches shop name, materials, and tags case-insensitively", () => {
    assert.equal(
      matchesMarketplaceSearch(sellerProducts[0], "BAMBOO GROVE"),
      true
    );
    assert.equal(
      matchesMarketplaceSearch(sellerProducts[0], "Organic Bamboo"),
      true
    );
    assert.equal(matchesMarketplaceSearch(sellerProducts[0], "kitchen"), true);
  });

  it("source wires search helpers + seller badge", () => {
    const searchLib = readFileSync(
      join(root, "src/lib/marketplace-search.ts"),
      "utf8"
    );
    assert.match(searchLib, /matchesMarketplaceSearch/);
    assert.match(searchLib, /passesMarketplaceEcoFilter/);
    assert.match(searchLib, /isSellerMarketplaceListing/);

    const marketplace = readFileSync(
      join(root, "src/app/(marketing)/marketplace/MarketplaceClient.tsx"),
      "utf8"
    );
    assert.match(marketplace, /matchesMarketplaceSearch/);
    assert.match(marketplace, /passesMarketplaceEcoFilter/);
    assert.match(marketplace, /isSellerMarketplaceListing/);
    assert.match(marketplace, /openListingDetail/);
  });
});

const PLACEHOLDER = "/shop/cover-grove.svg";
const DURABLE_MAX = 400_000;

function normalizeListingImageUrlDetailed(raw) {
  if (raw == null) return { ok: true, imageUrl: undefined };
  if (typeof raw !== "string") {
    return { ok: false, error: "Listing photo must be a string URL or data URL." };
  }
  const value = raw.trim();
  if (!value) return { ok: true, imageUrl: undefined };
  if (value.startsWith("data:image/")) {
    if (value.length > DURABLE_MAX) {
      return {
        ok: false,
        error: `Listing photo is too large for durable storage (${value.length} chars; max ${DURABLE_MAX}).`,
      };
    }
    return { ok: true, imageUrl: value };
  }
  if (/^https?:\/\//i.test(value) || value.startsWith("/")) {
    return { ok: true, imageUrl: value.slice(0, 2000) };
  }
  return { ok: false, error: "invalid" };
}

function listingHeroImage(imageUrl) {
  const trimmed = String(imageUrl ?? "").trim();
  if (!trimmed || trimmed === PLACEHOLDER) return PLACEHOLDER;
  return trimmed;
}

function upsertListingPreservingLive(application, listingInput) {
  const prior = application.listings.find((row) => row.id === listingInput.id);
  const status =
    prior?.status === "approved" || prior?.status === "rejected"
      ? prior.status
      : "pending";
  const imageResult = normalizeListingImageUrlDetailed(listingInput.imageUrl);
  if (!imageResult.ok) {
    return { application, error: imageResult.error };
  }
  const listing = {
    ...listingInput,
    status,
    imageUrl: imageResult.imageUrl || prior?.imageUrl,
    liveEmailSentAt: prior?.liveEmailSentAt,
  };
  const listings = prior
    ? application.listings.map((row) =>
        row.id === listing.id ? { ...prior, ...listing } : row
      )
    : [...application.listings, listing];
  return { application: { ...application, listings }, listing };
}

describe("image persistence upsert → public API → card mapping", () => {
  it("keeps imageUrl through upsert and public card mapping (no placeholder)", () => {
    let application = {
      id: "seller-photo",
      shopName: "Cutlery Co",
      slug: "cutlery-co",
      status: "approved",
      listings: [],
    };
    const photo = "data:image/jpeg;base64," + "b".repeat(1200);
    const saved = upsertListingPreservingLive(application, {
      id: "sp-bamboo-cutlery",
      name: "Bamboo Travel Cutlery Set",
      price: 14,
      category: "Kitchen",
      listingType: "product",
      status: "pending",
      stock: 20,
      imageUrl: photo,
    });
    assert.equal(saved.error, undefined);
    application = saved.application;
    application = setListingStatus(application, "sp-bamboo-cutlery", "approved");

    const shops = publicShopsFromApplications([application]);
    const products = publicProductsFromShops(shops);
    assert.equal(products.length, 1);
    assert.equal(products[0].imageUrl, photo);
    assert.notEqual(products[0].imageUrl, PLACEHOLDER);
    assert.equal(listingHeroImage(products[0].imageUrl), photo);
  });

  it("uses placeholder only when durable imageUrl is missing", () => {
    assert.equal(listingHeroImage(undefined), PLACEHOLDER);
    assert.equal(listingHeroImage(""), PLACEHOLDER);
    assert.equal(listingHeroImage(PLACEHOLDER), PLACEHOLDER);
    assert.equal(
      listingHeroImage("data:image/jpeg;base64,abc"),
      "data:image/jpeg;base64,abc"
    );
  });

  it("rejects oversized data URLs instead of silently dropping them", () => {
    const huge = "data:image/jpeg;base64," + "x".repeat(DURABLE_MAX);
    const result = normalizeListingImageUrlDetailed(huge);
    assert.equal(result.ok, false);
    assert.match(result.error, /too large/i);

    const application = {
      id: "seller-photo",
      shopName: "Cutlery Co",
      slug: "cutlery-co",
      status: "approved",
      listings: [
        {
          id: "sp-bamboo-cutlery",
          name: "Bamboo Travel Cutlery Set",
          status: "approved",
          listingType: "product",
          liveEmailSentAt: "2026-12-09T10:00:00.000Z",
        },
      ],
    };
    const saved = upsertListingPreservingLive(application, {
      id: "sp-bamboo-cutlery",
      name: "Bamboo Travel Cutlery Set",
      imageUrl: huge,
      status: "approved",
    });
    assert.match(saved.error || "", /too large/i);
    assert.equal(
      saved.application.listings[0].liveEmailSentAt,
      "2026-12-09T10:00:00.000Z"
    );
  });

  it("update-image-on-live-listing keeps Live + liveEmailSentAt (no re-email)", () => {
    let application = {
      id: "seller-photo",
      shopName: "Cutlery Co",
      slug: "cutlery-co",
      status: "approved",
      listings: [
        {
          id: "sp-bamboo-cutlery",
          name: "Bamboo Travel Cutlery Set",
          status: "approved",
          listingType: "product",
          stock: 5,
          price: 14,
          category: "Kitchen",
          liveEmailSentAt: "2026-12-09T10:00:00.000Z",
        },
      ],
    };
    const nextPhoto = "data:image/jpeg;base64,newphoto";
    const saved = upsertListingPreservingLive(application, {
      id: "sp-bamboo-cutlery",
      name: "Bamboo Travel Cutlery Set",
      price: 14,
      category: "Kitchen",
      listingType: "product",
      stock: 5,
      imageUrl: nextPhoto,
      status: "pending",
    });
    assert.equal(saved.error, undefined);
    application = saved.application;
    const listing = application.listings[0];
    assert.equal(listing.status, "approved");
    assert.equal(listing.imageUrl, nextPhoto);
    assert.equal(listing.liveEmailSentAt, "2026-12-09T10:00:00.000Z");
    const mail = shouldSendProductLiveEmail(listing, "approved");
    assert.equal(mail.send, false);
    assert.equal(mail.reason, "already_sent");
  });

  it("source wires loud image rejection, resync, admin replace, recovery", () => {
    const server = readFileSync(
      join(root, "src/lib/shop-applications-server.ts"),
      "utf8"
    );
    assert.match(server, /normalizeListingImageUrlDetailed/);
    assert.match(server, /updateStoredShopListingImage/);
    assert.match(server, /recoverMissingListingImagesFromCatalog/);
    assert.match(server, /too large for durable storage/);

    const route = readFileSync(
      join(root, "src/app/api/shop-applications/route.ts"),
      "utf8"
    );
    assert.match(route, /replace-listing-image/);
    assert.match(route, /updateStoredShopListingImage/);

    const sellerContext = readFileSync(
      join(root, "src/contexts/seller-context.tsx"),
      "utf8"
    );
    assert.match(sellerContext, /prepareDurableListingImage/);
    assert.match(sellerContext, /listingsMissingDurableImage/);
    assert.match(sellerContext, /backfillListingPhoto/);
    assert.match(sellerContext, /localListingPhotoCandidate/);

    const adminPanel = readFileSync(
      join(root, "src/components/admin/admin-sellers-panel.tsx"),
      "utf8"
    );
    assert.match(adminPanel, /No photo/);
    assert.match(adminPanel, /replaceListingPhoto/);

    const publicRoute = readFileSync(
      join(root, "src/app/api/marketplace/public/route.ts"),
      "utf8"
    );
    assert.match(publicRoute, /recoverMissingListingImagesFromCatalog/);
  });
});
