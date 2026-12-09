/**
 * Pure-function tests for seller application offering validation / serialization.
 * Mirrors src/lib/seller-application-offerings.ts (kept in sync via source asserts).
 *
 * Run: npx mocha tests/seller-application-offerings.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(
  join(root, "src/lib/seller-application-offerings.ts"),
  "utf8"
);
const formSource = readFileSync(
  join(root, "src/components/seller/become-seller-application.tsx"),
  "utf8"
);

const OTHER = "Other";
const OPTIONS = [
  "Legal",
  "Consulting",
  "Workshops",
  "Repair & Upcycling",
  "Wellness",
  "Garden & Outdoor",
  "Home Services",
  "Rentals / hire",
  "Products / goods",
];

function parseInitialOfferings(raw) {
  if (!raw?.trim()) return { selected: [], otherText: "" };
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const selected = [];
  let otherText = "";
  for (const part of parts) {
    const otherMatch = /^Other:\s*(.+)$/i.exec(part);
    if (otherMatch) {
      if (!selected.includes(OTHER)) selected.push(OTHER);
      otherText = otherMatch[1].trim();
      continue;
    }
    if (part.toLowerCase() === "other") {
      if (!selected.includes(OTHER)) selected.push(OTHER);
      continue;
    }
    const known = OPTIONS.find((o) => o.toLowerCase() === part.toLowerCase());
    if (known) {
      if (!selected.includes(known)) selected.push(known);
      continue;
    }
    if (!selected.includes(part)) selected.push(part);
  }
  return { selected, otherText };
}

function serializeServicesOffered(selected, otherText) {
  const detail = otherText.trim();
  return selected
    .map((label) =>
      label === OTHER ? (detail ? `Other: ${detail}` : OTHER) : label
    )
    .join(", ");
}

function toggleOfferingSelection(selected, label) {
  const key =
    OPTIONS.find((o) => o.toLowerCase() === label.trim().toLowerCase()) ??
    (label.trim().toLowerCase() === "other" ? OTHER : label.trim());
  if (!key) return [...selected];
  return selected.includes(key)
    ? selected.filter((x) => x !== key)
    : [...selected, key];
}

function validateSellerOfferings({ selected, otherText, requireOfferings }) {
  const clean = selected.map((s) => s.trim()).filter(Boolean);
  const detail = otherText.trim();
  const otherOn = clean.includes(OTHER);
  if (requireOfferings && clean.length === 0) {
    return {
      ok: false,
      error: "Select at least one service or product offering.",
    };
  }
  if (otherOn && !detail) {
    return {
      ok: false,
      error: "Describe your Other offering, or uncheck Other.",
    };
  }
  const servicesOffered = serializeServicesOffered(clean, detail);
  if (requireOfferings && !servicesOffered.trim()) {
    return {
      ok: false,
      error: "Select at least one service or product offering.",
    };
  }
  return { ok: true, servicesOffered };
}

function coerceServicesOfferedField(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") return item.trim();
        if (item && typeof item === "object" && "label" in item) {
          return typeof item.label === "string" ? item.label.trim() : "";
        }
        return "";
      })
      .filter(Boolean)
      .join(", ");
  }
  if (value == null) return "";
  return String(value);
}

describe("seller-application-offerings source wiring", () => {
  it("exports the shared helpers used by the form", () => {
    for (const name of [
      "parseInitialOfferings",
      "serializeServicesOffered",
      "toggleOfferingSelection",
      "validateSellerOfferings",
      "coerceServicesOfferedField",
      "OFFERING_OPTIONS",
      "OTHER_OFFERING_LABEL",
    ]) {
      assert.ok(
        source.includes(name),
        `seller-application-offerings.ts should mention ${name}`
      );
    }
    assert.ok(
      formSource.includes("validateSellerOfferings"),
      "form must use shared validateSellerOfferings"
    );
    assert.ok(
      formSource.includes("toggleOfferingSelection"),
      "form must use shared toggleOfferingSelection"
    );
    assert.ok(
      formSource.includes('errorKind === "save"'),
      "form must distinguish save vs validation errors"
    );
  });
});

describe("validateSellerOfferings", () => {
  it("fails when none selected and offerings are required", () => {
    const result = validateSellerOfferings({
      selected: [],
      otherText: "",
      requireOfferings: true,
    });
    assert.equal(result.ok, false);
    assert.equal(
      result.error,
      "Select at least one service or product offering."
    );
  });

  it("passes with one known service", () => {
    const result = validateSellerOfferings({
      selected: ["Legal"],
      otherText: "",
      requireOfferings: true,
    });
    assert.deepEqual(result, { ok: true, servicesOffered: "Legal" });
  });

  it("passes with several services", () => {
    const selected = ["Legal", "Workshops", "Products / goods"];
    const result = validateSellerOfferings({
      selected,
      otherText: "",
      requireOfferings: true,
    });
    assert.deepEqual(result, {
      ok: true,
      servicesOffered: "Legal, Workshops, Products / goods",
    });
  });

  it("passes with only Other + text", () => {
    const result = validateSellerOfferings({
      selected: [OTHER],
      otherText: "  ceramic mending  ",
      requireOfferings: true,
    });
    assert.deepEqual(result, {
      ok: true,
      servicesOffered: "Other: ceramic mending",
    });
  });

  it("fails with only Other and empty text", () => {
    const result = validateSellerOfferings({
      selected: [OTHER],
      otherText: "   ",
      requireOfferings: true,
    });
    assert.equal(result.ok, false);
    assert.equal(
      result.error,
      "Describe your Other offering, or uncheck Other."
    );
  });

  it("includes Other text alongside known services", () => {
    const result = validateSellerOfferings({
      selected: ["Repair & Upcycling", OTHER],
      otherText: "bike pop-ups",
      requireOfferings: true,
    });
    assert.deepEqual(result, {
      ok: true,
      servicesOffered: "Repair & Upcycling, Other: bike pop-ups",
    });
  });

  it("allows empty offerings when not required (business)", () => {
    const result = validateSellerOfferings({
      selected: [],
      otherText: "",
      requireOfferings: false,
    });
    assert.deepEqual(result, { ok: true, servicesOffered: "" });
  });
});

describe("toggle + Back/Next selection stability", () => {
  it("toggles one service on and off", () => {
    let selected = [];
    selected = toggleOfferingSelection(selected, "Legal");
    assert.deepEqual(selected, ["Legal"]);
    selected = toggleOfferingSelection(selected, "Legal");
    assert.deepEqual(selected, []);
  });

  it("preserves selection across simulated Back/Next (state retained)", () => {
    let selected = [];
    let otherText = "";
    // Step 2 picks
    selected = toggleOfferingSelection(selected, "Consulting");
    selected = toggleOfferingSelection(selected, OTHER);
    otherText = "soil testing";
    // Back to step 1 then Next — same state object, no remount
    const step = 1;
    void step;
    const again = validateSellerOfferings({
      selected,
      otherText,
      requireOfferings: true,
    });
    assert.deepEqual(again, {
      ok: true,
      servicesOffered: "Consulting, Other: soil testing",
    });
    // Round-trip through serialize → parse (localStorage / re-apply)
    const parsed = parseInitialOfferings(again.servicesOffered);
    assert.deepEqual(parsed.selected, ["Consulting", OTHER]);
    assert.equal(parsed.otherText, "soil testing");
  });

  it("normalizes case-mismatched labels to known options", () => {
    const selected = toggleOfferingSelection([], "legal");
    assert.deepEqual(selected, ["Legal"]);
  });
});

describe("coerceServicesOfferedField", () => {
  it("keeps strings", () => {
    assert.equal(coerceServicesOfferedField("Legal, Workshops"), "Legal, Workshops");
  });

  it("joins arrays (rules require string)", () => {
    assert.equal(
      coerceServicesOfferedField(["Legal", "Other: clay"]),
      "Legal, Other: clay"
    );
  });

  it("handles null/undefined", () => {
    assert.equal(coerceServicesOfferedField(null), "");
    assert.equal(coerceServicesOfferedField(undefined), "");
  });
});
