"use client";

import { CalendarClock, Ruler, Shirt, Sparkles } from "lucide-react";
import Link from "next/link";

import { SizeGuideTable } from "@/components/product/size-guide-table";
import {
  DELIVERY_MODE_LABELS,
  isApparelCategory,
} from "@/lib/listing-categories";
import {
  HIRE_PERIOD_UNIT_LABELS,
  PICKUP_DELIVERY_LABELS,
} from "@/lib/listing-type-fields";
import { STANDARD_SIZE_CHART, hasProductSpecs } from "@/lib/product-details";
import type {
  BookableSlots,
  HirePeriodUnit,
  ListingType,
  PickupDeliveryOption,
  ServiceDeliveryMode,
  SizeChart,
} from "@/types";

export type ProductDetailsFields = {
  listingType?: ListingType;
  materials?: string;
  madeIn?: string;
  careNotes?: string;
  fitGuide?: string;
  dimensions?: string;
  sizeChart?: SizeChart;
  duration?: string;
  deliveryMode?: ServiceDeliveryMode;
  deliveryNote?: string;
  availabilityNote?: string;
  whatsIncluded?: string;
  requirements?: string;
  groupSize?: string;
  bookableSlots?: BookableSlots;
  hirePeriod?: string;
  hirePeriodUnit?: HirePeriodUnit;
  minHirePeriods?: number;
  maxHirePeriods?: number;
  depositAmount?: number;
  pickupDelivery?: PickupDeliveryOption;
  condition?: string;
};

function formatBookableSlots(slots?: BookableSlots): string | null {
  if (!slots) return null;
  if (slots.mode === "weekly") {
    const days = slots.weekly.days?.join(", ");
    const window = [slots.weekly.startTime, slots.weekly.endTime]
      .filter(Boolean)
      .join("–");
    const capacity =
      slots.weekly.capacity != null
        ? ` · capacity ${slots.weekly.capacity}`
        : "";
    const parts = [days, window].filter(Boolean).join(" · ");
    return parts ? `${parts}${capacity}` : null;
  }
  if (!slots.slots.length) return null;
  return slots.slots
    .slice(0, 6)
    .map((slot) => {
      const when = [slot.date, slot.time].filter(Boolean).join(" ");
      return slot.capacity != null ? `${when} (${slot.capacity})` : when;
    })
    .filter(Boolean)
    .join(" · ");
}

