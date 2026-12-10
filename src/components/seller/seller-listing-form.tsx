"use client";

import {
  CalendarDays,
  ChevronDown,
  Leaf,
  Package,
  Tags,
  Tent,
  X,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";

import {
  SellerListingPhotoUpload,
  type ListingPhoto,
} from "@/components/seller/seller-listing-photo-upload";
import { SellerListingPreview } from "@/components/seller/seller-listing-preview";
import { Button } from "@/components/ui/button";
import {
  categoriesForListingType,
  DELIVERY_MODE_LABELS,
  isApparelCategory,
  isVehicleCategory,
} from "@/lib/listing-categories";
import { resolveListingHeroImage } from "@/lib/listing-photo-validation";
import {
  HIRE_PERIOD_UNITS,
  HIRE_PERIOD_UNIT_LABELS,
  LISTING_TYPE_SWITCHER,
  listingMoreDetailsHint,
  listingSubmitLabel,
  PICKUP_DELIVERY_LABELS,
  PICKUP_DELIVERY_OPTIONS,
  WEEKDAY_OPTIONS,
} from "@/lib/listing-type-fields";
import type {
  BookableSlots,
  HirePeriodUnit,
  ListingType,
  PickupDeliveryOption,
  ServiceDeliveryMode,
} from "@/types";

export type SellerListingFormState = {
  listingType: ListingType;
  name: string;
  subtitle: string;
  description: string;
  category: string;
  tags: string[];
  tagInput: string;
  price: string;
  ecoScore: string;
  stock: string;
  materials: string;
  madeIn: string;
  careNotes: string;
  fitGuide: string;
  dimensions: string;
  includeSizeChart: boolean;
  sizeChartNote: string;
  duration: string;
  hireTerms: string;
  deliveryMode: ServiceDeliveryMode;
  deliveryNote: string;
  availabilityNote: string;
  whatsIncluded: string;
  requirements: string;
  groupSize: string;
  bookableMode: "slots" | "weekly";
  bookableSlotsText: string;
  weeklyDays: string[];
  weeklyStart: string;
  weeklyEnd: string;
  weeklyCapacity: string;
  hirePeriodUnit: HirePeriodUnit;
  minHirePeriods: string;
  maxHirePeriods: string;
  depositAmount: string;
  pickupDelivery: PickupDeliveryOption;
  condition: string;
  imageUrl: string;
  vehicleMake: string;
  vehicleModel: string;
  vehicleYear: string;
  oemNote: string;
};

type VehicleFieldStash = {
  vehicleMake: string;
  vehicleModel: string;
  vehicleYear: string;
  oemNote: string;
};

type TypeFieldStash = Partial<SellerListingFormState>;

function emptyVehicleFields(): VehicleFieldStash {
  return {
    vehicleMake: "",
    vehicleModel: "",
    vehicleYear: "",
    oemNote: "",
  };
}

function FieldLabel({
  children,
  htmlFor,
  optional = false,
  required = false,
}: {
  children: React.ReactNode;
  htmlFor?: string;
  optional?: boolean;
  required?: boolean;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-1.5 block text-sm font-medium text-foreground"
    >
      {children}
      {required ? (
        <span className="text-destructive" aria-hidden>
          {" "}
          *
        </span>
      ) : null}
      {optional ? (
        <span className="font-normal text-foreground/70"> (optional)</span>
      ) : null}
    </label>
  );
}

function FieldHint({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
      {children}
    </p>
  );
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <p className="sm:col-span-2 text-xs font-semibold uppercase tracking-wide text-primary/80">
      {children}
    </p>
  );
}

const inputClass =
  "w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm";

const TYPE_ICONS = {
  package: Package,
  calendar: CalendarDays,
  tent: Tent,
} as const;

