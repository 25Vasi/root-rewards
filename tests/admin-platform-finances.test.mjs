/**
 * Admin Overview Amazon listing counts + platform finance placeholders.
 * Run: npx mocha tests/admin-platform-finances.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { register } from "node:module";

describe("admin-platform-finances", () => {
  let lib;
  before(async () => {
    register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));
    lib = await import("../src/lib/admin-platform-finances.ts");
  });

  it("counts Amazon affiliate catalog products (type or legacy URL)", () => {
    assert.equal(
      lib.countAmazonAffiliateListings([
        { commerceType: "affiliate", amazonAffiliateUrl: "https://amzn.to/x" },
        { commerceType: "first_party" },
        { commerceType: "first_party", amazonAffiliateUrl: "https://amzn.to/y" },
        { commerceType: "affiliate" },
      ]),
      3
    );
    assert.equal(lib.countAmazonAffiliateListings([]), 0);
  });

  it("exposes zero earnings placeholder ready for Associates wiring", () => {
    assert.equal(lib.AMAZON_AFFILIATE_EARNINGS_PLACEHOLDER.amountGbp, 0);
    assert.match(
      lib.AMAZON_AFFILIATE_EARNINGS_PLACEHOLDER.statusLabel,
      /coming soon/i
    );
    assert.match(
      lib.AMAZON_AFFILIATE_EARNINGS_PLACEHOLDER.connectNote,
      /Associates/i
    );
  });

  it("lists fixed-cost schedule lines and sums only known amounts", () => {
    assert.ok(lib.PLATFORM_FIXED_COSTS.length >= 3);
    assert.equal(lib.sumKnownPlatformCostsGbp(), null);
    assert.equal(
      lib.sumKnownPlatformCostsGbp([
        {
          id: "a",
          label: "A",
          amountGbp: 12.5,
          cadence: "monthly",
          nextPaymentNote: "x",
        },
        {
          id: "b",
          label: "B",
          amountGbp: null,
          cadence: "yearly",
          nextPaymentNote: "y",
        },
        {
          id: "c",
          label: "C",
          amountGbp: 7.5,
          cadence: "monthly",
          nextPaymentNote: "z",
        },
      ]),
      20
    );
    assert.equal(lib.PLATFORM_FEE_OVERVIEW.percent, 10);
  });
});
