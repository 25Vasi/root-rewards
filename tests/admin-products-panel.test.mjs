/**
 * Admin Products list actions, source badges, and duplicate hints.
 * Run: npx mocha tests/admin-products-panel.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("Admin Products panel consistency", () => {
  it("always shows Edit and Delete, and review buttons only when pending", () => {
    const panel = readFileSync(
      join(root, "src/components/admin/admin-products-panel.tsx"),
      "utf8"
    );
    assert.match(panel, /Amazon affiliate/);
    assert.match(panel, /First-party/);
    assert.match(panel, /"Service"/);
    assert.match(panel, /"Hire"/);
    assert.match(panel, /onEdit\(row\.catalog\)/);
    assert.match(panel, /onDelete\(row\.catalog\.id\)/);
    assert.match(panel, /row\.status === "pending"/);
    assert.match(panel, /amazonAffiliateUrl/);
    assert.match(panel, /amazonDisplayTitle/);
    assert.match(panel, /Search name, description, ASIN, or Amazon URL/);
    assert.match(panel, /ASIN \{row\.amazonAsin\}/);
    assert.match(panel, /font-mono text-sm font-semibold tracking-wide text-primary/);
    assert.match(panel, /Possible duplicate/);
    assert.match(panel, /catalogAmazonAsin/);
    assert.doesNotMatch(panel, /row\.status !== "live"/);
    assert.doesNotMatch(panel, /row\.status !== "rejected"/);
  });

  it("shows the catalog price or See price on Amazon", () => {
    const panel = readFileSync(
      join(root, "src/components/admin/admin-products-panel.tsx"),
      "utf8"
    );
    assert.match(panel, /formatCatalogPrice/);
    assert.match(panel, /AMAZON_SEE_PRICE_LABEL/);
    assert.match(panel, /text-amber-800/);
    assert.match(panel, /amazonAdminAvailabilityStatus/);
    assert.match(panel, /amazonAvailability/);
    assert.match(panel, /Unavailable/);
    assert.match(panel, /Available/);
  });

  it("keeps bulk Amazon rows live by default", () => {
    const panel = readFileSync(
      join(root, "src/components/admin/admin-products-panel.tsx"),
      "utf8"
    );
    assert.match(panel, /hit && !amazonAffiliate \? stored : "approved"/);
  });
});
