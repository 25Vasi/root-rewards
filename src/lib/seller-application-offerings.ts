/**
 * Pure helpers for Become-a-Seller offering selection + validation.
 * Kept framework-free so mocha/node can exercise the same rules the form uses.
 */

import { SERVICE_CATEGORIES } from "@/lib/listing-categories";

export const OFFERING_OPTIONS = [
  ...SERVICE_CATEGORIES,
  "Rentals / hire",
  "Products / goods",
] as const;

export type OfferingOption = (typeof OFFERING_OPTIONS)[number];

export const OTHER_OFFERING_LABEL = "Other" as const;

const OFFERING_OPTION_SET = new Set<string>(OFFERING_OPTIONS);

export type ParsedOfferings = {
  selected: string[];
  otherText: string;
};

export type OfferingsValidationInput = {
  selected: readonly string[];
  otherText: string;
  /** When true (individuals), at least one offering is required. */
  requireOfferings: boolean;
};

export type OfferingsValidationResult =
  | { ok: true; servicesOffered: string }
  | { ok: false; error: string };

/** Normalize a free-text / stored servicesOffered string into picker state. */
export function parseInitialOfferings(raw?: string | null): ParsedOfferings {
  if (!raw?.trim()) return { selected: [], otherText: "" };
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const selected: string[] = [];
  let otherText = "";
  for (const part of parts) {
    const otherMatch = /^Other:\s*(.+)$/i.exec(part);
    if (otherMatch) {
      if (!selected.includes(OTHER_OFFERING_LABEL)) {
        selected.push(OTHER_OFFERING_LABEL);
      }
      otherText = otherMatch[1].trim();
      continue;
    }
    if (part.toLowerCase() === "other") {
      if (!selected.includes(OTHER_OFFERING_LABEL)) {
        selected.push(OTHER_OFFERING_LABEL);
      }
      continue;
    }
    const known = matchKnownOffering(part);
    if (known) {
      if (!selected.includes(known)) selected.push(known);
      continue;
    }
    // Unknown legacy / free-text token — keep so re-apply does not drop it.
    if (!selected.includes(part)) selected.push(part);
  }
  return { selected, otherText };
}

/** Case-insensitive match against the known option list (label keys). */
export function matchKnownOffering(label: string): string | null {
  const trimmed = label.trim();
  if (!trimmed) return null;
  if (OFFERING_OPTION_SET.has(trimmed)) return trimmed;
  const lower = trimmed.toLowerCase();
  for (const opt of OFFERING_OPTIONS) {
    if (opt.toLowerCase() === lower) return opt;
  }
  if (lower === OTHER_OFFERING_LABEL.toLowerCase()) {
    return OTHER_OFFERING_LABEL;
  }
  return null;
}

export function toggleOfferingSelection(
  selected: readonly string[],
  label: string
): string[] {
  const key = matchKnownOffering(label) ?? label.trim();
  if (!key) return [...selected];
  return selected.includes(key)
    ? selected.filter((x) => x !== key)
    : [...selected, key];
}

/** Serialize picker state to the string Firestore / Admin / email expect. */
export function serializeServicesOffered(
  selected: readonly string[],
  otherText: string
): string {
  const detail = otherText.trim();
  const labels = selected.map((label) => {
    if (label === OTHER_OFFERING_LABEL) {
      return detail ? `Other: ${detail}` : OTHER_OFFERING_LABEL;
    }
    return label;
  });
  return labels.join(", ");
}

/**
 * Step-2 offerings validation. Single source of truth for the form + tests.
 * - None selected (when required) → fail
 * - Other checked with empty text → fail
 * - One / several known options → pass
 * - Only Other with text → pass
 */
export function validateSellerOfferings(
  input: OfferingsValidationInput
): OfferingsValidationResult {
  const selected = input.selected
    .map((s) => s.trim())
    .filter(Boolean);
  const otherText = input.otherText.trim();
  const otherOn = selected.includes(OTHER_OFFERING_LABEL);

  if (input.requireOfferings && selected.length === 0) {
    return {
      ok: false,
      error: "Select at least one service or product offering.",
    };
  }

  if (otherOn && !otherText) {
    return {
      ok: false,
      error: "Describe your Other offering, or uncheck Other.",
    };
  }

  // Other-only with text, or any mix of known options — serialize for submit.
  const servicesOffered = serializeServicesOffered(selected, otherText);
  if (input.requireOfferings && !servicesOffered.trim()) {
    return {
      ok: false,
      error: "Select at least one service or product offering.",
    };
  }

  return { ok: true, servicesOffered };
}

/**
 * Coerce Firestore Admin/REST values to the string field rules allow
 * (`optionalNullableString('servicesOffered', 2000)`). Arrays from older
 * experiments become a comma-separated list so Admin still displays them.
 */
export function coerceServicesOfferedField(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") return item.trim();
        if (item && typeof item === "object" && "label" in item) {
          const label = (item as { label?: unknown }).label;
          return typeof label === "string" ? label.trim() : "";
        }
        return "";
      })
      .filter(Boolean)
      .join(", ");
  }
  if (value == null) return "";
  return String(value);
}
