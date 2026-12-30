/**
 * Amazon category detection onto existing catalog labels.
 * Run: npx mocha tests/amazon-category.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { register } from "node:module";

describe("Amazon catalog category detection", () => {
  let detect;

  before(async () => {
    register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));
    detect = await import("../src/lib/amazon-category.ts");
  });

  it("maps Home & Kitchen breadcrumbs to Kitchen", () => {
    const html = `
      <title>Bambaw Reusable Bamboo Straws : Amazon.co.uk: Home &amp; Kitchen</title>
      <div id="wayfinding-breadcrumbs_feature_div">
        <a>Home &amp; Kitchen</a>
        <a>Kitchen Storage &amp; Organisation</a>
      </div>
    `;
    const result = detect.detectAmazonCatalogCategory({
      html,
      title: "Bambaw Reusable Bamboo Straws",
    });
    assert.equal(result.category, "Kitchen");
    assert.equal(result.detected, true);
  });

  it("maps toothbrushes to Personal care / Bathroom", () => {
    const result = detect.detectAmazonCatalogCategory({
      html: `<title>Humble toothbrush : Amazon.co.uk: Health &amp; Personal Care</title>`,
      title: "THE HUMBLE CO. Adult Black Toothbrush",
    });
    assert.equal(result.category, "Personal care / Bathroom");
    assert.equal(result.detected, true);
  });

  it("maps fashion jackets to Apparel and notebooks to Stationery", () => {
    assert.equal(
      detect.detectAmazonCatalogCategory({
        html: `<title>Rab Downpour Eco Jacket : Amazon.co.uk: Fashion</title>`,
        title: "Rab Men's Downpour Eco Jacket",
      }).category,
      "Apparel"
    );
    assert.equal(
      detect.detectAmazonCatalogCategory({
        html: `<title>Notes London notebook : Amazon.co.uk: Stationery &amp; Office Supplies</title>`,
        title: "Notes London A5 Eco Notebook",
      }).category,
      "Stationery"
    );
  });

  it("keeps kitchen tools and straws in Kitchen, not DIY", () => {
    const straws = detect.detectAmazonCatalogCategory({
      html: `
        <title>QiEco metal straws : Amazon.co.uk: Home &amp; Kitchen</title>
        <div id="wayfinding-breadcrumbs_feature_div">
          <a>Home &amp; Kitchen</a>
          <a>Kitchen Tools &amp; Gadgets</a>
          <a>Straws</a>
        </div>
      `,
      title: "QiEco reusable metal drinking straw set",
    });
    assert.equal(straws.category, "Kitchen");
    assert.equal(straws.detected, true);
  });

  it("falls back to Home when detection fails", () => {
    const result = detect.detectAmazonCatalogCategory({
      title: "Unknown widget 3000",
    });
    assert.equal(result.category, "Home");
    assert.equal(result.detected, false);
    assert.equal(detect.AMAZON_CATEGORY_FALLBACK, "Home");
  });
});
