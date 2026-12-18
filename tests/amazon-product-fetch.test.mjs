/**
 * Amazon product HTML parse + CDN helpers for bulk import.
 * Run: npx mocha tests/amazon-product-fetch.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("Amazon product fetch / parse", () => {
  let amazon;
  let fetchLib;

  before(async () => {
    register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));
    amazon = await import("../src/lib/amazon-affiliate.ts");
    fetchLib = await import("../src/lib/amazon-product-fetch.ts");
  });

  it("builds a CDN image URL for an ASIN", () => {
    assert.match(
      amazon.amazonCdnImageUrl("B07Y32TDQJ"),
      /m\.media-amazon\.com\/images\/P\/B07Y32TDQJ/
    );
  });

  it("parses title, image, GBP price, and description from product HTML", () => {
    const html = readFileSync(
      join(root, "tests/fixtures/amazon-product-dp-sample.html"),
      "utf8"
    );
    const parsed = fetchLib.parseAmazonProductHtml(html, {
      sourceUrl: "https://www.amazon.co.uk/dp/B07Y32TDQJ",
      asin: "B07Y32TDQJ",
    });
    assert.equal(parsed.detailsFetched, true);
    assert.match(parsed.title, /Colgate Bamboo/i);
    assert.match(parsed.imageUrl, /71HQn1IXZ4L/);
    assert.equal(parsed.price, 2.99);
    assert.equal(parsed.currency, "GBP");
    assert.ok(parsed.description && parsed.description.length > 20);
  });

  it("marks robot-check / empty pages as fetch failure", () => {
    const blocked = fetchLib.parseAmazonProductHtml(
      `<!--
        To discuss automated access to Amazon data please contact api-services-support@amazon.com.
      --><html><body>Robot Check</body></html>`,
      { sourceUrl: "https://www.amazon.co.uk/dp/B07Y32TDQJ", asin: "B07Y32TDQJ" }
    );
    assert.equal(blocked.detailsFetched, false);
    assert.equal(blocked.title, null);
    assert.match(blocked.imageUrl, /B07Y32TDQJ/);

    const missing = fetchLib.parseAmazonProductHtml(
      "<html><head><title>Page Not Found</title></head></html>",
      { sourceUrl: "https://www.amazon.co.uk/dp/NOPE", asin: "B00NOTFOUND" }
    );
    assert.equal(missing.detailsFetched, false);
  });

  it("builds a clean /dp fetch URL from an affiliate link", () => {
    const url = fetchLib.amazonProductFetchUrl(
      "https://www.amazon.co.uk/Colgate-Bamboo/dp/B07Y32TDQJ?tag=forestbuddies-21&psc=1"
    );
    assert.equal(url, "https://www.amazon.co.uk/dp/B07Y32TDQJ");
  });
});
