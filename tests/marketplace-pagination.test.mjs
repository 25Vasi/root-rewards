/**
 * Marketplace shopper lists show 12 listings, then Load more.
 * Run: npx mocha tests/marketplace-pagination.test.mjs --timeout 10000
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

describe("marketplace batch helpers", () => {
  let page;

  before(async () => {
    const outfile = join(
      mkdtempSync(join(tmpdir(), "marketplace-page-")),
      "pagination.mjs"
    );
    await esbuild.build({
      entryPoints: [join(root, "src/lib/marketplace-pagination.ts")],
      bundle: true,
      format: "esm",
      platform: "node",
      outfile,
    });
    page = await import(pathToFileURL(outfile).href);
  });

  it("loads 12 listings per batch", () => {
    assert.equal(page.MARKETPLACE_BATCH_SIZE, 12);
    assert.equal(page.clampMarketplaceVisibleCount(12, 75), 12);
    assert.equal(page.nextMarketplaceVisibleCount(12, 75), 24);
    assert.equal(page.nextMarketplaceVisibleCount(72, 75), 75);
    assert.equal(page.marketplaceListingsRemaining(12, 75), 63);
  });

  it("does not ask for more than the matching list", () => {
    assert.equal(page.clampMarketplaceVisibleCount(12, 5), 5);
    assert.equal(page.clampMarketplaceVisibleCount(99, 5), 5);
    assert.equal(page.nextMarketplaceVisibleCount(5, 5), 5);
    assert.equal(page.marketplaceListingsRemaining(5, 5), 0);
    assert.equal(page.clampMarketplaceVisibleCount(12, 0), 0);
  });

  it("treats a new filter, search, or sort key as a fresh first batch", () => {
    const all = page.marketplaceListingQueryKey({
      section: "all",
      search: "",
      category: "All",
      minPrice: "",
      maxPrice: "",
      minEcoScore: 70,
      bestDealsOnly: false,
      providerFilter: "all",
    });
    const kitchen = page.marketplaceListingQueryKey({
      section: "all",
      search: "",
      category: "Kitchen",
      minPrice: "",
      maxPrice: "",
      minEcoScore: 70,
      bestDealsOnly: false,
      providerFilter: "all",
    });
    const searched = page.marketplaceListingQueryKey({
      section: "all",
      search: "toothbrush",
      category: "All",
      minPrice: "",
      maxPrice: "",
      minEcoScore: 70,
      bestDealsOnly: false,
      providerFilter: "all",
    });
    const products = page.marketplaceListingQueryKey({
      section: "products",
      search: "",
      category: "All",
      minPrice: "",
      maxPrice: "",
      minEcoScore: 70,
      bestDealsOnly: false,
      providerFilter: "all",
    });
    assert.notEqual(all, kitchen);
    assert.notEqual(all, searched);
    assert.notEqual(all, products);
  });
});

describe("marketplace listing UI uses batches", () => {
  it("slices the filtered list and resets the batch from the listing query key", () => {
    const client = read("src/app/(marketing)/marketplace/MarketplaceClient.tsx");
    assert.match(client, /MARKETPLACE_BATCH_SIZE/);
    assert.match(client, /marketplaceListingQueryKey/);
    assert.match(client, /filteredListings\.slice\(0, visibleListingCount\)/);
    assert.match(client, /listingBatch\.queryKey === listingQueryKey/);
    assert.match(client, /listingBatch\.queryKey !== listingQueryKey/);
    assert.match(client, /visible: MARKETPLACE_BATCH_SIZE/);
    assert.match(client, /Load more|marketplace\.loadmore/);
    assert.match(client, /min-h-12/);
    assert.match(client, /visibleListings/);
    assert.doesNotMatch(client, /items=\{filteredListings\}/);
  });

  it("shows Amazon price or See price on Amazon in the normal price area", () => {
    const client = read("src/app/(marketing)/marketplace/MarketplaceClient.tsx");
    const detail = read("src/components/marketplace/marketplace-product-detail.tsx");
    assert.match(client, /formatCatalogPrice\(product\)/);
    assert.match(client, /Shop Amazon UK|ProductPartnerLinks/);
    assert.doesNotMatch(
      client,
      /rounded-lg border border-primary\/20 bg-primary\/5/
    );
    assert.doesNotMatch(
      detail,
      /rounded-lg border border-primary\/20 bg-primary\/5/
    );
    assert.match(client, /min-h-12 text-sm sm:min-h-11/);
    assert.match(client, /isAmazonCard \? "px-3" : "px-4"/);
    assert.match(client, /min-h-12 px-4 text-base sm:min-h-11/);
    assert.match(client, /text-lg font-semibold tabular-nums text-primary sm:text-xl/);
    assert.match(
      client,
      /sm:flex-row sm:flex-wrap sm:items-center sm:justify-between/
    );
    assert.match(
      client,
      /sm:@min-\[19rem\]:flex-row sm:@min-\[19rem\]:flex-nowrap sm:@min-\[19rem\]:items-end/
    );
    assert.match(client, /flex w-full flex-nowrap items-center gap-1.5/);
    assert.match(
      client,
      /min-w-0 flex-1 text-lg font-semibold leading-snug text-primary sm:text-xl sm:@min-\[19rem\]:text-sm/
    );
    assert.match(client, /\[&_svg\]:hidden/);
  });

  it("leaves the admin product list unpaged", () => {
    const admin = read("src/components/admin/admin-products-panel.tsx");
    assert.doesNotMatch(admin, /MARKETPLACE_BATCH_SIZE/);
    assert.doesNotMatch(admin, /Load more/);
    assert.match(admin, /visible\.map/);
  });
});
