/**
 * Admin Products / Sellers filter helpers.
 * Run: npx mocha tests/admin-queue-filters.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("admin queue filters", function () {
  let filters;

  before(async function () {
    filters = await import("../src/lib/admin-queue-filters.ts");
  });

  it("maps seller listing status onto All / Pending / Live / Rejected", function () {
    assert.equal(filters.sellerListingStatus("pending"), "pending");
    assert.equal(filters.sellerListingStatus(undefined), "pending");
    assert.equal(filters.sellerListingStatus("approved"), "live");
    assert.equal(filters.sellerListingStatus("rejected"), "rejected");
    assert.equal(filters.matchesProductStatus("live", "all"), true);
    assert.equal(filters.matchesProductStatus("live", "pending"), false);
    assert.equal(filters.matchesProductStatus("rejected", "rejected"), true);
  });

  it("searches product name and still matches the older extra fields", function () {
    assert.equal(
      filters.matchesAdminTextSearch("bamboo", ["Bamboo bottle", "Kitchen"]),
      true
    );
    assert.equal(
      filters.matchesAdminTextSearch("kitchen", ["Bamboo bottle", "Kitchen"]),
      true
    );
    assert.equal(
      filters.matchesAdminTextSearch("tent", ["Bamboo bottle", "Kitchen"]),
      false
    );
    assert.equal(filters.matchesAdminTextSearch("  ", ["Anything"]), true);
  });

  it("filters shops by All / Pending / Approved / Paused and name or email", function () {
    const shop = { shopName: "Moss & Fern", email: "Ada@Moss.test" };
    assert.equal(filters.matchesShopSearch(shop, "moss"), true);
    assert.equal(filters.matchesShopSearch(shop, "ADA@moss"), true);
    assert.equal(filters.matchesShopSearch(shop, "fern shop"), false);
    assert.equal(filters.matchesShopStatus("approved", "all"), true);
    assert.equal(filters.matchesShopStatus("approved", "approved"), true);
    assert.equal(filters.matchesShopStatus("paused", "pending"), false);
    assert.equal(filters.matchesShopStatus("rejected", "paused"), false);
    assert.equal(filters.matchesShopStatus("rejected", "all"), true);
  });

  it("wires the Products and Sellers pages to those filters", function () {
    const products = readFileSync(
      join(root, "src/components/admin/admin-products-panel.tsx"),
      "utf8"
    );
    assert.match(products, /Search name, description, or Amazon URL/);
    assert.match(products, /label: "All"/);
    assert.match(products, /label: "Pending"/);
    assert.match(products, /label: "Live"/);
    assert.match(products, /label: "Rejected"/);
    assert.match(products, /Approve/);
    assert.match(products, /Reject/);
    assert.match(products, /AdminStatusBadge/);
    assert.match(products, /ensureLocalSellerListingForReview/);

    const page = readFileSync(join(root, "src/app/admin/page.tsx"), "utf8");
    assert.match(page, /AdminProductsPanel/);
    assert.match(page, /Add product/);

    const sellers = readFileSync(
      join(root, "src/components/admin/admin-sellers-panel.tsx"),
      "utf8"
    );
    assert.match(sellers, /Search by shop name or email/);
    assert.match(sellers, /label: "Approved"/);
    assert.match(sellers, /label: "Paused"/);
    assert.match(sellers, /Pending products/);
    assert.match(sellers, /shopsForAdmin\.flatMap/);
    assert.match(sellers, /summarizeAdminShopCounts\(shopsForAdmin\)/);
    assert.match(sellers, /lg:hidden/);
  });
});
