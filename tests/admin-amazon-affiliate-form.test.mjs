/**
 * Admin Amazon affiliate form: fields + catalog save wiring.
 * Run: npx mocha tests/admin-amazon-affiliate-form.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("Admin Amazon affiliate form", () => {
  it("exposes required fields and optional description / eco score", () => {
    const form = readFileSync(
      join(root, "src/components/admin/admin-amazon-affiliate-form.tsx"),
      "utf8"
    );
    assert.match(form, /Add Amazon affiliate product/);
    assert.match(form, /Product name/);
    assert.match(form, /Price \(£\)/);
    assert.match(form, /Amazon affiliate URL/);
    assert.match(form, /Image URL/);
    assert.match(form, /Category/);
    assert.match(form, /Short description/);
    assert.match(form, /Eco score/);
    assert.match(form, /commerceType: "affiliate"/);
    assert.match(form, /listingType: "product"/);
    assert.match(form, /saveAdminCatalogProduct/);
    assert.match(form, /Image URL is required/);
    assert.match(form, /extractAsinFromAmazonUrl/);
    assert.match(form, /Updated existing product|formatAmazonDuplicateSaveMessage/);
    assert.match(form, /isAmazonShortLink/);
  });

  it("is mounted on the admin Products tab", () => {
    const page = readFileSync(join(root, "src/app/admin/page.tsx"), "utf8");
    assert.match(page, /AdminAmazonAffiliateForm/);
    assert.match(page, /tab === "products"/);
    assert.match(page, /onSaved=\{async \(product\) =>/);
  });

  it("reuses Amazon URL validation from the catalog helper", () => {
    const catalog = readFileSync(
      join(root, "src/lib/admin-catalog-products.ts"),
      "utf8"
    );
    assert.match(catalog, /isValidAmazonAffiliateUrl/);
    assert.match(catalog, /commerceType === "affiliate"/);
  });
});
