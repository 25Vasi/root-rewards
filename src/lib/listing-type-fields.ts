/**
 * Per-listing-type field visibility, required rules, and payload sanitising.
 * Used by Seller Hub form, submit mapping, durable upsert, and public display.
 */

import { isApparelCategory, isVehicleCategory } from "@/lib/listing-categories";
import type {
  BookableSlots,
  HirePeriodUnit,
  ListingType,
  PickupDeliveryOption,
  ServiceDeliveryMode,
} from "@/types";

export const HIRE_PERIOD_UNITS = ["hour", "day", "week"] as const;

export const HIRE_PERIOD_UNIT_LABELS: Record<HirePeriodUnit, string> = {
  hour: "Per hour",
  day: "Per day",
  week: "Per week",
};

export const PICKUP_DELIVERY_OPTIONS = [
  "pickup",
  "delivery",
  "both",
] as const;

export const PICKUP_DELIVERY_LABELS: Record<PickupDeliveryOption, string> = {
  pickup: "Pickup only",
  delivery: "Delivery / drop-off",
  both: "Pickup or delivery",
};

export const WEEKDAY_OPTIONS = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
] as const;

/** Caps keep durable shopApplications docs under Firestore 1 MiB. */
export const LISTING_FIELD_CAPS = {
  short: 120,
  medium: 240,
  long: 1000,
  note: 500,
  terms: 4000,
  groupSize: 80,
  priceNote: 80,
  slots: 24,
  slotText: 40,
} as const;

export type ListingFieldKey =
  | "materials"
  | "dimensions"
  | "careNotes"
  | "stock"
  | "madeIn"
  | "fitGuide"
  | "sizeChart"
  | "vehicleFitment"
  | "duration"
  | "deliveryMode"
  | "deliveryNote"
  | "whatsIncluded"
  | "availabilityNote"
  | "bookableSlots"
  | "requirements"
  | "groupSize"
  | "hirePeriodUnit"
  | "minHirePeriods"
  | "maxHirePeriods"
  | "depositAmount"
  | "hireTerms"
  | "pickupDelivery"
  | "condition"
  | "unitsAvailable";

const PRODUCT_FIELDS: ListingFieldKey[] = [
  "materials",
  "dimensions",
  "careNotes",
  "stock",
  "madeIn",
];

const SERVICE_FIELDS: ListingFieldKey[] = [
  "duration",
  "deliveryMode",
  "deliveryNote",
  "whatsIncluded",
  "availabilityNote",
  "bookableSlots",
  "requirements",
  "groupSize",
];

const RENTAL_FIELDS: ListingFieldKey[] = [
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

/** Which optional/detail fields belong on the form for this listing type + category. */
export function visibleListingFields(
  listingType: ListingType,
  category?: string | null
): Set<ListingFieldKey> {
  if (listingType === "service") return new Set(SERVICE_FIELDS);
  if (listingType === "rental") return new Set(RENTAL_FIELDS);
  const fields = new Set(PRODUCT_FIELDS);
  if (isApparelCategory(category)) {
    fields.add("fitGuide");
    fields.add("sizeChart");
  }
  if (isVehicleCategory(category)) {
    fields.add("vehicleFitment");
  }
  return fields;
}

export function isListingFieldVisible(
  listingType: ListingType,
  field: ListingFieldKey,
  category?: string | null
): boolean {
  return visibleListingFields(listingType, category).has(field);
}

export type ListingRequiredCheck = {
  ok: boolean;
  missing: string[];
};

/**
 * Required rules beyond HTML essentials (title / price / description / category).
 * New type-specific fields stay optional for backward compatibility of existing
 * listings, except hire period unit (defaults to day when omitted).
 */
export function validateListingRequiredFields(input: {
  listingType: ListingType;
  name?: string;
  price?: number | string;
  description?: string;
  category?: string;
  duration?: string;
  hirePeriodUnit?: string | null;
}): ListingRequiredCheck {
  const missing: string[] = [];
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
    if (unit && !isHirePeriodUnit(unit)) missing.push("hirePeriodUnit");
  }
  return { ok: missing.length === 0, missing };
}

export function isHirePeriodUnit(value: unknown): value is HirePeriodUnit {
  return (
    value === "hour" || value === "day" || value === "week"
  );
}

export function isPickupDeliveryOption(
  value: unknown
): value is PickupDeliveryOption {
  return value === "pickup" || value === "delivery" || value === "both";
}

export function isServiceDeliveryMode(
  value: unknown
): value is ServiceDeliveryMode {
  return value === "in_person" || value === "remote" || value === "hybrid";
}

export function hirePeriodLabel(unit: HirePeriodUnit | null | undefined): string {
  if (unit === "hour") return "per hour";
  if (unit === "week") return "per week";
  return "per day";
}

