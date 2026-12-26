/**
 * Pure-function tests for listing category helpers.
 * Mirrors src/lib/listing-categories.ts (kept in sync via source asserts).
 *
 * Run: npx mocha tests/listing-categories.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(
  join(root, "src/lib/listing-categories.ts"),
  "utf8"
);
const formSource = readFileSync(
  join(root, "src/components/seller/seller-listing-form.tsx"),
  "utf8"
);
const pageSource = readFileSync(join(root, "src/app/seller/page.tsx"), "utf8");

const PRODUCT_CATEGORIES = [
  "Accessories",
  "Kitchen",
  "Home",
  "Apparel",
  "Beauty",
  "Stationery",
  "Camping",
  "Parts",
  "Personal care / Bathroom",
  "Kitchen & Dining",
  "Home & living",
  "Clothing & accessories",
  "Baby & kids",
  "Outdoor & garden",
  "Office & stationery",
  "Health & wellness",
  "Zero-waste essentials",
  "Eco essentials",
];

const VEHICLE_PRODUCT_CATEGORIES = ["Parts"];

function isVehicleCategory(category) {
  const trimmed = String(category ?? "").trim();
  if (!trimmed) return false;
  return VEHICLE_PRODUCT_CATEGORIES.some(
    (c) => c.toLowerCase() === trimmed.toLowerCase()
  );
}

function isApparelCategory(category) {
  if (!category) return false;
  return /apparel|clothing|wear|fashion/i.test(String(category).trim());
}

describe("listing-categories source sync", () => {
  it("exports isVehicleCategory and VEHICLE_PRODUCT_CATEGORIES", () => {
    assert.match(source, /export const VEHICLE_PRODUCT_CATEGORIES/);
    assert.match(source, /export function isVehicleCategory/);
    assert.match(source, /export function isApparelCategory/);
    assert.ok(source.includes('"Parts"'));
  });

  it("keeps PRODUCT_CATEGORIES including Parts", () => {
    for (const cat of PRODUCT_CATEGORIES) {
      assert.ok(source.includes(`"${cat}"`), `missing category ${cat}`);
    }
  });

  it("seller form gates vehicle fields with isVehicleCategory", () => {
    assert.match(formSource, /isVehicleCategory/);
    assert.match(formSource, /vehicleStash/);
  });

  it("seller submit omits vehicle fields for non-vehicle categories", () => {
    assert.match(pageSource, /isVehicleCategory/);
    assert.match(pageSource, /vehicleMake/);
  });
});

describe("isVehicleCategory", () => {
  it("is true only for Parts (case-insensitive)", () => {
    assert.equal(isVehicleCategory("Parts"), true);
    assert.equal(isVehicleCategory("parts"), true);
    assert.equal(isVehicleCategory(" PARTS "), true);
  });

  it("is false for normal product categories and empty values", () => {
    for (const cat of PRODUCT_CATEGORIES.filter((c) => c !== "Parts")) {
      assert.equal(isVehicleCategory(cat), false, cat);
    }
    assert.equal(isVehicleCategory(""), false);
    assert.equal(isVehicleCategory("   "), false);
    assert.equal(isVehicleCategory(null), false);
    assert.equal(isVehicleCategory(undefined), false);
    assert.equal(isVehicleCategory("Accessories"), false);
    assert.equal(isVehicleCategory("Mobility"), false);
  });
});

describe("isApparelCategory", () => {
  it("matches Apparel and related soft-goods labels", () => {
    assert.equal(isApparelCategory("Apparel"), true);
    assert.equal(isApparelCategory("clothing"), true);
    assert.equal(isApparelCategory("Clothing & accessories"), true);
  });

  it("does not match Parts or Kitchen", () => {
    assert.equal(isApparelCategory("Parts"), false);
    assert.equal(isApparelCategory("Kitchen"), false);
    assert.equal(isApparelCategory("Kitchen & Dining"), false);
    assert.equal(isApparelCategory("Baby & kids"), false);
  });
});

describe("seller product categories", () => {
  it("exposes one shared product list, including the added categories", async () => {
    const mod = await import("@/lib/listing-categories");
    assert.deepEqual([...mod.PRODUCT_CATEGORIES], PRODUCT_CATEGORIES);
    assert.deepEqual(
      [...mod.categoriesForListingType("product")],
      PRODUCT_CATEGORIES
    );
    assert.match(
      formSource,
      /categoriesForListingType\(form\.listingType\)\.map\(\(c\)/
    );
    for (const cat of PRODUCT_CATEGORIES) {
      if (cat === "Parts") continue;
      assert.equal(mod.isVehicleCategory(cat), false, cat);
    }
    assert.equal(mod.isVehicleCategory("Parts"), true);
    assert.equal(mod.isApparelCategory("Clothing & accessories"), true);
    assert.ok(mod.AMAZON_IMPORT_CATEGORIES.includes("Kitchen"));
    assert.ok(mod.AMAZON_IMPORT_CATEGORIES.includes("Kitchen & Dining"));
    assert.ok(mod.AMAZON_IMPORT_CATEGORIES.includes("Personal care / Bathroom"));
    assert.ok(mod.AMAZON_IMPORT_CATEGORIES.includes("Home"));
    assert.ok(mod.AMAZON_IMPORT_CATEGORIES.includes("Accessories"));
    assert.ok(mod.AMAZON_IMPORT_CATEGORIES.includes("Eco essentials"));
    assert.ok(mod.AMAZON_IMPORT_CATEGORIES.includes("Apparel"));
    assert.ok(mod.AMAZON_IMPORT_CATEGORIES.includes("Candles"));
  });
});
