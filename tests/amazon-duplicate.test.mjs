/**
 * Amazon ASIN duplicate matching, merge, and marketplace collapse.
 * Run: npx mocha tests/amazon-duplicate.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { register } from "node:module";

describe("Amazon duplicate checking", () => {
  let affiliate;
  let duplicate;

  before(async () => {
    register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));
    affiliate = await import("../src/lib/amazon-affiliate.ts");
    duplicate = await import("../src/lib/amazon-duplicate.ts");
  });

  it("extracts ASINs from marketplace URLs, query params, and bare ASINs", () => {
    assert.equal(
      affiliate.extractAsinFromAmazonUrl(
        "https://www.amazon.co.uk/dp/B08GMBM71Q?tag=forestbuddies-21"
      ),
      "B08GMBM71Q"
    );
    assert.equal(
      affiliate.extractAsinFromAmazonUrl(
        "https://www.amazon.co.uk/gp/product/B0DXQB6VPW"
      ),
      "B0DXQB6VPW"
    );
    assert.equal(
      affiliate.extractAsinFromAmazonUrl(
        "https://www.amazon.co.uk/gp/aw/d/B07BVC7CHP"
      ),
      "B07BVC7CHP"
    );
    assert.equal(
      affiliate.extractAsinFromAmazonUrl(
        "https://www.amazon.co.uk/exec/obidos/ASIN/B08VGN9TQL"
      ),
      "B08VGN9TQL"
    );
    assert.equal(
      affiliate.extractAsinFromAmazonUrl(
        "https://www.amazon.co.uk/s?k=toothbrush&asin=B094WWSFXG"
      ),
      "B094WWSFXG"
    );
    assert.equal(affiliate.extractAsinFromAmazonUrl("B08GMBM71Q"), "B08GMBM71Q");
    assert.equal(
      affiliate.extractAsinFromAmazonUrl("https://amzn.to/3short"),
      null
    );
    assert.equal(
      affiliate.extractAsinFromAmazonHtml(
        '<link rel="canonical" href="https://www.amazon.co.uk/dp/B08GMBM71Q" />'
      ),
      "B08GMBM71Q"
    );
  });

  it("matches catalog rows by stored ASIN or marketplace URL", () => {
    const catalog = [
      {
        id: "sponge",
        name: "Compostable Sponge Pack",
        listingType: "product",
        commerceType: "first_party",
      },
      {
        id: "amz-1",
        name: "Amazon UK listing",
        listingType: "product",
        commerceType: "affiliate",
        amazonAffiliateUrl:
          "https://www.amazon.co.uk/Humble-Brush/dp/B08GMBM71Q?tag=forestbuddies-21",
      },
    ];
    const hit = duplicate.findCatalogProductByAsin(catalog, "B08GMBM71Q");
    assert.equal(hit?.id, "amz-1");
    assert.equal(
      duplicate.findCatalogProductByAsin(catalog, "B0DXQB6VPW"),
      undefined
    );
  });

  it("updates an existing listing with a better title, image, price, and category", () => {
    const merged = duplicate.mergeAmazonDuplicateFields(
      {
        id: "amz-1",
        name: "Amazon UK listing",
        price: 0,
        imageUrl: "/product-placeholder.svg",
        category: "Home",
        description: "",
        commerceType: "affiliate",
        amazonAffiliateUrl: "https://www.amazon.co.uk/dp/B08GMBM71Q",
      },
      {
        name: "Humble Bamboo Toothbrush",
        price: 1.89,
        imageUrl:
          "https://m.media-amazon.com/images/I/71iH2iNxTZL._AC_SL1500_.jpg",
        category: "Personal care / Bathroom",
        description: "Plant-based bristles.",
        amazonAsin: "B08GMBM71Q",
        amazonAvailable: true,
        amazonAffiliateUrl:
          "https://www.amazon.co.uk/dp/B08GMBM71Q?tag=forestbuddies-21",
      }
    );
    assert.equal(merged.action, "updated");
    assert.equal(merged.product.id, "amz-1");
    assert.equal(merged.product.name, "Humble Bamboo Toothbrush");
    assert.equal(merged.product.price, 1.89);
    assert.equal(merged.product.category, "Personal care / Bathroom");
    assert.match(merged.product.amazonAffiliateUrl, /forestbuddies-21/);
  });

  it("skips when the existing listing is already as complete", () => {
    const existing = {
      id: "amz-1",
      name: "Humble Bamboo Toothbrush",
      price: 1.89,
      imageUrl:
        "https://m.media-amazon.com/images/I/71iH2iNxTZL._AC_SL1500_.jpg",
      category: "Personal care / Bathroom",
      description: "Plant-based bristles.",
      commerceType: "affiliate",
      amazonAsin: "B08GMBM71Q",
      amazonAvailable: true,
      amazonAffiliateUrl:
        "https://www.amazon.co.uk/dp/B08GMBM71Q?tag=forestbuddies-21",
    };
    const merged = duplicate.mergeAmazonDuplicateFields(existing, {
      ...existing,
      name: "Amazon UK listing",
      price: 0,
      imageUrl: "/product-placeholder.svg",
      category: "Home",
    });
    assert.equal(merged.action, "skipped");
    assert.equal(merged.product.name, "Humble Bamboo Toothbrush");
    assert.equal(merged.product.price, 1.89);
  });

  it("does not invent a price when the incoming listing is unavailable", () => {
    const merged = duplicate.mergeAmazonDuplicateFields(
      {
        id: "amz-1",
        name: "QiEco straws",
        price: 9.99,
        imageUrl:
          "https://m.media-amazon.com/images/I/71iH2iNxTZL._AC_SL1500_.jpg",
        category: "Kitchen",
        commerceType: "affiliate",
        amazonAsin: "B08VGN9TQL",
        amazonAvailable: true,
        amazonAffiliateUrl:
          "https://www.amazon.co.uk/dp/B08VGN9TQL?tag=forestbuddies-21",
      },
      {
        name: "QiEco straws",
        price: 0,
        amazonAvailable: false,
        amazonAsin: "B08VGN9TQL",
      }
    );
    assert.equal(merged.action, "updated");
    assert.equal(merged.product.price, 0);
    assert.equal(merged.product.amazonAvailable, false);
  });

  it("shows one marketplace card per Amazon ASIN and leaves other listings alone", () => {
    const deduped = duplicate.dedupeAmazonMarketplaceProducts([
      {
        id: "sponge",
        name: "Compostable Sponge Pack",
        listingType: "product",
        commerceType: "first_party",
        price: 12,
      },
      {
        id: "amz-weak",
        name: "Amazon UK listing",
        listingType: "product",
        commerceType: "affiliate",
        amazonAsin: "B08GMBM71Q",
        amazonAffiliateUrl: "https://www.amazon.co.uk/dp/B08GMBM71Q",
        price: 0,
        imageUrl: "/product-placeholder.svg",
      },
      {
        id: "amz-strong",
        name: "Humble Bamboo Toothbrush",
        listingType: "product",
        commerceType: "affiliate",
        amazonAffiliateUrl:
          "https://www.amazon.co.uk/dp/B08GMBM71Q?tag=forestbuddies-21",
        price: 1.89,
        imageUrl:
          "https://m.media-amazon.com/images/I/71iH2iNxTZL._AC_SL1500_.jpg",
        amazonAvailable: true,
      },
      {
        id: "svc",
        name: "Gear Mend Hour",
        listingType: "service",
        commerceType: "first_party",
      },
      {
        id: "rent",
        name: "Visible Mending Kit Hire",
        listingType: "rental",
        commerceType: "first_party",
      },
    ]);
    assert.deepEqual(
      deduped.map((row) => row.id),
      ["sponge", "amz-strong", "svc", "rent"]
    );
  });

  it("reports updated or skipped existing products in save copy", () => {
    assert.match(
      duplicate.formatAmazonDuplicateSaveMessage({
        action: "updated",
        name: "Humble Bamboo Toothbrush",
      }),
      /Updated existing product/
    );
    assert.match(
      duplicate.formatAmazonDuplicateSaveMessage({
        action: "skipped",
        name: "Humble Bamboo Toothbrush",
      }),
      /Skipped – already exists/
    );
  });
});
