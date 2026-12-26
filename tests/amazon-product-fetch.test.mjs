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

  it("reads buybox GBP from customerVisiblePrice and apex price-to-pay", () => {
    const html = `
      <input type="hidden" name="items[0.base][customerVisiblePrice][displayString]" value="£8.22" />
      <span class="a-price apex-pricetopay-value"><span class="a-offscreen">£8.22</span></span>
      <div id="corePrice_feature_div"><span class="a-offscreen">£0.79</span></div>
    `;
    const parsed = fetchLib.extractPrice(html);
    assert.equal(parsed.price, 8.22);
    assert.equal(parsed.currency, "GBP");
  });

  it("reads live UK buybox hidden fields and skips empty price-to-pay labels", () => {
    const html = `
      <input type="hidden" name="items[0.base][customerVisiblePrice][amount]" value="1.57" />
      <input type="hidden" name="items[0.base][customerVisiblePrice][currencyCode]" value="GBP" />
      <input type="hidden" name="items[0.base][customerVisiblePrice][displayString]" value="£1.57" />
      <span class="a-price priceToPay apex-pricetopay-value"><span class="a-offscreen"> </span></span>
      <span id="apex-pricetopay-accessibility-label"> £1.57 </span>
      <span class="a-price"><span class="a-offscreen">£1.89</span></span>
    `;
    const parsed = fetchLib.extractPrice(html);
    assert.equal(parsed.price, 1.57);
    assert.equal(parsed.currency, "GBP");
  });

  it("parses title, image, and GBP price from reader markdown", () => {
    const text = readFileSync(
      join(root, "tests/fixtures/amazon-product-jina-sample.md"),
      "utf8"
    );
    const parsed = fetchLib.parseAmazonReaderText(text, {
      sourceUrl: "https://www.amazon.co.uk/gp/aw/d/B08GMBM71Q",
      asin: "B08GMBM71Q",
    });
    assert.equal(parsed.detailsFetched, true);
    assert.match(parsed.title, /HUMBLE CO/i);
    assert.match(parsed.imageUrl, /61NQ7xLfPeL/);
    assert.equal(parsed.price, 1.57);
    assert.equal(parsed.currency, "GBP");
  });

  it("rejects reader 503 / bare Amazon titles", () => {
    const blocked = fetchLib.parseAmazonReaderText(
      "Title: 503 - Service Unavailable Error\n\nMarkdown Content: blocked",
      { sourceUrl: "https://www.amazon.co.uk/dp/B08GMBM71Q", asin: "B08GMBM71Q" }
    );
    assert.equal(blocked.detailsFetched, false);
    assert.equal(blocked.title, null);
    assert.match(blocked.imageUrl, /B08GMBM71Q/);
  });

  it("parses markdown.new title and USD buybox, ignoring later sponsored images", () => {
    const text = readFileSync(
      join(root, "tests/fixtures/amazon-product-markdown-new-sample.md"),
      "utf8"
    );
    const parsed = fetchLib.parseAmazonReaderText(text, {
      sourceUrl: "https://www.amazon.co.uk/dp/B08GMBM71Q",
      asin: "B08GMBM71Q",
    });
    assert.equal(parsed.detailsFetched, true);
    assert.match(parsed.title, /HUMBLE CO/i);
    assert.equal(parsed.price, 2.01);
    assert.equal(parsed.currency, "USD");
    assert.match(parsed.imageUrl, /images\/P\/B08GMBM71Q/);
    assert.doesNotMatch(parsed.imageUrl, /71y\+WZX\+G2L/);
  });

  it("parses urltomarkdown title and upgrades the product thumbnail", () => {
    const text = readFileSync(
      join(root, "tests/fixtures/amazon-product-urltomarkdown-sample.md"),
      "utf8"
    );
    const parsed = fetchLib.parseAmazonReaderText(text, {
      sourceUrl: "https://www.amazon.co.uk/dp/B08GMBM71Q",
      asin: "B08GMBM71Q",
    });
    assert.equal(parsed.detailsFetched, true);
    assert.match(parsed.title, /HUMBLE CO/i);
    assert.match(parsed.imageUrl, /31qVApXVe6L/);
    assert.match(parsed.imageUrl, /_AC_SL1500_/);
  });

  it("skips unsized Amazon ad strips and keeps the product photo", () => {
    const html = `
      <span id="productTitle">Harbour Housewares Glass Containers</span>
      <img alt="The Man with the Bag" src="https://m.media-amazon.com/images/I/11I3kw9F0KL.jpg" />
      <img src="https://m.media-amazon.com/images/I/81mK-4MZ-XL._AC_UF894,1000_QL80_.jpg" />
      <input type="hidden" name="items[0.base][customerVisiblePrice][displayString]" value="£20.99" />
    `;
    const parsed = fetchLib.parseAmazonProductHtml(html, {
      sourceUrl: "https://www.amazon.co.uk/dp/B0DXQB6VPW",
      asin: "B0DXQB6VPW",
    });
    assert.equal(parsed.detailsFetched, true);
    assert.match(parsed.imageUrl, /81mK-4MZ-XL/);
    assert.doesNotMatch(parsed.imageUrl, /11I3kw9F0KL/);
    assert.equal(parsed.price, 20.99);
  });
});
