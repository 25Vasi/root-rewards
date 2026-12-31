/**
 * Admin bulk Amazon affiliate form: parse helpers + UI wiring.
 * Run: npx mocha tests/admin-amazon-bulk-affiliate-form.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("Admin Amazon bulk affiliate form", () => {
  let amazon;

  before(async () => {
    register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));
    amazon = await import("../src/lib/amazon-affiliate.ts");
  });

  it("exposes bulk form fields and save wiring", () => {
    const form = readFileSync(
      join(root, "src/components/admin/admin-amazon-bulk-affiliate-form.tsx"),
      "utf8"
    );
    assert.match(form, /Bulk add Amazon products/);
    assert.match(form, /Amazon URLs or ASINs/);
    assert.match(form, /Category for all/);
    assert.match(form, /Auto-detect from Amazon page/);
    assert.match(form, /optional override/);
    assert.match(form, /AMAZON_CATEGORY_FALLBACK/);
    assert.match(form, /categoryDetected/);
    assert.match(form, /resolveImportCategory/);
    assert.match(form, /canonicalizeAmazonSaveCategory/);
    assert.match(form, /commerceType: "affiliate"/);
    assert.match(form, /listingType: "product"/);
    assert.match(form, /saveAdminCatalogProduct/);
    assert.match(form, /parseAmazonBulkLine/);
    assert.match(form, /\/api\/admin\/amazon-product/);
    assert.match(form, /x-admin-email/);
    assert.match(form, /formatAmazonBulkSuccessMessage/);
    assert.match(form, /fallback/);
    const display = readFileSync(
      join(root, "src/lib/amazon-catalog-display.ts"),
      "utf8"
    );
    assert.match(display, /full details/);
    assert.match(display, /partial/);
    assert.match(display, /fallback/);
    assert.match(display, /real GBP price/);
    assert.match(display, /fell back to See price on Amazon/);
    assert.match(display, /Added \$\{created\} new/);
    assert.match(display, /already existed and/);
    assert.match(display, /skippedProducts/);
    assert.match(display, /Failed:/);
    assert.match(display, /Unavailable:/);
    assert.match(form, /priceFallback/);
    assert.match(form, /fetched\.price|opts\.fetched\.price/);
    assert.match(form, /\/product-placeholder\.svg/);
    assert.match(form, /amazonDisplayTitle/);
    assert.match(form, /formatAmazonRefreshSuccessMessage/);
    assert.match(form, /See price on Amazon|amazonHasListedPrice/);
    assert.match(form, /fetchProductDetailsWithRetry/);
    assert.match(form, /formatAmazonBulkSuccessMessage/);
    assert.match(form, /<select/);
    assert.match(form, /AMAZON_IMPORT_CATEGORIES/);
    assert.match(form, /Refresh existing Amazon listings/);
    assert.match(form, /fill missing titles/);
    assert.match(form, /listAdminCatalogProducts/);
    assert.match(form, /findCatalogProductByAsin/);
    assert.match(form, /resolvedAsin/);
    assert.match(form, /created/);
    assert.match(form, /updated/);
    assert.match(form, /skipped/);
    assert.match(form, /skippedProducts/);
    assert.match(form, /updatedProducts/);
    assert.match(form, /amazonExistingListingLabel/);
    assert.match(form, /amazonBulkExistingListingChanged/);
    assert.match(form, /catalogProductCount/);
    assert.match(form, /totalProducts/);
    assert.match(display, /Catalog now has/);
    assert.match(form, /existing/);
    assert.match(form, /If an ASIN is already listed/);
    assert.match(display, /already existed and \$\{auxiliary\} \$\{verb\}/);
    assert.match(display, /updatedProducts/);
    assert.match(form, /Keep a saved GBP price when the latest fetch has no confirmed featured amount/);
    assert.match(form, /Unavailable listings never keep or invent a GBP amount/);
    assert.match(form, /amazonAvailable/);
    assert.match(form, /availableCount/);
    assert.match(form, /unavailableCount/);
    assert.match(form, /first check/);
    assert.match(form, /opts\.existing && amazonHasListedPrice\(opts\.existing\.price\)/);
    assert.match(form, /failed \(invalid or could not save\)/);
  });

  it("is mounted on the admin Products tab next to the single form", () => {
    const page = readFileSync(join(root, "src/app/admin/page.tsx"), "utf8");
    assert.match(page, /AdminAmazonAffiliateForm/);
    assert.match(page, /AdminAmazonBulkAffiliateForm/);
    assert.match(page, /tab === "products"/);
    assert.match(page, /xl:grid-cols-2/);
  });

  it("parses bare ASINs into tagged affiliate URLs", () => {
    const result = amazon.parseAmazonBulkLine("B08N5WRWNW");
    assert.equal(result.ok, true);
    assert.equal(result.asin, "B08N5WRWNW");
    assert.match(result.affiliateUrl, /\/dp\/B08N5WRWNW/);
    assert.match(result.affiliateUrl, /tag=forestbuddies-/);
    assert.equal(result.name, "Amazon UK listing");
    assert.doesNotMatch(result.name, /B08N5WRWNW/);
  });

  it("parses product URLs, keeps slug title, and applies platform tag", () => {
    const result = amazon.parseAmazonBulkLine(
      "https://www.amazon.co.uk/Bamboo-Toothbrush-Set/dp/B0EXAMPLE01"
    );
    assert.equal(result.ok, true);
    assert.equal(result.asin, "B0EXAMPLE01");
    assert.match(result.affiliateUrl, /tag=forestbuddies-21/);
    assert.match(result.name, /Bamboo Toothbrush Set/i);
  });

  it("reports invalid lines without treating them as success", () => {
    const bad = amazon.parseAmazonBulkLine("https://example.com/not-amazon");
    assert.equal(bad.ok, false);
    assert.match(bad.reason, /Not a valid Amazon/);

    const empty = amazon.parseAmazonBulkLine("   ");
    assert.equal(empty.ok, false);
  });

  it("splits textarea lines and skips blanks", () => {
    const lines = amazon.splitAmazonBulkLines(
      "B08N5WRWNW\n\nhttps://www.amazon.com/dp/B0EXAMPLE02\n  \n"
    );
    assert.deepEqual(lines, [
      "B08N5WRWNW",
      "https://www.amazon.com/dp/B0EXAMPLE02",
    ]);
  });
});