export function priceNoteForHireUnit(
  unit: HirePeriodUnit | null | undefined
): string {
  return hirePeriodLabel(unit);
}

function clipString(
  raw: unknown,
  max: number
): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

function clipInt(
  raw: unknown,
  opts?: { min?: number; max?: number }
): number | undefined {
  if (raw == null || raw === "") return undefined;
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return undefined;
  const min = opts?.min ?? 0;
  const max = opts?.max ?? 1_000_000;
  return Math.min(max, Math.max(min, n));
}

function clipMoney(raw: unknown): number | undefined {
  if (raw == null || raw === "") return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.round(n * 100) / 100;
}

/** Validate + size-cap bookable slots. Invalid shapes become undefined. */
export function sanitizeBookableSlots(raw: unknown): BookableSlots | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const row = raw as Record<string, unknown>;
  const mode = row.mode;
  if (mode === "slots") {
    if (!Array.isArray(row.slots)) return undefined;
    const slots = row.slots
      .filter((item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === "object"
      )
      .map((item) => {
        const date = clipString(item.date, LISTING_FIELD_CAPS.slotText);
        const time = clipString(item.time, LISTING_FIELD_CAPS.slotText);
        if (!date && !time) return null;
        const capacity = clipInt(item.capacity, { min: 1, max: 500 });
        return {
          ...(date ? { date } : {}),
          ...(time ? { time } : {}),
          ...(capacity != null ? { capacity } : {}),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item != null)
      .slice(0, LISTING_FIELD_CAPS.slots);
    if (slots.length === 0) return undefined;
    return { mode: "slots", slots };
  }
  if (mode === "weekly") {
    const weeklyRaw =
      row.weekly && typeof row.weekly === "object"
        ? (row.weekly as Record<string, unknown>)
        : row;
    const daysRaw = Array.isArray(weeklyRaw.days) ? weeklyRaw.days : [];
    const days = daysRaw
      .filter((d): d is string => typeof d === "string")
      .map((d) => d.trim())
      .filter((d) =>
        (WEEKDAY_OPTIONS as readonly string[]).includes(d)
      )
      .slice(0, 7);
    const startTime = clipString(weeklyRaw.startTime, LISTING_FIELD_CAPS.slotText);
    const endTime = clipString(weeklyRaw.endTime, LISTING_FIELD_CAPS.slotText);
    const capacity = clipInt(weeklyRaw.capacity, { min: 1, max: 500 });
    if (days.length === 0 && !startTime && !endTime) return undefined;
    return {
      mode: "weekly",
      weekly: {
        days,
        ...(startTime ? { startTime } : {}),
        ...(endTime ? { endTime } : {}),
        ...(capacity != null ? { capacity } : {}),
      },
    };
  }
  return undefined;
}

export type ListingTypeDetailsInput = {
  listingType?: ListingType | string | null;
  category?: string | null;
  materials?: unknown;
  madeIn?: unknown;
  careNotes?: unknown;
  dimensions?: unknown;
  fitGuide?: unknown;
  duration?: unknown;
  hirePeriod?: unknown;
  hireTerms?: unknown;
  priceNote?: unknown;
  deliveryMode?: unknown;
  availabilityNote?: unknown;
  deliveryNote?: unknown;
  whatsIncluded?: unknown;
  requirements?: unknown;
  groupSize?: unknown;
  bookableSlots?: unknown;
  hirePeriodUnit?: unknown;
  minHirePeriods?: unknown;
  maxHirePeriods?: unknown;
  depositAmount?: unknown;
  pickupDelivery?: unknown;
  condition?: unknown;
  stock?: unknown;
  vehicleMake?: unknown;
  vehicleModel?: unknown;
  vehicleYear?: unknown;
  oemNote?: unknown;
};

export type SanitizedListingTypeDetails = {
  materials?: string;
  madeIn?: string;
  careNotes?: string;
  dimensions?: string;
  fitGuide?: string;
  duration?: string;
  hirePeriod?: string;
  hireTerms?: string;
  priceNote?: string;
  deliveryMode?: ServiceDeliveryMode;
  availabilityNote?: string;
  deliveryNote?: string;
  whatsIncluded?: string;
  requirements?: string;
  groupSize?: string;
  bookableSlots?: BookableSlots;
  hirePeriodUnit?: HirePeriodUnit;
  minHirePeriods?: number;
  maxHirePeriods?: number;
  depositAmount?: number;
  pickupDelivery?: PickupDeliveryOption;
  condition?: string;
  stock?: number;
  vehicleMake?: string;
  vehicleModel?: string;
  vehicleYear?: string;
  oemNote?: string;
};

/**
 * Sanitize + keep only fields that belong to the listing type (and category).
 * Hidden fields are omitted so type switches do not leak stale values.
 */
export function sanitizeListingDetailsForType(
  input: ListingTypeDetailsInput
): SanitizedListingTypeDetails {
  const listingType: ListingType =
    input.listingType === "service" || input.listingType === "rental"
      ? input.listingType
      : "product";
  const visible = visibleListingFields(listingType, input.category);
  const out: SanitizedListingTypeDetails = {};

  if (visible.has("materials")) {
    const materials = clipString(input.materials, LISTING_FIELD_CAPS.long);
    if (materials) out.materials = materials;
  }
  if (visible.has("madeIn")) {
    const madeIn = clipString(input.madeIn, LISTING_FIELD_CAPS.short);
    if (madeIn) out.madeIn = madeIn;
  }
  if (visible.has("careNotes")) {
    const careNotes = clipString(input.careNotes, LISTING_FIELD_CAPS.long);
    if (careNotes) out.careNotes = careNotes;
  }
  if (visible.has("dimensions")) {
    const dimensions = clipString(input.dimensions, LISTING_FIELD_CAPS.medium);
    if (dimensions) out.dimensions = dimensions;
  }
  if (visible.has("fitGuide")) {
    const fitGuide = clipString(input.fitGuide, LISTING_FIELD_CAPS.long);
    if (fitGuide) out.fitGuide = fitGuide;
  }
  if (visible.has("duration")) {
    const duration = clipString(input.duration, LISTING_FIELD_CAPS.short);
    if (duration) out.duration = duration;
  }
  if (visible.has("deliveryMode") && isServiceDeliveryMode(input.deliveryMode)) {
    out.deliveryMode = input.deliveryMode;
  }
  if (visible.has("deliveryNote")) {
    const deliveryNote = clipString(input.deliveryNote, LISTING_FIELD_CAPS.note);
    if (deliveryNote) out.deliveryNote = deliveryNote;
  }
  if (visible.has("whatsIncluded")) {
    const whatsIncluded = clipString(
      input.whatsIncluded ?? input.materials,
      LISTING_FIELD_CAPS.long
    );
    if (whatsIncluded) out.whatsIncluded = whatsIncluded;
  }
  if (visible.has("availabilityNote")) {
    const availabilityNote = clipString(
      input.availabilityNote,
      LISTING_FIELD_CAPS.note
    );
    if (availabilityNote) out.availabilityNote = availabilityNote;
  }
  if (visible.has("bookableSlots")) {
    const bookableSlots = sanitizeBookableSlots(input.bookableSlots);
    if (bookableSlots) out.bookableSlots = bookableSlots;
  }
  if (visible.has("requirements")) {
    const requirements = clipString(input.requirements, LISTING_FIELD_CAPS.long);
    if (requirements) out.requirements = requirements;
  }
  if (visible.has("groupSize")) {
    const groupSize = clipString(input.groupSize, LISTING_FIELD_CAPS.groupSize);
    if (groupSize) out.groupSize = groupSize;
  }
  if (visible.has("hirePeriodUnit")) {
    const unit = isHirePeriodUnit(input.hirePeriodUnit)
      ? input.hirePeriodUnit
      : "day";
    out.hirePeriodUnit = unit;
    out.hirePeriod = hirePeriodLabel(unit);
    out.priceNote = priceNoteForHireUnit(unit);
  }
  if (visible.has("minHirePeriods")) {
    const minHirePeriods = clipInt(input.minHirePeriods, { min: 1, max: 365 });
    if (minHirePeriods != null) out.minHirePeriods = minHirePeriods;
  }
  if (visible.has("maxHirePeriods")) {
    const maxHirePeriods = clipInt(input.maxHirePeriods, { min: 1, max: 365 });
    if (maxHirePeriods != null) out.maxHirePeriods = maxHirePeriods;
  }
  if (
    out.minHirePeriods != null &&
    out.maxHirePeriods != null &&
    out.maxHirePeriods < out.minHirePeriods
  ) {
    out.maxHirePeriods = out.minHirePeriods;
  }
  if (visible.has("depositAmount")) {
    const depositAmount = clipMoney(input.depositAmount);
    if (depositAmount != null) out.depositAmount = depositAmount;
  }
  if (visible.has("hireTerms")) {
    const hireTerms = clipString(input.hireTerms, LISTING_FIELD_CAPS.terms);
    if (hireTerms) out.hireTerms = hireTerms;
  }
  if (
    visible.has("pickupDelivery") &&
    isPickupDeliveryOption(input.pickupDelivery)
  ) {
    out.pickupDelivery = input.pickupDelivery;
  }
  if (visible.has("condition")) {
    const condition = clipString(input.condition, LISTING_FIELD_CAPS.note);
    if (condition) out.condition = condition;
  }
  if (visible.has("stock") || visible.has("unitsAvailable")) {
    const stock = clipInt(input.stock, { min: 0, max: 100_000 });
    if (stock != null) out.stock = stock;
  } else if (listingType === "service") {
    // Services do not use inventory stock; keep a harmless placeholder.
    out.stock = 1;
  }
  if (visible.has("vehicleFitment")) {
    const vehicleMake = clipString(input.vehicleMake, LISTING_FIELD_CAPS.short);
    const vehicleModel = clipString(
      input.vehicleModel,
      LISTING_FIELD_CAPS.short
    );
    const vehicleYear = clipString(input.vehicleYear, LISTING_FIELD_CAPS.short);
    const oemNote = clipString(input.oemNote, LISTING_FIELD_CAPS.medium);
    if (vehicleMake) out.vehicleMake = vehicleMake;
    if (vehicleModel) out.vehicleModel = vehicleModel;
    if (vehicleYear) out.vehicleYear = vehicleYear;
    if (oemNote) out.oemNote = oemNote;
  }

  return out;
}

/** Clear type-specific values when switching listing type (returns patch). */
export function clearedFieldsForListingType(
  nextType: ListingType
): SanitizedListingTypeDetails & {
  includeSizeChart?: boolean;
  sizeChartNote?: string;
  tagInput?: string;
} {
  const base = {
    materials: undefined,
    madeIn: undefined,
    careNotes: undefined,
    dimensions: undefined,
    fitGuide: undefined,
    duration: undefined,
    hirePeriod: undefined,
    hireTerms: undefined,
    priceNote: undefined,
    deliveryMode: undefined as ServiceDeliveryMode | undefined,
    availabilityNote: undefined,
    deliveryNote: undefined,
    whatsIncluded: undefined,
    requirements: undefined,
    groupSize: undefined,
    bookableSlots: undefined,
    hirePeriodUnit: undefined as HirePeriodUnit | undefined,
    minHirePeriods: undefined,
    maxHirePeriods: undefined,
    depositAmount: undefined,
    pickupDelivery: undefined as PickupDeliveryOption | undefined,
    condition: undefined,
    vehicleMake: undefined,
    vehicleModel: undefined,
    vehicleYear: undefined,
    oemNote: undefined,
    includeSizeChart: false,
    sizeChartNote: "",
  };
  if (nextType === "product") {
    return { ...base, stock: 25 };
  }
  if (nextType === "rental") {
    return {
      ...base,
      stock: 1,
      hirePeriodUnit: "day",
      deliveryMode: undefined,
    };
  }
  return {
    ...base,
    stock: 1,
    deliveryMode: "remote",
  };
}

/** Human helper copy for the type switcher cards. */
export const LISTING_TYPE_SWITCHER = [
  {
    value: "product" as const,
    label: "Product",
    hint: "Goods with materials, stock, and care",
    icon: "package",
  },
  {
    value: "service" as const,
    label: "Service",
    hint: "Sessions with duration, delivery, and booking",
    icon: "calendar",
  },
  {
    value: "rental" as const,
    label: "Hire / rent",
    hint: "Gear priced per hour, day, or week",
    icon: "tent",
  },
] as const;

export function listingSubmitLabel(
  listingType: ListingType,
  editing: boolean
): string {
  if (editing) return "Save changes";
  if (listingType === "service") return "List service";
  if (listingType === "rental") return "List for hire";
  return "List product";
}

export function listingMoreDetailsHint(
  listingType: ListingType,
  category?: string | null
): string {
  if (listingType === "service") {
    return "Duration, delivery, what’s included, availability, requirements — add only what helps clients book.";
  }
  if (listingType === "rental") {
    return "Hire period, units, deposit, pickup/delivery, condition, and terms — keep it clear for hirers.";
  }
  const bits = ["Subtitle, tags, materials, origin, care"];
  if (isVehicleCategory(category)) bits.push("vehicle fitment");
  if (isApparelCategory(category)) bits.push("sizing");
  return `${bits.join(", ")} — add only what helps buyers.`;
}

/** Search haystack extras for type-specific fields. */
export function listingSearchExtraHaystack(product: {
  whatsIncluded?: string;
  requirements?: string;
  condition?: string;
  deliveryNote?: string;
  hirePeriod?: string;
  duration?: string;
  groupSize?: string;
}): string[] {
  return [
    product.whatsIncluded ?? "",
    product.requirements ?? "",
    product.condition ?? "",
    product.deliveryNote ?? "",
    product.hirePeriod ?? "",
    product.duration ?? "",
    product.groupSize ?? "",
  ].filter(Boolean);
}
