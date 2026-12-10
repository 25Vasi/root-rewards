"use client";

import { CalendarClock, ExternalLink, Mail } from "lucide-react";

import { ServiceTimeRequestButton } from "@/components/marketplace/service-time-request-form";
import { Button } from "@/components/ui/button";
import {
  BOOKING_AVAILABILITY_DISCLAIMER,
  DEFAULT_BOOKING_NOTE,
  DELIVERY_MODE_LABELS,
  formatListingPrice,
  formatProviderLine,
  isRentalListing,
  isServiceListing,
  isValidHttpUrl,
} from "@/lib/listing-categories";
import {
  HIRE_PERIOD_UNIT_LABELS,
  PICKUP_DELIVERY_LABELS,
} from "@/lib/listing-type-fields";
import type { Product } from "@/types";

function visibleServiceArea(product: Product): string | null {
  const area = product.areaServed?.trim() ?? "";
  if (!area) return null;
  if (/demo/i.test(area)) return area;
  const uid = `${product.sellerUid ?? ""} ${product.sellerId ?? ""}`;
  const usDemoCity =
    /\b(san diego|portland|austin|seattle|california|oregon)\b/i.test(area) ||
    /,\s*(CA|OR|TX|WA|NY)\b/.test(area);
  if (/\bdemo-/.test(uid) && usDemoCity) return null;
  return area;
}

