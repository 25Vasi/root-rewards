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

  it("ignores a lower twister from-price and another variant", () => {
    const html = `
      <span id="productTitle">Harbour Housewares Glass Containers</span>
      <div id="corePrice_desktop"><div class="a-section a-spacing-small"></div></div>
      <script type="a-state">{"defaultAsin":"B0OTHERASIN","dimensionValueState":"AVAILABLE","slots":[{"displayData":{"olpMessage":"1 option from £25.99","priceWithoutCurrencySymbol":"25.99"}}]}</script>
      <script type="a-state">{"defaultAsin":"B0DXQB6VPW","dimensionValueState":"SELECTED","slots":[{"displayData":{"olpMessage":"2 options from £11.89","priceWithoutCurrencySymbol":"11.893"}}]}</script>
    `;
    const parsed = fetchLib.parseAmazonProductHtml(html, {
      sourceUrl: "https://www.amazon.co.uk/dp/B0DXQB6VPW",
      asin: "B0DXQB6VPW",
    });
    assert.equal(parsed.detailsFetched, true);
    assert.equal(parsed.price, null);
    assert.equal(fetchLib.extractTwisterOfferPrice(html, "B0DXQB6VPW"), null);
    assert.equal(fetchLib.extractTwisterOfferPrice(html, "B0OTHERASIN"), null);
  });

  it("prefers the featured buybox price over a twister from-price", () => {
    const html = `
      <span id="productTitle">Harbour Housewares Glass Containers</span>
      <input type="hidden" name="items[0.base][customerVisiblePrice][displayString]" value="£16.99" />
      <script type="a-state">{"defaultAsin":"B0DXQB6VPW","dimensionValueState":"SELECTED","slots":[{"displayData":{"olpMessage":"2 options from £11.89","priceWithoutCurrencySymbol":"11.893"}}]}</script>
    `;
    const parsed = fetchLib.parseAmazonProductHtml(html, {
      sourceUrl: "https://www.amazon.co.uk/dp/B0DXQB6VPW",
      asin: "B0DXQB6VPW",
    });
    assert.equal(parsed.price, 16.99);
    assert.equal(parsed.currency, "GBP");
  });

  it("reads a selected ASIN current twister offer that is not a from-price", () => {
    const html = `
      <span id="productTitle">Harbour Housewares Glass Containers</span>
      <div id="corePrice_desktop"><div class="a-section a-spacing-small"></div></div>
      <script type="a-state">{"defaultAsin":"B0DXQB6VPW","dimensionValueState":"SELECTED","slots":[{"displayData":{"olpMessage":"£16.99","priceWithoutCurrencySymbol":"16.99"}}]}</script>
    `;
    assert.equal(fetchLib.extractTwisterOfferPrice(html, "B0DXQB6VPW")?.price, 16.99);
  });

  it("accepts a selected ASIN single-option from-price as the current offer", () => {
    const html = `
      <span id="productTitle">Bambaw Reusable Bamboo Straws</span>
      <div id="corePrice_desktop"><div class="a-section a-spacing-small"></div></div>
      <script type="a-state">{"defaultAsin":"B0DDLFNSS3","dimensionValueState":"SELECTED","slots":[{"displayData":{"olpMessage":"1 option from £6.15","priceWithoutCurrencySymbol":"6.15"}}]}</script>
    `;
    assert.equal(fetchLib.extractTwisterOfferPrice(html, "B0DDLFNSS3")?.price, 6.15);
    const parsed = fetchLib.parseAmazonProductHtml(html, {
      sourceUrl: "https://www.amazon.co.uk/dp/B0DDLFNSS3",
      asin: "B0DDLFNSS3",
    });
    assert.equal(parsed.price, 6.15);
    assert.equal(parsed.currency, "GBP");
  });

  it("detects a non-UK delivery location that hides the featured offer", () => {
    assert.equal(
      fetchLib.amazonHtmlNeedsUkDelivery(
        `<span id="glow-ingress-line2">United States</span>
         <script>{"countryCode":"US","zipCode":"20149"}</script>
         This item cannot be dispatched to your selected delivery location.`
      ),
      true
    );
    assert.equal(
      fetchLib.amazonHtmlNeedsUkDelivery(
        `<span id="glow-ingress-line2">London SW1A 1</span>
         <script>{"countryCode":"GB","zipCode":"SW1A 1"}</script>
         <input name="items[0.base][customerVisiblePrice][displayString]" value="£16.99" />`
      ),
      false
    );
  });

  it("rejects markdown.new interstitial titles and 404 pages", () => {
    const interstitial = fetchLib.parseAmazonReaderText(
      "Title: Converted Content\n\nMarkdown Content:\n\n#### Click the button below to continue shopping\n\nContinue shopping\n\nConditions of Use & Sale Privacy Notice",
      { sourceUrl: "https://www.amazon.co.uk/dp/B08N5WRWNW", asin: "B08N5WRWNW" }
    );
    assert.equal(interstitial.detailsFetched, false);
    assert.equal(interstitial.title, null);

    const missing = fetchLib.parseAmazonProductHtml(
      `<html><head><title>Page Not Found</title></head><body>
        <!-- To discuss automated access to Amazon data please contact api-services-support@amazon.com. -->
        Looking for something?
      </body></html>`,
      { sourceUrl: "https://www.amazon.co.uk/dp/B08N5WRWNW", asin: "B08N5WRWNW" }
    );
    assert.equal(missing.detailsFetched, false);
    assert.equal(missing.title, null);
    assert.equal(missing.imageUrl, null);
  });

  it("prefers the one-time buybox over Subscribe and Save or another seller", () => {
    const html = `
      <span id="productTitle">EcoGlow makeup gift set</span>
      <span class="apex-pricetopay-accessibility-label"> £8.49 with 15 percent savings </span>
      <span class="a-price apex-pricetopay-value"><span class="a-offscreen">£8.99</span></span>
      <span class="apex-basisprice-offscreen-label">One-Time Price: £9.99</span>
      <input type="hidden" name="items[0.base][customerVisiblePrice][amount]" value="9.99" />
      <input type="hidden" name="items[0.base][customerVisiblePrice][currencyCode]" value="GBP" />
      <input type="hidden" name="items[0.base][customerVisiblePrice][displayString]" value="£9.99" />
      <input type="hidden" name="items[0.base][asin]" value="B094WWSFXG">
    `;
    const parsed = fetchLib.parseAmazonProductHtml(html, {
      sourceUrl: "https://www.amazon.co.uk/dp/B094WWSFXG",
      asin: "B094WWSFXG",
    });
    assert.equal(parsed.price, 9.99);
    assert.equal(parsed.currency, "GBP");
  });

  it("reads a GBP offer from JSON-LD when the buybox widgets are empty", () => {
    const html = `
      <span id="productTitle">Humble toothbrush</span>
      <script type="application/ld+json">{"@type":"Product","name":"Humble","offers":{"@type":"Offer","price":"1.89","priceCurrency":"GBP","availability":"https://schema.org/InStock"}}</script>
    `;
    const parsed = fetchLib.extractPrice(html, "B08GMBM71Q");
    assert.equal(parsed.price, 1.89);
    assert.equal(parsed.currency, "GBP");
  });

  it("reads the matching ASIN card from a UK search page", () => {
    const html = `
      <div data-asin="B0OTHERASIN"><h2><span>Other product</span></h2><span class="a-offscreen">£4.00</span></div>
      <div data-asin="B094WWSFXG">
        <h2><a><span>EcoGlow makeup gift set</span></a></h2>
        <img src="https://m.media-amazon.com/images/I/61Z7qqayfTL._AC_UL320_.jpg" />
        <span class="a-offscreen">£9.99</span>
      </div>
    `;
    const parsed = fetchLib.parseAmazonSearchHtml(html, {
      sourceUrl: "https://www.amazon.co.uk/s?k=B094WWSFXG",
      asin: "B094WWSFXG",
    });
    assert.equal(parsed.detailsFetched, true);
    assert.match(parsed.title, /EcoGlow/i);
    assert.equal(parsed.price, 9.99);
    assert.match(parsed.imageUrl, /61Z7qqayfTL/);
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

  it("reads extra buybox selectors and ignores a currently unavailable related price", () => {
    const priced = fetchLib.extractPrice(`
      <span id="productTitle">Harbour containers</span>
      <span id="price_inside_buybox">£16.99</span>
    `);
    assert.equal(priced.price, 16.99);
    assert.equal(priced.currency, "GBP");

    const unavailable = fetchLib.parseAmazonProductHtml(
      `
        <span id="productTitle">EcoGlow makeup gift set</span>
        Currently unavailable. We don't know when or if this item will be back in stock.
        <span class="a-offscreen">£10.83</span>
      `,
      {
        sourceUrl: "https://www.amazon.co.uk/dp/B094WWSFXG",
        asin: "B094WWSFXG",
      }
    );
    assert.equal(unavailable.detailsFetched, true);
    assert.equal(unavailable.price, null);
    assert.equal(unavailable.available, false);
    assert.match(unavailable.title, /makeup gift set/i);
  });

  it("checks availability before extracting a price", () => {
    const outOfStock = fetchLib.parseAmazonProductHtml(
      `
        <span id="productTitle">QiEco reusable metal drinking straw set</span>
        <div id="availability">Out of stock</div>
        <div id="corePrice_feature_div"><span class="a-offscreen">£12.49</span></div>
      `,
      {
        sourceUrl: "https://www.amazon.co.uk/dp/B08VGN9TQL",
        asin: "B08VGN9TQL",
      }
    );
    assert.equal(outOfStock.available, false);
    assert.equal(outOfStock.price, null);
    assert.match(outOfStock.title, /QiEco/i);

    const missingBuyBox = fetchLib.detectAmazonProductAvailability(`
      <span id="productTitle">Bamboogaloo bamboo toothbrushes</span>
      <div id="availability">Currently unavailable.</div>
      <div id="desktop_buybox"></div>
    `);
    assert.equal(missingBuyBox.available, false);

    const inStock = fetchLib.parseAmazonProductHtml(
      `
        <span id="productTitle">Harbour Housewares Glass Containers</span>
        <input type="hidden" name="items[0.base][customerVisiblePrice][displayString]" value="£16.99" />
        <input id="add-to-cart-button" />
      `,
      {
        sourceUrl: "https://www.amazon.co.uk/dp/B0DXQB6VPW",
        asin: "B0DXQB6VPW",
      }
    );
    assert.equal(inStock.available, true);
    assert.equal(inStock.price, 16.99);
  });

  it("detects Kitchen and Stationery from Amazon department titles", () => {
    const kitchen = fetchLib.parseAmazonProductHtml(
      `
        <title>Harbour Housewares Glass Containers : Amazon.co.uk: Home &amp; Kitchen</title>
        <span id="productTitle">Harbour Housewares Glass Containers</span>
        <input type="hidden" name="items[0.base][customerVisiblePrice][displayString]" value="£16.99" />
      `,
      {
        sourceUrl: "https://www.amazon.co.uk/dp/B0DXQB6VPW",
        asin: "B0DXQB6VPW",
      }
    );
    assert.equal(kitchen.category, "Kitchen");
    assert.equal(kitchen.categoryDetected, true);

    const notebook = fetchLib.parseAmazonProductHtml(
      `
        <title>Notes London A5 Eco Notebook : Amazon.co.uk: Stationery &amp; Office Supplies</title>
        <span id="productTitle">Notes London A5 Eco Notebook</span>
      `,
      {
        sourceUrl: "https://www.amazon.co.uk/dp/B09YS6227X",
        asin: "B09YS6227X",
      }
    );
    assert.equal(notebook.category, "Stationery");
    assert.equal(notebook.categoryDetected, true);

    const makeup = fetchLib.parseAmazonProductHtml(
      `
        <title>EcoGlow makeup gift set : Amazon.co.uk: Beauty</title>
        <span id="productTitle">Eco-Friendly Reusable Bamboo Make Up Remover and Care Gift Set</span>
      `,
      {
        sourceUrl: "https://www.amazon.co.uk/dp/B094WWSFXG",
        asin: "B094WWSFXG",
      }
    );
    assert.equal(makeup.category, "Personal care / Bathroom");
    assert.equal(makeup.categoryDetected, true);
  });
});