export function ProductDetailsPanel({
  details,
  className = "",
  /** Show standard apparel guide when product has no chart (e.g. apparel category) */
  fallbackSizeGuide = false,
  /** Product category — used to choose Fit & sizing vs Dimensions label */
  category,
}: {
  details: ProductDetailsFields;
  className?: string;
  fallbackSizeGuide?: boolean;
  category?: string | null;
}) {
  const isService = details.listingType === "service";
  const isRental = details.listingType === "rental";
  const chart =
    !isService &&
    !isRental &&
    details.sizeChart &&
    details.sizeChart.rows.length > 0
      ? details.sizeChart
      : !isService && !isRental && fallbackSizeGuide
        ? STANDARD_SIZE_CHART
        : undefined;

  const bookableLabel = formatBookableSlots(details.bookableSlots);
  const hasServiceMeta = Boolean(
    details.duration ||
      details.deliveryMode ||
      details.availabilityNote ||
      details.deliveryNote ||
      details.requirements ||
      details.groupSize ||
      bookableLabel
  );
  const hasHireMeta = Boolean(
    details.hirePeriod ||
      details.hirePeriodUnit ||
      details.minHirePeriods ||
      details.maxHirePeriods ||
      details.depositAmount ||
      details.pickupDelivery ||
      details.condition
  );

  if (
    !hasProductSpecs(details) &&
    !chart &&
    !hasServiceMeta &&
    !hasHireMeta
  ) {
    return null;
  }

  const included =
    details.whatsIncluded ||
    ((isService || isRental) && details.materials
      ? details.materials
      : undefined);
  const { materials, madeIn, careNotes, fitGuide, dimensions } = details;
  const isApparel =
    !isService &&
    !isRental &&
    (fallbackSizeGuide || isApparelCategory(category) || Boolean(chart));

  const sizingLabel = isApparel
    ? "Fit & sizing"
    : fitGuide
      ? "Size & dimensions"
      : "Dimensions";

  const SizingIcon = isApparel ? Shirt : Ruler;

  return (
    <div className={`space-y-4 ${className}`}>
      {isService && hasServiceMeta && (
        <div className="rounded-2xl border border-sky-200/80 bg-sky-50/50 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-primary">
            <CalendarClock className="size-4 text-sky-800" />
            Session details
          </p>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            {details.duration && (
              <div>
                <dt className="text-xs font-medium text-muted-foreground">
                  Duration
                </dt>
                <dd className="mt-0.5 text-foreground/90">{details.duration}</dd>
              </div>
            )}
            {details.deliveryMode && (
              <div>
                <dt className="text-xs font-medium text-muted-foreground">
                  Delivery
                </dt>
                <dd className="mt-0.5 text-foreground/90">
                  {DELIVERY_MODE_LABELS[details.deliveryMode]}
                </dd>
              </div>
            )}
            {details.deliveryNote && (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-muted-foreground">
                  Location / link
                </dt>
                <dd className="mt-0.5 text-foreground/90">
                  {details.deliveryNote}
                </dd>
              </div>
            )}
            {details.availabilityNote && (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-muted-foreground">
                  Availability
                </dt>
                <dd className="mt-0.5 text-foreground/90">
                  {details.availabilityNote}
                </dd>
              </div>
            )}
            {bookableLabel && (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-muted-foreground">
                  Bookable slots
                </dt>
                <dd className="mt-0.5 text-foreground/90">{bookableLabel}</dd>
              </div>
            )}
            {details.groupSize && (
              <div>
                <dt className="text-xs font-medium text-muted-foreground">
                  Group size
                </dt>
                <dd className="mt-0.5 text-foreground/90">{details.groupSize}</dd>
              </div>
            )}
            {details.requirements && (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-muted-foreground">
                  Requirements
                </dt>
                <dd className="mt-0.5 text-foreground/90">
                  {details.requirements}
                </dd>
              </div>
            )}
          </dl>
        </div>
      )}

      {isRental && hasHireMeta && (
        <div className="rounded-2xl border border-sky-200/80 bg-sky-50/50 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-primary">
            <CalendarClock className="size-4 text-sky-800" />
            Hire details
          </p>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            {(details.hirePeriodUnit || details.hirePeriod) && (
              <div>
                <dt className="text-xs font-medium text-muted-foreground">
                  Hire period
                </dt>
                <dd className="mt-0.5 text-foreground/90">
                  {details.hirePeriodUnit
                    ? HIRE_PERIOD_UNIT_LABELS[details.hirePeriodUnit]
                    : details.hirePeriod}
                </dd>
              </div>
            )}
            {(details.minHirePeriods != null ||
              details.maxHirePeriods != null) && (
              <div>
                <dt className="text-xs font-medium text-muted-foreground">
                  Period range
                </dt>
                <dd className="mt-0.5 text-foreground/90">
                  {details.minHirePeriods != null
                    ? `min ${details.minHirePeriods}`
                    : "min —"}
                  {" · "}
                  {details.maxHirePeriods != null
                    ? `max ${details.maxHirePeriods}`
                    : "max —"}
                </dd>
              </div>
            )}
            {details.depositAmount != null && details.depositAmount > 0 && (
              <div>
                <dt className="text-xs font-medium text-muted-foreground">
                  Deposit
                </dt>
                <dd className="mt-0.5 text-foreground/90">
                  £{details.depositAmount}
                </dd>
              </div>
            )}
            {details.pickupDelivery && (
              <div>
                <dt className="text-xs font-medium text-muted-foreground">
                  Pickup / delivery
                </dt>
                <dd className="mt-0.5 text-foreground/90">
                  {PICKUP_DELIVERY_LABELS[details.pickupDelivery]}
                </dd>
              </div>
            )}
            {details.condition && (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-muted-foreground">
                  Condition
                </dt>
                <dd className="mt-0.5 text-foreground/90">{details.condition}</dd>
              </div>
            )}
          </dl>
        </div>
      )}

      {!isService && !isRental && (fitGuide || dimensions) && (
        <div className="rounded-2xl border border-border/70 bg-white/80 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-primary">
            <SizingIcon className="size-4 text-emerald-800" />
            {sizingLabel}
          </p>
          {fitGuide && (
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
              {fitGuide}
            </p>
          )}
          {dimensions && (
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {(isApparel || fitGuide) && (
                <span className="font-medium text-foreground/80">
                  Dimensions:{" "}
                </span>
              )}
              {dimensions}
            </p>
          )}
        </div>
      )}

      {chart && <SizeGuideTable chart={chart} />}

      {!isService && !isRental && isApparel && !chart && (
        <p className="text-xs text-muted-foreground">
          Need help with fit? See our{" "}
          <Link
            href="/returns#size-guide"
            className="font-medium text-primary underline-offset-2 hover:underline"
          >
            size guide &amp; returns policy
          </Link>
          .
        </p>
      )}

      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        {included && (isService || isRental) ? (
          <div className="rounded-xl border bg-white/70 p-3.5 sm:col-span-2">
            <dt className="font-medium text-primary">What’s included</dt>
            <dd className="mt-1.5 leading-relaxed text-muted-foreground">
              {included}
            </dd>
          </div>
        ) : null}
        {!isService && !isRental && materials && (
          <div className="rounded-xl border bg-white/70 p-3.5">
            <dt className="font-medium text-primary">Materials</dt>
            <dd className="mt-1.5 leading-relaxed text-muted-foreground">
              {materials}
            </dd>
          </div>
        )}
        {!isService && !isRental && madeIn && (
          <div className="rounded-xl border bg-white/70 p-3.5">
            <dt className="font-medium text-primary">Made in</dt>
            <dd className="mt-1.5 text-muted-foreground">{madeIn}</dd>
          </div>
        )}
        {!isService && !isRental && careNotes && (
          <div className="rounded-xl border bg-white/70 p-3.5 sm:col-span-2">
            <dt className="flex items-center gap-1.5 font-medium text-primary">
              <Sparkles className="size-3.5" />
              Care instructions
            </dt>
            <dd className="mt-1.5 leading-relaxed text-muted-foreground">
              {careNotes}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}