export function ServiceRentalMeta({
  product,
  compact = false,
  hidePrice = false,
}: {
  product: Product;
  compact?: boolean;
  hidePrice?: boolean;
}) {
  const isService = isServiceListing(product);
  const isRental = isRentalListing(product);
  if (!isService && !isRental) return null;

  const provider = formatProviderLine(product);
  const area = isService
    ? visibleServiceArea(product)
    : product.areaServed?.trim() || product.availabilityNote?.trim();
  const period = isService
    ? product.duration?.trim()
    : product.hirePeriodUnit
      ? HIRE_PERIOD_UNIT_LABELS[product.hirePeriodUnit]
      : product.hirePeriod?.trim();
  const priceLabel = isService
    ? `from ${formatListingPrice(product.price)}`
    : formatListingPrice(product.price, product.priceNote);
  const bookingUrl = product.bookingUrl?.trim();
  const safeBookingUrl =
    bookingUrl && isValidHttpUrl(bookingUrl) ? bookingUrl : null;
  const bookingNote =
    product.bookingNote?.trim() || DEFAULT_BOOKING_NOTE;

  if (compact) {
    return (
      <div className="space-y-1.5 text-xs text-muted-foreground">
        {provider ? (
          <p className="font-medium text-foreground/80">{provider}</p>
        ) : null}
        {area ? <p>Area · {area}</p> : null}
        {period ? (
          <p>{isService ? `Duration · ${period}` : `Hire · ${period}`}</p>
        ) : null}
        {isRental && product.depositAmount != null && product.depositAmount > 0 ? (
          <p>Deposit · £{product.depositAmount}</p>
        ) : null}
        <p className="font-semibold tabular-nums text-primary">{priceLabel}</p>
        {isService ? (
          <ServiceTimeRequestButton
            serviceTitle={product.name}
            listingId={product.id}
            shopUid={product.sellerUid || product.sellerId || ""}
            shopName={product.providerName || ""}
          />
        ) : (
          <>
            {safeBookingUrl ? (
              <a
                href={safeBookingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center gap-1.5 font-medium text-primary underline-offset-2 hover:underline"
                onClick={(e) => e.stopPropagation()}
              >
                Request to rent
                <ExternalLink className="size-3 opacity-80" />
              </a>
            ) : null}
            <p className="leading-relaxed">{bookingNote}</p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2 text-sm text-foreground/90">
      {provider ? (
        <p>
          <span className="font-medium text-primary">Provider: </span>
          {provider}
        </p>
      ) : null}
      {area ? (
        <p>
          <span className="font-medium text-primary">Area served: </span>
          {area}
        </p>
      ) : null}
      {period ? (
        <p>
          <span className="font-medium text-primary">
            {isService ? "Duration: " : "Hire period: "}
          </span>
          {period}
        </p>
      ) : null}
      {isService && product.deliveryMode ? (
        <p>
          <span className="font-medium text-primary">Delivery: </span>
          {DELIVERY_MODE_LABELS[product.deliveryMode]}
          {product.deliveryNote?.trim()
            ? ` · ${product.deliveryNote.trim()}`
            : ""}
        </p>
      ) : null}
      {isRental && product.pickupDelivery ? (
        <p>
          <span className="font-medium text-primary">Pickup / delivery: </span>
          {PICKUP_DELIVERY_LABELS[product.pickupDelivery]}
        </p>
      ) : null}
      {isRental && product.stock != null ? (
        <p>
          <span className="font-medium text-primary">Units available: </span>
          {product.stock}
        </p>
      ) : null}
      {!hidePrice ? (
        <p className="font-heading text-2xl font-semibold tabular-nums text-primary">
          {priceLabel}
        </p>
      ) : null}
      {isRental && product.depositAmount != null && product.depositAmount > 0 ? (
        <p className="text-muted-foreground">
          Deposit £{product.depositAmount} (confirm with provider)
        </p>
      ) : null}
    </div>
  );
}

export function ServiceRentalBookingBlock({ product }: { product: Product }) {
  const isService = isServiceListing(product);
  const isRental = isRentalListing(product);
  if (!isService && !isRental) return null;

  const bookingNote =
    product.bookingNote?.trim() ||
    (isRental
      ? "Rental — partner confirms dates."
      : DEFAULT_BOOKING_NOTE);
  const bookingUrl = product.bookingUrl?.trim();
  const safeBookingUrl =
    bookingUrl && isValidHttpUrl(bookingUrl) ? bookingUrl : null;
  const contactEmail = product.contactEmail?.trim();

  return (
    <div className="space-y-3 rounded-2xl border border-border/70 bg-secondary/30 p-4">
      <div className="flex items-center gap-2 text-primary">
        <CalendarClock className="size-4 shrink-0" />
        <h3 className="font-heading text-base font-semibold">
          {isRental ? "Hire" : "Booking"}
        </h3>
      </div>

      {isService ? (
        <ServiceTimeRequestButton
          serviceTitle={product.name}
          listingId={product.id}
          shopUid={product.sellerUid || product.sellerId || ""}
          shopName={product.providerName || ""}
        />
      ) : (
        <>
          {safeBookingUrl ? (
            <Button
              className="min-h-11 w-full gap-2"
              nativeButton={false}
              render={
                <a
                  href={safeBookingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
            >
              Request to rent
              <ExternalLink className="size-3.5 opacity-80" />
            </Button>
          ) : null}
          <p className="text-sm leading-relaxed text-muted-foreground">
            {bookingNote}
          </p>
        </>
      )}

      {!isService && contactEmail ? (
        <a
          href={`mailto:${encodeURIComponent(contactEmail)}?subject=${encodeURIComponent(
            `Book: ${product.name}`
          )}`}
          className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary underline-offset-2 hover:underline"
        >
          <Mail className="size-4" />
          Email to book
        </a>
      ) : null}

      {(product.whatsIncluded || product.whatsNotIncluded) && (
        <div className="grid gap-3 border-t border-border/60 pt-3 text-sm sm:grid-cols-2">
          {product.whatsIncluded ? (
            <div>
              <p className="font-medium text-primary">What&apos;s included</p>
              <p className="mt-1 whitespace-pre-wrap text-muted-foreground">
                {product.whatsIncluded}
              </p>
            </div>
          ) : null}
          {product.whatsNotIncluded ? (
            <div>
              <p className="font-medium text-primary">What&apos;s not included</p>
              <p className="mt-1 whitespace-pre-wrap text-muted-foreground">
                {product.whatsNotIncluded}
              </p>
            </div>
          ) : null}
        </div>
      )}

      <p className="border-t border-border/60 pt-3 text-xs leading-relaxed text-muted-foreground">
        {BOOKING_AVAILABILITY_DISCLAIMER}
      </p>
    </div>
  );
}