export function bookableSlotsFromForm(
  form: Pick<
    SellerListingFormState,
    | "bookableMode"
    | "bookableSlotsText"
    | "weeklyDays"
    | "weeklyStart"
    | "weeklyEnd"
    | "weeklyCapacity"
  >
): BookableSlots | undefined {
  if (form.bookableMode === "weekly") {
    if (
      form.weeklyDays.length === 0 &&
      !form.weeklyStart.trim() &&
      !form.weeklyEnd.trim()
    ) {
      return undefined;
    }
    const capacity = Number(form.weeklyCapacity);
    return {
      mode: "weekly",
      weekly: {
        days: form.weeklyDays,
        ...(form.weeklyStart.trim()
          ? { startTime: form.weeklyStart.trim() }
          : {}),
        ...(form.weeklyEnd.trim() ? { endTime: form.weeklyEnd.trim() } : {}),
        ...(Number.isFinite(capacity) && capacity > 0
          ? { capacity: Math.round(capacity) }
          : {}),
      },
    };
  }
  const lines = form.bookableSlotsText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return undefined;
  const slots = lines
    .map((line) => {
      const [datePart, timePart, capacityPart] = line
        .split("|")
        .map((part) => part.trim());
      const capacity = Number(capacityPart);
      return {
        ...(datePart ? { date: datePart } : {}),
        ...(timePart ? { time: timePart } : {}),
        ...(Number.isFinite(capacity) && capacity > 0
          ? { capacity: Math.round(capacity) }
          : {}),
      };
    })
    .filter((slot) => slot.date || slot.time);
  return slots.length > 0 ? { mode: "slots", slots } : undefined;
}

export function bookableFormFromSlots(slots?: BookableSlots | null): Pick<
  SellerListingFormState,
  | "bookableMode"
  | "bookableSlotsText"
  | "weeklyDays"
  | "weeklyStart"
  | "weeklyEnd"
  | "weeklyCapacity"
> {
  if (!slots) {
    return {
      bookableMode: "weekly",
      bookableSlotsText: "",
      weeklyDays: [],
      weeklyStart: "",
      weeklyEnd: "",
      weeklyCapacity: "",
    };
  }
  if (slots.mode === "weekly") {
    return {
      bookableMode: "weekly",
      bookableSlotsText: "",
      weeklyDays: slots.weekly.days ?? [],
      weeklyStart: slots.weekly.startTime ?? "",
      weeklyEnd: slots.weekly.endTime ?? "",
      weeklyCapacity:
        slots.weekly.capacity != null ? String(slots.weekly.capacity) : "",
    };
  }
  return {
    bookableMode: "slots",
    bookableSlotsText: slots.slots
      .map((slot) =>
        [slot.date ?? "", slot.time ?? "", slot.capacity ?? ""]
          .map((part) => String(part))
          .join(" | ")
          .replace(/\s+\|\s+$/, "")
      )
      .join("\n"),
    weeklyDays: [],
    weeklyStart: "",
    weeklyEnd: "",
    weeklyCapacity: "",
  };
}

type SellerListingFormProps = {
  form: SellerListingFormState;
  setForm: React.Dispatch<React.SetStateAction<SellerListingFormState>>;
  listingPhotos: ListingPhoto[];
  setListingPhotos: (photos: ListingPhoto[]) => void;
  editingId: string | null;
  onSubmit: (e: React.FormEvent) => void | Promise<void>;
  onCancel: () => void;
  addTagFromInput: () => void;
  removeTag: (tag: string) => void;
  defaultCategoryFor: (listingType: ListingType) => string;
  submitError?: string | null;
  submitting?: boolean;
};

