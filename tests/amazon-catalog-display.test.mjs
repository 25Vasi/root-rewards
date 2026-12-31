/**
 * Display-time polish for Amazon marketplace cards.
 * Run: npx mocha tests/amazon-catalog-display.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { register } from "node:module";

describe("Amazon catalog display polish", () => {
  let display;

  before(async () => {
    register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));
    display = await import("../src/lib/amazon-catalog-display.ts");
  });

  it("hides ASIN placeholder titles without requiring a re-import", () => {
    assert.equal(
      display.amazonDisplayTitle({
        name: "Amazon product B08GMBM71Q",
        asin: "B08GMBM71Q",
        amazonAffiliateUrl:
          "https://www.amazon.co.uk/dp/B08GMBM71Q?tag=forestbuddies-21",
      }),
      "Amazon UK listing"
    );
  });

  it("keeps a real Amazon title and strips leftover ASINs", () => {
    const title = display.amazonDisplayTitle({
      name: "Colgate Bamboo Charcoal Manual Toothbrush, Soft B07Y32TDQJ",
      asin: "B07Y32TDQJ",
    });
    assert.match(title, /Colgate Bamboo/i);
    assert.doesNotMatch(title, /B07Y32TDQJ/);
  });

  it("uses a URL slug when the saved name is only an ASIN placeholder", () => {
    assert.match(
      display.amazonDisplayTitle({
        name: "Amazon product B0EXAMPLE01",
        asin: "B0EXAMPLE01",
        amazonAffiliateUrl:
          "https://www.amazon.co.uk/Bamboo-Toothbrush-Set/dp/B0EXAMPLE01?tag=forestbuddies-21",
      }),
      /Bamboo Toothbrush Set/i
    );
  });

  it("shows See price on Amazon instead of £0", () => {
    assert.equal(
      display.formatCatalogPrice({
        price: 0,
        commerceType: "affiliate",
        amazonAffiliateUrl: "https://www.amazon.co.uk/dp/B08GMBM71Q",
      }),
      "See price on Amazon"
    );
    assert.equal(
      display.formatCatalogPrice({
        price: 1.57,
        commerceType: "affiliate",
        amazonAffiliateUrl: "https://www.amazon.co.uk/dp/B08GMBM71Q",
      }),
      "£1.57"
    );
    assert.equal(
      display.formatCatalogPrice({
        price: 9.99,
        commerceType: "affiliate",
        amazonAffiliateUrl: "https://www.amazon.co.uk/dp/B094WWSFXG",
        amazonAvailable: false,
      }),
      "See price on Amazon"
    );
    assert.equal(
      display.amazonAdminAvailabilityStatus({
        commerceType: "affiliate",
        amazonAffiliateUrl: "https://www.amazon.co.uk/dp/B08GMBM71Q",
        amazonAvailable: true,
        price: 1.89,
      }),
      "Available"
    );
    assert.equal(
      display.amazonAdminAvailabilityStatus({
        commerceType: "affiliate",
        amazonAffiliateUrl: "https://www.amazon.co.uk/dp/B094WWSFXG",
        amazonAvailable: false,
        price: 0,
      }),
      "Unavailable"
    );
    assert.equal(
      display.amazonAdminAvailabilityStatus({
        commerceType: "first_party",
        price: 12,
      }),
      null
    );
    assert.equal(
      display.formatCatalogPrice({
        price: "2.7",
        commerceType: "affiliate",
        amazonAffiliateUrl: "https://www.amazon.co.uk/dp/B08GMBM71Q",
      }),
      "£2.70"
    );
  });

  it("counts listed Amazon rows by full, partial, and fallback quality", () => {
    const counts = display.countAmazonImportQuality([
      {
        name: "THE HUMBLE CO. Adult Black Toothbrush",
        imageUrl:
          "https://m.media-amazon.com/images/I/61NQ7xLfPeL._AC_SL1500_.jpg",
        price: 1.57,
        commerceType: "affiliate",
      },
      {
        name: "Harbour Housewares Glass Containers",
        imageUrl:
          "https://m.media-amazon.com/images/I/81mK-4MZ-XL._AC_SL1500_.jpg",
        price: 0,
        commerceType: "affiliate",
      },
      {
        name: "Amazon UK listing",
        imageUrl: "/eco-cards.svg",
        price: 0,
        commerceType: "affiliate",
      },
      {
        name: "Organic Cotton Tote Bag",
        imageUrl: "/eco-tote.svg",
        price: 12,
        commerceType: "first_party",
      },
    ]);
    assert.deepEqual(counts, { listed: 3, full: 1, partial: 1, fallback: 1 });
  });

  it("counts full details only when title, image, and price are present", () => {
    assert.equal(
      display.amazonImportQuality({
        title: "THE HUMBLE CO. Adult Black Toothbrush",
        imageUrl:
          "https://m.media-amazon.com/images/I/61NQ7xLfPeL._AC_SL1500_.jpg",
        price: 1.57,
      }),
      "full"
    );
    assert.equal(
      display.amazonImportQuality({
        title: "THE HUMBLE CO. Adult Black Toothbrush",
        imageUrl:
          "https://m.media-amazon.com/images/P/B08GMBM71Q.01._SCLZZZZZZZ_SX500_.jpg",
        price: 0,
      }),
      "partial"
    );
    assert.equal(
      display.amazonImportQuality({
        title: "Amazon UK listing",
        imageUrl: "/eco-cards.svg",
        price: 0,
      }),
      "fallback"
    );
    assert.match(
      display.formatAmazonBulkSuccessMessage({
        added: 3,
        created: 3,
        skipped: 0,
        full: 2,
        partial: 1,
        fallback: 0,
      }),
      /Added 3 new products\. Failed: 0\. Unavailable: 1\. 2 available\. 2 with full details \(title, image, and price\); 1 partial; 0 fallback\. 2 with a real GBP price; 1 fell back to See price on Amazon\. 0 with a detected category; 3 fell back to Home/
    );
    assert.equal(
      display.formatAmazonBulkSuccessMessage({
        added: 3,
        created: 2,
        updated: 1,
        skipped: 1,
        updatedProducts: ["Harbour Housewares Glass Containers"],
        skippedProducts: ["Humble Bamboo Toothbrush"],
        full: 2,
        partial: 1,
        fallback: 0,
        failed: 0,
        available: 2,
        unavailable: 1,
        priced: 2,
        priceFallback: 1,
        categoryDetected: 0,
        categoryFallback: 3,
        totalProducts: 50,
      }),
      "Added 2 new products. 1 already existed and was updated: Harbour Housewares Glass Containers. 1 already existed and was skipped: Humble Bamboo Toothbrush. Failed: 0. Unavailable: 1. 2 available. 2 with full details (title, image, and price); 1 partial; 0 fallback. 2 with a real GBP price; 1 fell back to See price on Amazon. 0 with a detected category; 3 fell back to Home. Catalog now has 50 products."
    );
    assert.equal(
      display.formatAmazonBulkSuccessMessage({
        added: 0,
        created: 0,
        skipped: 3,
        skippedProducts: [
          "Humble Bamboo Toothbrush",
          "Harbour Housewares Glass Containers",
          "B08N5WRWNW",
        ],
        full: 0,
        partial: 0,
        fallback: 0,
        totalProducts: 50,
      }),
      "Added 0 new products. 3 already existed and were skipped: Humble Bamboo Toothbrush, Harbour Housewares Glass Containers, B08N5WRWNW. Catalog now has 50 products."
    );
    assert.equal(
      display.catalogProductCount([
        { listingType: "product" },
        { listingType: "service" },
        { listingType: "rental" },
        {},
      ]),
      2
    );
    assert.equal(
      display.amazonBulkExistingListingChanged(
        {
          name: "Amazon UK listing",
          imageUrl: "/product-placeholder.svg",
          price: 0,
          category: "Home",
        },
        {
          name: "Humble Bamboo Toothbrush",
          imageUrl: "https://m.media-amazon.com/images/I/616S6AKDcbL.jpg",
          price: 1.89,
          category: "Personal care / Bathroom",
        }
      ),
      true
    );
    assert.equal(
      display.amazonBulkExistingListingChanged(
        {
          name: "Humble Bamboo Toothbrush",
          imageUrl: "https://m.media-amazon.com/images/I/616S6AKDcbL.jpg",
          price: 1.89,
          category: "Personal care / Bathroom",
          amazonAvailable: true,
        },
        {
          name: "Humble Bamboo Toothbrush",
          imageUrl: "https://m.media-amazon.com/images/I/616S6AKDcbL.jpg",
          price: 1.89,
          category: "Personal care / Bathroom",
          amazonAvailable: true,
        }
      ),
      false
    );
    assert.equal(
      display.amazonExistingListingLabel({
        name: "Amazon product B08GMBM71Q",
        asin: "B08GMBM71Q",
      }),
      "B08GMBM71Q"
    );
    assert.equal(
      display.amazonExistingListingLabel({
        name: "Humble Bamboo Toothbrush",
        asin: "B08GMBM71Q",
      }),
      "Humble Bamboo Toothbrush"
    );
    assert.match(
      display.formatAmazonRefreshSuccessMessage({
        refreshed: 2,
        full: 1,
        partial: 1,
        fallback: 0,
        priced: 1,
        priceFallback: 1,
      }),
      /Refreshed 2 Amazon listings\. 1 available; 1 unavailable\. 1 with full details \(title, image, and price\); 1 partial; 0 fallback/
    );
  });

  it("fills empty Amazon descriptions and upgrades placeholder images", () => {
    const polished = display.polishAmazonCatalogProduct({
      name: "Amazon product B08GMBM71Q",
      description: "",
      price: 0,
      imageUrl: "/eco-cards.svg",
      commerceType: "affiliate",
      amazonAffiliateUrl:
        "https://www.amazon.co.uk/dp/B08GMBM71Q?tag=forestbuddies-21",
      amazonAsin: "B08GMBM71Q",
    });
    assert.equal(polished.name, "Amazon UK listing");
    assert.match(polished.description, /Sold on Amazon UK/);
    assert.equal(polished.imageUrl, "/product-placeholder.svg");
    assert.doesNotMatch(polished.name, /B08GMBM71Q/);
  });

  it("uses a URL slug instead of a generic Amazon title", () => {
    assert.match(
      display.amazonDisplayTitle({
        name: "Amazon UK product",
        asin: "B07XPF4Q2Q",
        amazonAffiliateUrl:
          "https://www.amazon.co.uk/Bamboo-Cutlery-Reusable-Cleaner-Product/dp/B07XPF4Q2Q?tag=forestbuddies-21",
      }),
      /Bamboo Cutlery Reusable Cleaner Product/i
    );
  });

  it("strips Amazon delivery boilerplate from scraped descriptions", () => {
    const cleaned = display.amazonDisplayDescription(
      "Free delivery and returns on eligible orders of £20 or more. Buy The Clean Toothbrush | Bamboo Manual Toothbrush | Pack of 2 | Made from 100% Moso Bamboo at Amazon UK."
    );
    assert.equal(
      cleaned,
      "Sold on Amazon UK. Open the listing for the current price and delivery options."
    );
    assert.match(
      display.amazonDisplayDescription(
        "Expertly designed plant-based toothbrush with BPA-free nylon bristles."
      ),
      /plant-based toothbrush/i
    );
    assert.equal(
      display.amazonDisplayDescription(
        "QiEco Eco-Friendly Reusable Travel Metal Stainless Steel Drinking Straw Set: Sustainable Set Includes 2 Straws : Amazon.co.uk: Home & Kitchen",
        "Eco-Friendly Reusable Travel Metal Stainless Steel Drinking Straw Set: Sustainable Set Includes 2 Straws + Cleaning Brush + Bamboo Travel Case/UK Company/Trees Planted"
      ),
      "Sold on Amazon UK. Open the listing for the current price and delivery options."
    );
  });

  it("treats Amazon ad strips as missing photos and hides SEO descriptions", () => {
    assert.equal(
      display.isWeakAmazonProductImage(
        "https://m.media-amazon.com/images/I/11I3kw9F0KL.jpg"
      ),
      true
    );
    assert.equal(
      display.isRealAmazonProductImage(
        "https://m.media-amazon.com/images/I/71iH2iNxTZL._AC_SL1500_.jpg"
      ),
      true
    );
    const polished = display.polishAmazonCatalogProduct({
      name: "Lodge Pre-Seasoned Cast Iron Skillet",
      description: "Shop at Amazon.co.uk for Lodge cast iron.",
      price: 34.86,
      imageUrl: "https://m.media-amazon.com/images/I/11I3kw9F0KL.jpg",
      commerceType: "affiliate",
      amazonAffiliateUrl:
        "https://www.amazon.co.uk/dp/B00006JSUA?tag=forestbuddies-21",
      amazonAsin: "B00006JSUA",
    });
    assert.equal(polished.imageUrl, "/product-placeholder.svg");
    assert.equal(display.isRealAmazonProductImage(polished.imageUrl), false);
    assert.equal(
      display.amazonListingNeedsHydration({
        name: polished.name,
        price: polished.price,
        imageUrl: polished.imageUrl,
        commerceType: "affiliate",
        amazonAsin: "B00006JSUA",
      }),
      true
    );
    assert.equal(
      display.amazonListingNeedsHydration({
        name: "Harbour Housewares Glass Containers",
        price: 16.99,
        imageUrl:
          "https://m.media-amazon.com/images/I/81mK-4MZ-XL._AC_SL1500_.jpg",
        commerceType: "affiliate",
        amazonAsin: "B0DXQB6VPW",
        amazonAvailable: true,
      }),
      false
    );
    assert.equal(
      display.amazonListingNeedsHydration({
        name: "Eco-Friendly Reusable Bamboo Make Up Remover and Care Gift Set",
        price: 9.99,
        imageUrl:
          "https://m.media-amazon.com/images/I/71iH2iNxTZL._AC_SL1500_.jpg",
        commerceType: "affiliate",
        amazonAsin: "B094WWSFXG",
      }),
      true
    );
    const hydrated = display.mergeHydratedAmazonDetails(polished, {
      title: "Lodge Pre-Seasoned Cast Iron Skillet",
      imageUrl:
        "https://m.media-amazon.com/images/I/71iH2iNxTZL._AC_SL1500_.jpg",
      price: 34.86,
    });
    assert.match(hydrated.imageUrl, /71iH2iNxTZL/);
    assert.equal(hydrated.price, 34.86);
    const unavailableHydrated = display.mergeHydratedAmazonDetails(
      {
        ...polished,
        price: 9.99,
        name: "Eco-Friendly Reusable Bamboo Make Up Remover and Care Gift Set",
      },
      {
        title: "Eco-Friendly Reusable Bamboo Make Up Remover and Care Gift Set",
        imageUrl:
          "https://m.media-amazon.com/images/I/71iH2iNxTZL._AC_SL1500_.jpg",
        price: null,
        available: false,
      }
    );
    assert.equal(unavailableHydrated.price, 0);
    assert.equal(unavailableHydrated.amazonAvailable, false);
    assert.equal(
      display.formatCatalogPrice(unavailableHydrated),
      "See price on Amazon"
    );
    assert.match(polished.description, /Sold on Amazon UK/);
    assert.equal(
      display.amazonImportQuality({
        title: "Lodge Pre-Seasoned Cast Iron Skillet",
        imageUrl: "https://m.media-amazon.com/images/I/11I3kw9F0KL.jpg",
        price: 34.86,
      }),
      "partial"
    );
  });
});
