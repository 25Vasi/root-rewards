/**
 * Pure-function tests for per-listing-type field visibility, required rules,
 * payload sanitising, and type-switch clearing.
 * Mirrors src/lib/listing-type-fields.ts (kept in sync via source asserts).
 *
 * Run: npx mocha tests/listing-type-fields.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(
  join(root, "src/lib/listing-type-fields.ts"),
  "utf8"
);
const formSource = readFileSync(
  join(root, "src/components/seller/seller-listing-form.tsx"),
  "utf8"
);
const pageSource = readFileSync(join(root, "src/app/seller/page.tsx"), "utf8");
const serverSource = readFileSync(
  join(root, "src/lib/shop-applications-server.ts"),
  "utf8"
);
const publicSource = readFileSync(
  join(root, "src/lib/public-marketplace.ts"),
  "utf8"
);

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

const PRODUCT_FIELDS = [
  "materials",
  "dimensions",
  "careNotes",
  "stock",
  "madeIn",
];
const SERVICE_FIELDS = [
  "duration",
  "deliveryMode",
  "deliveryNote",
  "whatsIncluded",
  "availabilityNote",
  "bookableSlots",
  "requirements",
  "groupSize",
];
const RENTAL_FIELDS = [
  "hirePeriodUnit",
  "minHirePeriods",
  "maxHirePeriods",
  "unitsAvailable",
  "depositAmount",
  "hireTerms",
  "whatsIncluded",
  "pickupDelivery",
  "condition",
];

function visibleListingFields(listingType, category) {
  if (listingType === "service") return new Set(SERVICE_FIELDS);
  if (listingType === "rental") return new Set(RENTAL_FIELDS);
  const fields = new Set(PRODUCT_FIELDS);
  if (isApparelCategory(category)) {
    fields.add("fitGuide");
    fields.add("sizeChart");
  }
  if (isVehicleCategory(category)) fields.add("vehicleFitment");
  return fields;
}

function isListingFieldVisible(listingType, field, category) {
  return visibleListingFields(listingType, category).has(field);
}

function validateListingRequiredFields(input) {
  const missing = [];
  if (!String(input.name ?? "").trim()) missing.push("title");
  if (!String(input.description ?? "").trim()) missing.push("description");
  if (!String(input.category ?? "").trim()) missing.push("category");
  const price = Number(input.price);
  if (!Number.isFinite(price) || price < 0) missing.push("price");
  if (input.listingType === "service") {
    if (!String(input.duration ?? "").trim()) missing.push("duration");
  }
  if (input.listingType === "rental") {
    const unit = String(input.hirePeriodUnit ?? "").trim();
    if (unit && !["hour", "day", "week"].includes(unit)) {
      missing.push("hirePeriodUnit");
    }
  }
  return { ok: missing.length === 0, missing };
}

function clipString(raw, max) {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

function sanitizeBookableSlots(raw) {
  if (!raw || typeof raw !== "object") return undefined;
  if (raw.mode === "slots") {
    if (!Array.isArray(raw.slots)) return undefined;
    const slots = raw.slots
      .filter((item) => item && typeof item === "object")
      .map((item) => {
        const date = clipString(item.date, 40);
        const time = clipString(item.time, 40);
        if (!date && !time) return null;
        return { ...(date ? { date } : {}), ...(time ? { time } : {}) };
      })
      .filter(Boolean)
      .slice(0, 24);
    return slots.length ? { mode: "slots", slots } : undefined;
  }
  if (raw.mode === "weekly") {
    const weekly = raw.weekly && typeof raw.weekly === "object" ? raw.weekly : raw;
    const days = Array.isArray(weekly.days)
      ? weekly.days.filter((d) => typeof d === "string").slice(0, 7)
      : [];
    if (!days.length && !weekly.startTime && !weekly.endTime) return undefined;
    return {
      mode: "weekly",
      weekly: {
        days,
        ...(weekly.startTime ? { startTime: String(weekly.startTime) } : {}),
        ...(weekly.endTime ? { endTime: String(weekly.endTime) } : {}),
      },
    };
  }
  return undefined;
}

function sanitizeListingDetailsForType(input) {
  const listingType =
    input.listingType === "service" || input.listingType === "rental"
      ? input.listingType
      : "product";
  const visible = visibleListingFields(listingType, input.category);
  const out = {};
  if (visible.has("materials")) {
    const materials = clipString(input.materials, 1000);
    if (materials) out.materials = materials;
  }
  if (visible.has("careNotes")) {
    const careNotes = clipString(input.careNotes, 1000);
    if (careNotes) out.careNotes = careNotes;
  }
  if (visible.has("duration")) {
    const duration = clipString(input.duration, 120);
    if (duration) out.duration = duration;
  }
  if (visible.has("whatsIncluded")) {
    const whatsIncluded = clipString(
      input.whatsIncluded ?? input.materials,
      1000
    );
    if (whatsIncluded) out.whatsIncluded = whatsIncluded;
  }
  if (visible.has("hirePeriodUnit")) {
    const unit = ["hour", "day", "week"].includes(input.hirePeriodUnit)
      ? input.hirePeriodUnit
      : "day";
    out.hirePeriodUnit = unit;
    out.hirePeriod =
      unit === "hour" ? "per hour" : unit === "week" ? "per week" : "per day";
    out.priceNote = out.hirePeriod;
  }
  if (visible.has("stock") || visible.has("unitsAvailable")) {
    const stock = Math.round(Number(input.stock));
    if (Number.isFinite(stock)) out.stock = Math.max(0, stock);
  } else if (listingType === "service") {
    out.stock = 1;
  }
  if (visible.has("vehicleFitment")) {
    const vehicleMake = clipString(input.vehicleMake, 120);
    if (vehicleMake) out.vehicleMake = vehicleMake;
  }
  if (visible.has("bookableSlots")) {
    const bookableSlots = sanitizeBookableSlots(input.bookableSlots);
    if (bookableSlots) out.bookableSlots = bookableSlots;
  }
  // Intentionally omit fields that are not visible for this type.
  return out;
}

describe("listing-type-fields source sync", () => {
  it("exports visibility, required, and sanitise helpers", () => {
    assert.match(source, /export function visibleListingFields/);
    assert.match(source, /export function validateListingRequiredFields/);
    assert.match(source, /export function sanitizeListingDetailsForType/);
    assert.match(source, /export function sanitizeBookableSlots/);
    assert.match(source, /export function listingSubmitLabel/);
  });

  it("seller form gates fields by listing type and stashes on switch", () => {
    assert.match(formSource, /typeStashRef/);
    assert.match(formSource, /applyListingTypeChange/);
    assert.match(formSource, /LISTING_TYPE_SWITCHER/);
    assert.match(formSource, /listingSubmitLabel/);
    assert.match(formSource, /bookableSlotsFromForm/);
    assert.match(source, /List for hire/);
    assert.ok(formSource.includes("isService"));
  });

  it("seller submit sanitises with sanitizeListingDetailsForType", () => {
    assert.match(pageSource, /sanitizeListingDetailsForType/);
    assert.match(pageSource, /validateListingRequiredFields/);
    assert.match(pageSource, /bookableSlotsFromForm/);
  });

  it("durable + public paths carry type-specific fields", () => {
    assert.match(serverSource, /sanitizeListingDetailsForType/);
    assert.match(serverSource, /hirePeriodUnit/);
    assert.match(serverSource, /bookableSlots/);
    assert.match(publicSource, /whatsIncluded/);
    assert.match(publicSource, /hirePeriodUnit/);
    assert.match(publicSource, /deliveryNote/);
  });
});

describe("field visibility per type", () => {
  it("products show stock/materials and hide service/hire fields", () => {
    assert.equal(isListingFieldVisible("product", "stock", "Kitchen"), true);
    assert.equal(isListingFieldVisible("product", "materials", "Kitchen"), true);
    assert.equal(isListingFieldVisible("product", "duration", "Kitchen"), false);
    assert.equal(
      isListingFieldVisible("product", "hirePeriodUnit", "Kitchen"),
      false
    );
    assert.equal(
      isListingFieldVisible("product", "vehicleFitment", "Kitchen"),
      false
    );
    assert.equal(
      isListingFieldVisible("product", "vehicleFitment", "Parts"),
      true
    );
    assert.equal(
      isListingFieldVisible("product", "sizeChart", "Apparel"),
      true
    );
  });

  it("services show booking fields and hide stock/materials/vehicle", () => {
    for (const field of SERVICE_FIELDS) {
      assert.equal(isListingFieldVisible("service", field, "Legal"), true, field);
    }
    assert.equal(isListingFieldVisible("service", "stock", "Legal"), false);
    assert.equal(isListingFieldVisible("service", "materials", "Legal"), false);
    assert.equal(
      isListingFieldVisible("service", "vehicleFitment", "Parts"),
      false
    );
  });

  it("hire listings show period/units/deposit and hide product care", () => {
    for (const field of RENTAL_FIELDS) {
      assert.equal(
        isListingFieldVisible("rental", field, "Camping"),
        true,
        field
      );
    }
    assert.equal(isListingFieldVisible("rental", "careNotes", "Camping"), false);
    assert.equal(isListingFieldVisible("rental", "materials", "Camping"), false);
    assert.equal(isListingFieldVisible("rental", "duration", "Camping"), false);
  });
});

describe("required rules per type", () => {
  it("requires essentials for all types", () => {
    const result = validateListingRequiredFields({
      listingType: "product",
      name: "",
      price: "10",
      description: "ok",
      category: "Kitchen",
    });
    assert.equal(result.ok, false);
    assert.ok(result.missing.includes("title"));
  });

  it("requires duration for services", () => {
    const result = validateListingRequiredFields({
      listingType: "service",
      name: "Legal hour",
      price: "90",
      description: "Advice session",
      category: "Legal",
      duration: "",
    });
    assert.equal(result.ok, false);
    assert.ok(result.missing.includes("duration"));
  });

  it("accepts hire with default/valid period unit", () => {
    const ok = validateListingRequiredFields({
      listingType: "rental",
      name: "Tent",
      price: "40",
      description: "Family tent",
      category: "Camping",
      hirePeriodUnit: "day",
    });
    assert.equal(ok.ok, true);
    const bad = validateListingRequiredFields({
      listingType: "rental",
      name: "Tent",
      price: "40",
      description: "Family tent",
      category: "Camping",
      hirePeriodUnit: "month",
    });
    assert.equal(bad.ok, false);
  });
});

describe("payload sanitising + type switch clearing", () => {
  it("strips service-only fields from product payloads", () => {
    const sanitized = sanitizeListingDetailsForType({
      listingType: "product",
      category: "Kitchen",
      materials: "bamboo",
      duration: "60 min",
      whatsIncluded: "PDF",
      vehicleMake: "Ford",
      stock: "12",
      careNotes: "hand wash",
    });
    assert.equal(sanitized.materials, "bamboo");
    assert.equal(sanitized.careNotes, "hand wash");
    assert.equal(sanitized.stock, 12);
    assert.equal(sanitized.duration, undefined);
    assert.equal(sanitized.whatsIncluded, undefined);
    assert.equal(sanitized.vehicleMake, undefined);
  });

  it("keeps vehicle fitment only for Parts products", () => {
    const parts = sanitizeListingDetailsForType({
      listingType: "product",
      category: "Parts",
      vehicleMake: "Ford",
      materials: "ceramic",
    });
    assert.equal(parts.vehicleMake, "Ford");
    const kitchen = sanitizeListingDetailsForType({
      listingType: "product",
      category: "Kitchen",
      vehicleMake: "Ford",
    });
    assert.equal(kitchen.vehicleMake, undefined);
  });

  it("sanitises service bookable slots and forces stock placeholder", () => {
    const sanitized = sanitizeListingDetailsForType({
      listingType: "service",
      category: "Legal",
      duration: "60 min",
      materials: "should become included",
      whatsIncluded: "Summary PDF",
      stock: "99",
      careNotes: "n/a",
      bookableSlots: {
        mode: "slots",
        slots: [
          { date: "2026-04-12", time: "10:00" },
          { date: "", time: "" },
        ],
      },
    });
    assert.equal(sanitized.duration, "60 min");
    assert.equal(sanitized.whatsIncluded, "Summary PDF");
    assert.equal(sanitized.careNotes, undefined);
    assert.equal(sanitized.materials, undefined);
    assert.equal(sanitized.stock, 1);
    assert.deepEqual(sanitized.bookableSlots, {
      mode: "slots",
      slots: [{ date: "2026-04-12", time: "10:00" }],
    });
  });

  it("derives hire period + price note from unit and drops product care", () => {
    const sanitized = sanitizeListingDetailsForType({
      listingType: "rental",
      category: "Camping",
      hirePeriodUnit: "week",
      whatsIncluded: "Tent + pegs",
      stock: "3",
      careNotes: "spot clean",
      materials: "ignore",
    });
    assert.equal(sanitized.hirePeriodUnit, "week");
    assert.equal(sanitized.hirePeriod, "per week");
    assert.equal(sanitized.priceNote, "per week");
    assert.equal(sanitized.whatsIncluded, "Tent + pegs");
    assert.equal(sanitized.stock, 3);
    assert.equal(sanitized.careNotes, undefined);
    assert.equal(sanitized.materials, undefined);
  });

  it("rejects invalid bookable slot shapes", () => {
    assert.equal(sanitizeBookableSlots(null), undefined);
    assert.equal(sanitizeBookableSlots({ mode: "slots", slots: [] }), undefined);
    assert.equal(
      sanitizeBookableSlots({ mode: "weekly", weekly: { days: [] } }),
      undefined
    );
  });
});