export function SellerListingForm({
  form,
  setForm,
  listingPhotos,
  setListingPhotos,
  editingId,
  onSubmit,
  onCancel,
  addTagFromInput,
  removeTag,
  defaultCategoryFor,
  submitError = null,
  submitting = false,
}: SellerListingFormProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const vehicleStashRef = useRef<VehicleFieldStash | null>(null);
  const typeStashRef = useRef<Partial<Record<ListingType, TypeFieldStash>>>({});

  const showVehicleFields =
    form.listingType === "product" && isVehicleCategory(form.category);
  const showApparelFields =
    form.listingType === "product" && isApparelCategory(form.category);
  const isProduct = form.listingType === "product";
  const isService = form.listingType === "service";
  const isRental = form.listingType === "rental";

  const previewImage = useMemo(
    () =>
      resolveListingHeroImage({
        uploadedUrls: listingPhotos.map((p) => p.previewUrl),
        imageUrl: form.imageUrl,
      }),
    [listingPhotos, form.imageUrl]
  );

  const submitLabel = listingSubmitLabel(form.listingType, Boolean(editingId));

  function stashCurrentTypeFields(current: SellerListingFormState) {
    const type = current.listingType;
    if (type === "product") {
      typeStashRef.current.product = {
        materials: current.materials,
        madeIn: current.madeIn,
        careNotes: current.careNotes,
        dimensions: current.dimensions,
        fitGuide: current.fitGuide,
        includeSizeChart: current.includeSizeChart,
        sizeChartNote: current.sizeChartNote,
        stock: current.stock,
        vehicleMake: current.vehicleMake,
        vehicleModel: current.vehicleModel,
        vehicleYear: current.vehicleYear,
        oemNote: current.oemNote,
      };
      return;
    }
    if (type === "service") {
      typeStashRef.current.service = {
        duration: current.duration,
        deliveryMode: current.deliveryMode,
        deliveryNote: current.deliveryNote,
        availabilityNote: current.availabilityNote,
        whatsIncluded: current.whatsIncluded,
        requirements: current.requirements,
        groupSize: current.groupSize,
        bookableMode: current.bookableMode,
        bookableSlotsText: current.bookableSlotsText,
        weeklyDays: current.weeklyDays,
        weeklyStart: current.weeklyStart,
        weeklyEnd: current.weeklyEnd,
        weeklyCapacity: current.weeklyCapacity,
      };
      return;
    }
    typeStashRef.current.rental = {
      hirePeriodUnit: current.hirePeriodUnit,
      minHirePeriods: current.minHirePeriods,
      maxHirePeriods: current.maxHirePeriods,
      stock: current.stock,
      depositAmount: current.depositAmount,
      hireTerms: current.hireTerms,
      whatsIncluded: current.whatsIncluded,
      pickupDelivery: current.pickupDelivery,
      condition: current.condition,
    };
  }

  function applyCategoryChange(nextCategory: string) {
    setForm((f) => {
      const wasVehicle =
        f.listingType === "product" && isVehicleCategory(f.category);
      const willBeVehicle =
        f.listingType === "product" && isVehicleCategory(nextCategory);

      let vehiclePatch: Partial<SellerListingFormState> = {};
      if (wasVehicle && !willBeVehicle) {
        vehicleStashRef.current = {
          vehicleMake: f.vehicleMake,
          vehicleModel: f.vehicleModel,
          vehicleYear: f.vehicleYear,
          oemNote: f.oemNote,
        };
        vehiclePatch = emptyVehicleFields();
      } else if (!wasVehicle && willBeVehicle && vehicleStashRef.current) {
        vehiclePatch = { ...vehicleStashRef.current };
      }

      return {
        ...f,
        category: nextCategory,
        ...vehiclePatch,
        includeSizeChart:
          f.listingType === "product" && isApparelCategory(nextCategory)
            ? true
            : f.listingType === "product" && !isApparelCategory(nextCategory)
              ? false
              : f.includeSizeChart,
      };
    });
  }

  function applyListingTypeChange(nextType: ListingType) {
    setForm((f) => {
      stashCurrentTypeFields(f);
      const nextCategory = defaultCategoryFor(nextType);
      const restored = typeStashRef.current[nextType] ?? {};

      const cleared: Partial<SellerListingFormState> = {
        materials: "",
        madeIn: "",
        careNotes: "",
        dimensions: "",
        fitGuide: "",
        includeSizeChart: false,
        sizeChartNote: "",
        duration: "",
        hireTerms: "",
        deliveryMode: "remote",
        deliveryNote: "",
        availabilityNote: "",
        whatsIncluded: "",
        requirements: "",
        groupSize: "",
        bookableMode: "weekly",
        bookableSlotsText: "",
        weeklyDays: [],
        weeklyStart: "",
        weeklyEnd: "",
        weeklyCapacity: "",
        hirePeriodUnit: "day",
        minHirePeriods: "",
        maxHirePeriods: "",
        depositAmount: "",
        pickupDelivery: "pickup",
        condition: "",
        ...emptyVehicleFields(),
        stock: nextType === "product" ? "25" : "1",
      };

      return {
        ...f,
        ...cleared,
        ...restored,
        listingType: nextType,
        category: nextCategory,
        includeSizeChart:
          nextType === "product" && isApparelCategory(nextCategory)
            ? Boolean(restored.includeSizeChart)
            : false,
      };
    });
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
      <SectionHeading>Essentials</SectionHeading>

      <fieldset className="sm:col-span-2">
        <legend className="mb-2 text-sm font-medium text-foreground">
          Listing type
          <span className="text-destructive" aria-hidden>
            {" "}
            *
          </span>
        </legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {LISTING_TYPE_SWITCHER.map((opt) => {
            const Icon = TYPE_ICONS[opt.icon];
            return (
              <label
                key={opt.value}
                className={`cursor-pointer rounded-xl border px-3 py-3 text-sm transition-colors ${
                  form.listingType === opt.value
                    ? "border-primary bg-primary/5 text-primary"
                    : "border-input bg-background hover:bg-muted/40"
                }`}
              >
                <input
                  type="radio"
                  name="listingType"
                  value={opt.value}
                  checked={form.listingType === opt.value}
                  onChange={() => applyListingTypeChange(opt.value)}
                  className="sr-only"
                />
                <span className="flex items-center gap-2 font-medium">
                  <Icon className="size-4 shrink-0 opacity-80" aria-hidden />
                  {opt.label}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {opt.hint}
                </span>
              </label>
            );
          })}
        </div>
        <FieldHint>
          {isService
            ? "Services focus on duration, delivery, and booking — not stock or shipping."
            : isRental
              ? "Hire listings price by period and show units, deposit, and pickup options."
              : "Products collect materials, stock, and care. Parts add vehicle fitment; Apparel adds sizing."}
        </FieldHint>
      </fieldset>

      <div className="sm:col-span-2">
        <FieldLabel htmlFor="listing-title" required>
          Title
        </FieldLabel>
        <input
          id="listing-title"
          required
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          placeholder={
            isService
              ? "e.g. Solo Founder Legal Hour"
              : isRental
                ? "e.g. Family Tent Weekend Hire"
                : showVehicleFields
                  ? "e.g. Brake Pad Set — Focus Mk3"
                  : "e.g. Bamboo Travel Cutlery Set"
          }
          className={inputClass}
        />
      </div>

      <div>
        <FieldLabel htmlFor="listing-category" required>
          Category
        </FieldLabel>
        <select
          id="listing-category"
          value={form.category}
          onChange={(e) => applyCategoryChange(e.target.value)}
          className={inputClass}
        >
          {categoriesForListingType(form.listingType).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {showVehicleFields ? (
          <FieldHint>
            Parts listings can add vehicle make, model, year, and OEM below.
          </FieldHint>
        ) : null}
      </div>

      <div>
        <FieldLabel htmlFor="listing-price" required>
          {isService
            ? "From price (£)"
            : isRental
              ? "Price per period (£)"
              : "Price (£)"}
        </FieldLabel>
        <input
          id="listing-price"
          required
          type="number"
          min="0"
          step="0.01"
          value={form.price}
          onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
          placeholder="24.00"
          className={inputClass}
        />
        {isRental ? (
          <FieldHint>
            Shown with the hire period unit (hour / day / week).
          </FieldHint>
        ) : isService ? (
          <FieldHint>Starting price clients see on the Marketplace card.</FieldHint>
        ) : null}
      </div>

      {isRental ? (
        <div>
          <FieldLabel htmlFor="listing-hire-unit" required>
            Hire period unit
          </FieldLabel>
          <select
            id="listing-hire-unit"
            value={form.hirePeriodUnit}
            onChange={(e) =>
              setForm((f) => ({
                ...f,
                hirePeriodUnit: e.target.value as HirePeriodUnit,
              }))
            }
            className={inputClass}
          >
            {HIRE_PERIOD_UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {HIRE_PERIOD_UNIT_LABELS[unit]}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {isService ? (
        <div>
          <FieldLabel htmlFor="listing-duration" required>
            Duration
          </FieldLabel>
          <input
            id="listing-duration"
            required
            value={form.duration}
            onChange={(e) =>
              setForm((f) => ({
                ...f,
                duration: e.target.value,
              }))
            }
            placeholder="e.g. 60 min, half day"
            className={inputClass}
          />
        </div>
      ) : null}

      <div className="sm:col-span-2">
        <FieldLabel htmlFor="listing-description" required>
          Description
        </FieldLabel>
        <textarea
          id="listing-description"
          required
          rows={4}
          value={form.description}
          onChange={(e) =>
            setForm((f) => ({
              ...f,
              description: e.target.value,
            }))
          }
          placeholder={
            isService
              ? "What’s included, who it’s for, and how the session works."
              : isRental
                ? "Who it’s for, condition, and how pickup / return works."
                : showVehicleFields
                  ? "Fitment notes, condition, and what’s in the box."
                  : "Who it’s for, how it feels, what makes it last — rich detail reduces returns."
          }
          className={inputClass}
        />
      </div>

      <div className="sm:col-span-2">
        <SellerListingPhotoUpload
          photos={listingPhotos}
          onChange={setListingPhotos}
          label={
            isRental
              ? "Hire listing photos"
              : isService
                ? "Service photos"
                : "Product photos"
          }
          hint="Add up to 4 images (JPG, PNG, WebP, GIF). The first is the Marketplace thumbnail. Drag & drop or browse."
          optional
        />
      </div>

      <div className="sm:col-span-2">
        <button
          type="button"
          onClick={() => setMoreOpen((o) => !o)}
          aria-expanded={moreOpen}
          className="flex w-full items-center justify-between gap-3 rounded-xl border border-border/70 bg-secondary/20 px-3.5 py-3 text-left text-sm font-medium text-foreground transition-colors hover:bg-secondary/35"
        >
          <span>
            More details{" "}
            <span className="font-normal text-foreground/70">(optional)</span>
          </span>
          <ChevronDown
            className={`size-4 shrink-0 text-muted-foreground transition-transform ${
              moreOpen ? "rotate-180" : ""
            }`}
          />
        </button>
        {!moreOpen ? (
          <FieldHint>
            {listingMoreDetailsHint(form.listingType, form.category)}
          </FieldHint>
        ) : null}
      </div>

      {moreOpen ? (
        <>
          <SectionHeading>
            {isService
              ? "Service details"
              : isRental
                ? "Hire details"
                : "Details"}
          </SectionHeading>

          <div className="sm:col-span-2">
            <FieldLabel htmlFor="listing-subtitle" optional>
              Subtitle
            </FieldLabel>
            <input
              id="listing-subtitle"
              value={form.subtitle}
              onChange={(e) =>
                setForm((f) => ({ ...f, subtitle: e.target.value }))
              }
              placeholder={
                isService
                  ? "Who it’s for and what they leave with"
                  : isRental
                    ? "Who it’s for and what’s included"
                    : "Short line that highlights the eco benefit"
              }
              className={inputClass}
            />
          </div>

          <div className="sm:col-span-2">
            <FieldLabel optional>
              <span className="inline-flex items-center gap-1.5">
                <Tags className="size-3.5" />
                Keywords / tags
              </span>
            </FieldLabel>
            <div className="flex flex-wrap gap-1.5 rounded-lg border border-input bg-background px-2 py-2">
              {form.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => removeTag(tag)}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900 hover:bg-emerald-200"
                >
                  {tag}
                  <X className="size-3" />
                </button>
              ))}
              <input
                value={form.tagInput}
                onChange={(e) =>
                  setForm((f) => ({ ...f, tagInput: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    addTagFromInput();
                  }
                }}
                onBlur={addTagFromInput}
                placeholder={
                  form.tags.length
                    ? "Add another…"
                    : isService
                      ? "legal, remote, workshop…"
                      : isRental
                        ? "camping, weekend, family…"
                        : showVehicleFields
                          ? "brake, focus, oem…"
                          : "bamboo, zero waste, organic…"
                }
                className="min-w-[10rem] flex-1 bg-transparent px-1 py-0.5 text-sm outline-none"
              />
            </div>
            <FieldHint>Press Enter or comma to add. Up to 12 tags.</FieldHint>
          </div>

          {isProduct ? (
            <div>
              <FieldLabel htmlFor="listing-eco" optional>
                Eco score (0–100)
              </FieldLabel>
              <div className="flex items-center gap-3">
                <input
                  id="listing-eco"
                  type="range"
                  min="0"
                  max="100"
                  value={form.ecoScore}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, ecoScore: e.target.value }))
                  }
                  className="w-full accent-emerald-700"
                />
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={form.ecoScore}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, ecoScore: e.target.value }))
                  }
                  className="w-16 rounded-lg border border-input bg-background px-2 py-2 text-center text-sm tabular-nums"
                />
              </div>
            </div>
          ) : null}

          {isProduct ? (
            <div>
              <FieldLabel htmlFor="listing-stock" optional>
                Stock
              </FieldLabel>
              <input
                id="listing-stock"
                type="number"
                min="0"
                value={form.stock}
                onChange={(e) =>
                  setForm((f) => ({ ...f, stock: e.target.value }))
                }
                className={inputClass}
              />
            </div>
          ) : null}

          {isRental ? (
            <>
              <div>
                <FieldLabel htmlFor="listing-units" optional>
                  Units available
                </FieldLabel>
                <input
                  id="listing-units"
                  type="number"
                  min="0"
                  value={form.stock}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, stock: e.target.value }))
                  }
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-min-hire" optional>
                  Minimum periods
                </FieldLabel>
                <input
                  id="listing-min-hire"
                  type="number"
                  min="1"
                  value={form.minHirePeriods}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, minHirePeriods: e.target.value }))
                  }
                  placeholder="e.g. 1"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-max-hire" optional>
                  Maximum periods
                </FieldLabel>
                <input
                  id="listing-max-hire"
                  type="number"
                  min="1"
                  value={form.maxHirePeriods}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, maxHirePeriods: e.target.value }))
                  }
                  placeholder="e.g. 7"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-deposit" optional>
                  Deposit (£)
                </FieldLabel>
                <input
                  id="listing-deposit"
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.depositAmount}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, depositAmount: e.target.value }))
                  }
                  placeholder="e.g. 50"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-pickup" optional>
                  Pickup / delivery
                </FieldLabel>
                <select
                  id="listing-pickup"
                  value={form.pickupDelivery}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      pickupDelivery: e.target.value as PickupDeliveryOption,
                    }))
                  }
                  className={inputClass}
                >
                  {PICKUP_DELIVERY_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {PICKUP_DELIVERY_LABELS[opt]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-condition" optional>
                  Condition
                </FieldLabel>
                <input
                  id="listing-condition"
                  value={form.condition}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, condition: e.target.value }))
                  }
                  placeholder="e.g. Excellent — lightly used, cleaned after each hire"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-whats-included-hire" optional>
                  What’s included
                </FieldLabel>
                <input
                  id="listing-whats-included-hire"
                  value={form.whatsIncluded}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, whatsIncluded: e.target.value }))
                  }
                  placeholder="e.g. Tent, pegs, groundsheet, carry bag"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-hire-terms" optional>
                  Terms & conditions
                </FieldLabel>
                <textarea
                  id="listing-hire-terms"
                  rows={5}
                  maxLength={4000}
                  value={form.hireTerms}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      hireTerms: e.target.value,
                    }))
                  }
                  placeholder="Collect, return, damage, and deposit terms. Leave blank to use the Lea Valley lines where they apply."
                  className={inputClass}
                />
              </div>
            </>
          ) : null}

          {isService ? (
            <>
              <div>
                <FieldLabel htmlFor="listing-delivery" optional>
                  Delivery mode
                </FieldLabel>
                <select
                  id="listing-delivery"
                  value={form.deliveryMode}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      deliveryMode: e.target.value as ServiceDeliveryMode,
                    }))
                  }
                  className={inputClass}
                >
                  {(
                    Object.keys(DELIVERY_MODE_LABELS) as ServiceDeliveryMode[]
                  ).map((mode) => (
                    <option key={mode} value={mode}>
                      {DELIVERY_MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <FieldLabel htmlFor="listing-delivery-note" optional>
                  Location or link note
                </FieldLabel>
                <input
                  id="listing-delivery-note"
                  value={form.deliveryNote}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, deliveryNote: e.target.value }))
                  }
                  placeholder={
                    form.deliveryMode === "remote"
                      ? "e.g. Zoom link shared after booking"
                      : form.deliveryMode === "in_person"
                        ? "e.g. Studio in Hackney / client site"
                        : "e.g. Online nationwide · in person in London"
                  }
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-whats-included" optional>
                  What’s included
                </FieldLabel>
                <input
                  id="listing-whats-included"
                  value={form.whatsIncluded}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, whatsIncluded: e.target.value }))
                  }
                  placeholder="e.g. Written summary + checklist PDF"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-availability" optional>
                  Availability
                </FieldLabel>
                <input
                  id="listing-availability"
                  value={form.availabilityNote}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      availabilityNote: e.target.value,
                    }))
                  }
                  placeholder="e.g. Tue–Thu mornings · confirm within 24h"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2 rounded-xl border border-border/70 bg-secondary/20 p-3.5">
                <FieldLabel optional>Bookable slots</FieldLabel>
                <div className="mb-3 flex flex-wrap gap-2">
                  {(
                    [
                      { value: "weekly" as const, label: "Weekly pattern" },
                      { value: "slots" as const, label: "Date / time list" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        setForm((f) => ({ ...f, bookableMode: opt.value }))
                      }
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                        form.bookableMode === opt.value
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-input bg-background text-muted-foreground"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {form.bookableMode === "weekly" ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <p className="mb-1.5 text-xs text-muted-foreground">
                        Days
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {WEEKDAY_OPTIONS.map((day) => {
                          const on = form.weeklyDays.includes(day);
                          return (
                            <button
                              key={day}
                              type="button"
                              onClick={() =>
                                setForm((f) => ({
                                  ...f,
                                  weeklyDays: on
                                    ? f.weeklyDays.filter((d) => d !== day)
                                    : [...f.weeklyDays, day],
                                }))
                              }
                              className={`rounded-md border px-2 py-1 text-xs ${
                                on
                                  ? "border-primary bg-primary/10 text-primary"
                                  : "border-input bg-background"
                              }`}
                            >
                              {day}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div>
                      <FieldLabel htmlFor="weekly-start" optional>
                        Start time
                      </FieldLabel>
                      <input
                        id="weekly-start"
                        value={form.weeklyStart}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            weeklyStart: e.target.value,
                          }))
                        }
                        placeholder="09:00"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="weekly-end" optional>
                        End time
                      </FieldLabel>
                      <input
                        id="weekly-end"
                        value={form.weeklyEnd}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            weeklyEnd: e.target.value,
                          }))
                        }
                        placeholder="12:00"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="weekly-capacity" optional>
                        Capacity per slot
                      </FieldLabel>
                      <input
                        id="weekly-capacity"
                        type="number"
                        min="1"
                        value={form.weeklyCapacity}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            weeklyCapacity: e.target.value,
                          }))
                        }
                        placeholder="1"
                        className={inputClass}
                      />
                    </div>
                  </div>
                ) : (
                  <>
                    <textarea
                      rows={4}
                      value={form.bookableSlotsText}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          bookableSlotsText: e.target.value,
                        }))
                      }
                      placeholder={"2026-04-12 | 10:00 | 1\n2026-04-19 | 14:00 | 2"}
                      className={inputClass}
                    />
                    <FieldHint>
                      One slot per line: date | time | capacity (capacity
                      optional). Not a live calendar — you still confirm
                      bookings.
                    </FieldHint>
                  </>
                )}
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-requirements" optional>
                  Requirements / what to bring
                </FieldLabel>
                <textarea
                  id="listing-requirements"
                  rows={2}
                  value={form.requirements}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, requirements: e.target.value }))
                  }
                  placeholder="e.g. Company number, ID docs, quiet space for calls"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-group-size" optional>
                  Group size
                </FieldLabel>
                <input
                  id="listing-group-size"
                  value={form.groupSize}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, groupSize: e.target.value }))
                  }
                  placeholder="e.g. 1–6"
                  className={inputClass}
                />
              </div>
            </>
          ) : null}

          <div className="sm:col-span-2">
            <FieldLabel htmlFor="listing-image-url" optional>
              Image URL
            </FieldLabel>
            <input
              id="listing-image-url"
              type="text"
              inputMode="url"
              value={form.imageUrl}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  imageUrl: e.target.value,
                }))
              }
              placeholder="https://… — secondary if you prefer a link instead of upload"
              className={inputClass}
            />
          </div>

          {showVehicleFields ? (
            <>
              <SectionHeading>Vehicle fitment</SectionHeading>
              <div>
                <FieldLabel htmlFor="listing-vehicle-make" optional>
                  Vehicle make
                </FieldLabel>
                <input
                  id="listing-vehicle-make"
                  type="text"
                  value={form.vehicleMake}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      vehicleMake: e.target.value,
                    }))
                  }
                  placeholder="e.g. Ford"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-vehicle-model" optional>
                  Vehicle model
                </FieldLabel>
                <input
                  id="listing-vehicle-model"
                  type="text"
                  value={form.vehicleModel}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      vehicleModel: e.target.value,
                    }))
                  }
                  placeholder="e.g. Focus"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-vehicle-year" optional>
                  Year
                </FieldLabel>
                <input
                  id="listing-vehicle-year"
                  type="text"
                  value={form.vehicleYear}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      vehicleYear: e.target.value,
                    }))
                  }
                  placeholder="e.g. 2012–2018"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-oem" optional>
                  OEM / part note
                </FieldLabel>
                <input
                  id="listing-oem"
                  type="text"
                  value={form.oemNote}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      oemNote: e.target.value,
                    }))
                  }
                  placeholder="OEM number or cross-ref"
                  className={inputClass}
                />
              </div>
            </>
          ) : null}

          {isProduct ? (
            <>
              <SectionHeading>Product details</SectionHeading>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-materials" optional>
                  Materials
                </FieldLabel>
                <input
                  id="listing-materials"
                  value={form.materials}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, materials: e.target.value }))
                  }
                  placeholder={
                    showVehicleFields
                      ? "e.g. Ceramic compound · pair of pads"
                      : "e.g. 55% organic hemp / 45% organic cotton"
                  }
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-made-in" optional>
                  Made in / origin
                </FieldLabel>
                <input
                  id="listing-made-in"
                  value={form.madeIn}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, madeIn: e.target.value }))
                  }
                  placeholder="e.g. Portugal"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-dimensions" optional>
                  Dimensions / weight
                </FieldLabel>
                <input
                  id="listing-dimensions"
                  value={form.dimensions}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, dimensions: e.target.value }))
                  }
                  placeholder="e.g. 38 × 42 cm · 280 g"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-care" optional>
                  Care instructions
                </FieldLabel>
                <textarea
                  id="listing-care"
                  rows={2}
                  value={form.careNotes}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, careNotes: e.target.value }))
                  }
                  placeholder="Wash, dry, store — be specific to avoid damage returns."
                  className={inputClass}
                />
              </div>
            </>
          ) : null}

          {showApparelFields ? (
            <>
              <SectionHeading>Sizing</SectionHeading>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-fit" optional>
                  Fit guide
                </FieldLabel>
                <textarea
                  id="listing-fit"
                  rows={2}
                  value={form.fitGuide}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, fitGuide: e.target.value }))
                  }
                  placeholder="Who it fits, model height/size, whether to size up or down…"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2 rounded-xl border border-border/70 bg-secondary/20 p-3.5">
                <label className="flex items-start gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    checked={form.includeSizeChart}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        includeSizeChart: e.target.checked,
                      }))
                    }
                    className="mt-1 accent-emerald-700"
                  />
                  <span>
                    <span className="font-medium text-primary">
                      Include EU / UK / US size chart{" "}
                      <span className="font-normal text-foreground/70">
                        (optional)
                      </span>
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      Recommended for apparel. Shows a standard conversion table
                      on the product page.
                    </span>
                  </span>
                </label>
                {form.includeSizeChart && (
                  <input
                    value={form.sizeChartNote}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        sizeChartNote: e.target.value,
                      }))
                    }
                    placeholder="Size note: e.g. True to size — size up for a relaxed fit"
                    className={`mt-3 ${inputClass}`}
                  />
                )}
              </div>
            </>
          ) : null}
        </>
      ) : null}

      <SellerListingPreview
        listingType={form.listingType}
        name={form.name}
        subtitle={form.subtitle}
        description={form.description}
        category={form.category}
        price={form.price}
        ecoScore={form.ecoScore}
        imageUrl={previewImage}
        materials={isProduct ? form.materials : undefined}
        madeIn={isProduct ? form.madeIn : undefined}
        vehicleMake={showVehicleFields ? form.vehicleMake : undefined}
        vehicleModel={showVehicleFields ? form.vehicleModel : undefined}
        oemNote={showVehicleFields ? form.oemNote : undefined}
        stock={isProduct ? form.stock : undefined}
        duration={isService ? form.duration : undefined}
        deliveryMode={isService ? form.deliveryMode : undefined}
        whatsIncluded={
          isService || isRental ? form.whatsIncluded : undefined
        }
        hirePeriodUnit={isRental ? form.hirePeriodUnit : undefined}
        unitsAvailable={isRental ? form.stock : undefined}
      />

      {submitError ? (
        <div
          role="alert"
          className="sm:col-span-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          <p className="font-medium">Listing not saved</p>
          <p className="mt-1 text-destructive/90">{submitError}</p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" className="gap-1.5" disabled={submitting}>
          <Leaf className="size-4" />
          {submitting ? "Saving…" : submitLabel}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={submitting}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
