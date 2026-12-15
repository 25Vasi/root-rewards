"use client";

import {
  ChevronDown,
  ExternalLink,
  Globe,
  MapPin,
  Navigation,
  Phone,
  Store,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { LocalFavouriteButton } from "@/components/local/local-favourite-button";
import { StoreShareButton } from "@/components/local/store-share-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  deriveStoreFilterBucket,
  formatDistance,
  formatStoreHoursHint,
  storePhoneHref,
  visitWebsiteUrl,
  type DistanceUnit,
  type LocationCountry,
  type NearbyStore,
} from "@/lib/local-commerce";
import { cn } from "@/lib/utils";

type AskLeafyShareContext = {
  productIds?: string[];
  summary?: string | null;
  labels?: string[];
  categoryHint?: string | null;
  cityId?: string | null;
  maxMiles?: number | null;
  question?: string | null;
};

type NearbyPlacesStoreCardProps = {
  store: NearbyStore;
  country: LocationCountry;
  unit?: DistanceUnit;
  /** Highlight as the closest / primary result */
  featured?: boolean;
  /** Compact row for “other nearby” lists */
  compact?: boolean;
  /** Eco ranking elevated this zero-waste / independent pick */
  zeroWastePick?: boolean;
  saved?: boolean;
  onToggleFavourite?: () => void;
  /** When set, show native share / copy for this store */
  askLeafyShare?: AskLeafyShareContext | null;
  className?: string;
};

/**
 * Shared store card for Ask Leafy nearest-store + Buy Local Places results.
 * Shows hours, phone, website, match reason, and Maps actions when present.
 */
export function NearbyPlacesStoreCard({
  store,
  country,
  unit,
  featured = false,
  compact = false,
  zeroWastePick = false,
  saved = false,
  onToggleFavourite,
  askLeafyShare = null,
  className,
}: NearbyPlacesStoreCardProps) {
  const [hoursOpen, setHoursOpen] = useState(false);
  const distance = formatDistance(store.distanceMi, unit ?? country);
  const websiteUrl = visitWebsiteUrl(store);
  const phoneHref = storePhoneHref(store.phoneNumber);
  const hoursLine = formatStoreHoursHint(store.weeklyHours, store.hoursHint);
  const bucket = deriveStoreFilterBucket(store);
  const bucketLabel =
    bucket === "zero-waste"
      ? "Zero-waste"
      : bucket === "markets"
        ? "Market"
        : store.source === "forest-buddies"
          ? "Local maker"
          : "Store";
  const favouriteLabel = saved
    ? `Remove ${store.name} from Buy Local favourites`
    : `Save ${store.name} to Buy Local favourites`;

  if (compact) {
    return (
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-white/80 px-2.5 py-2.5 sm:px-3.5 sm:py-3",
          zeroWastePick && "border-emerald-300/90 bg-emerald-50/50",
          className
        )}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium text-primary">{store.name}</p>
            <Badge variant="outline" className="text-[10px]">
              {store.source === "google" ? "Maps" : "FB"}
            </Badge>
            {zeroWastePick ? (
              <Badge className="bg-emerald-800 text-[10px] font-semibold text-cream">
                Zero-waste pick
              </Badge>
            ) : null}
            {saved ? (
              <Badge className="bg-rose-100 text-[10px] font-medium text-rose-800">
                Saved
              </Badge>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            {store.address ? `${store.address} · ` : ""}
            {store.city} ·{" "}
            <span className="font-medium text-emerald-900">{distance}</span>
            {store.rating != null ? ` · ${store.rating.toFixed(1)}★` : ""}
            {store.openNow === true
              ? " · Open now"
              : store.openNow === false
                ? " · Closed"
                : ""}
          </p>
          {store.matchReason ? (
            <p className="mt-1 text-xs text-emerald-900/85">{store.matchReason}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {onToggleFavourite ? (
            <LocalFavouriteButton
              saved={saved}
              onToggle={onToggleFavourite}
              label={favouriteLabel}
              className="size-9 sm:size-9"
            />
          ) : null}
          {askLeafyShare ? (
            <StoreShareButton
              store={store}
              askLeafyShare={askLeafyShare}
              compact
            />
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            className="gap-1 shrink-0"
            nativeButton={false}
            render={
              <a
                href={store.mapsUrl || store.directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
              />
            }
          >
            <ExternalLink className="size-3.5" />
            Maps
          </Button>
        </div>
      </div>
    );
  }

  return (
    <article
      className={cn(
        "rounded-2xl border border-primary/20 bg-white/90 p-3 shadow-sm sm:p-4",
        featured && "ring-1 ring-emerald-200/80",
        zeroWastePick && "border-emerald-400/80 bg-emerald-50/40 ring-1 ring-emerald-300/70",
        className
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2 sm:gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {featured ? (
              <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800/70">
                Closest match
              </p>
            ) : null}
            {zeroWastePick ? (
              <Badge className="bg-emerald-800 font-semibold text-cream">
                Zero-waste pick
              </Badge>
            ) : null}
            <Badge
              className={
                store.source === "google"
                  ? "bg-sky-100 text-sky-950"
                  : "bg-emerald-100 text-emerald-900"
              }
            >
              {store.source === "google" ? "Google Maps" : "Forest Buddies®"}
            </Badge>
            <Badge
              variant="outline"
              className="gap-1 border-emerald-200/90 bg-emerald-50/80 text-[11px] font-medium text-emerald-950"
            >
              <Store className="size-3" />
              {bucketLabel}
            </Badge>
            {saved ? (
              <Badge className="bg-rose-100 text-[11px] font-medium text-rose-800">
                Saved
              </Badge>
            ) : null}
          </div>
          <h3 className="font-heading mt-1 text-lg font-semibold text-primary sm:text-xl">
            {store.name}
          </h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground sm:mt-1">
            <span className="inline-flex items-center gap-1 font-medium text-emerald-900">
              <MapPin className="size-3.5" />
              {distance} away
            </span>
            <span>· {store.city}</span>
            {store.openNow === true && (
              <span className="font-medium text-emerald-800">· Open now</span>
            )}
            {store.openNow === false && <span>· Closed now</span>}
            {store.rating != null && (
              <span>· {store.rating.toFixed(1)}★</span>
            )}
          </p>
          {store.address ? (
            <p className="mt-1 text-xs text-muted-foreground">{store.address}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-start gap-1.5">
          <Badge className="bg-emerald-100 text-emerald-900 tabular-nums">
            {distance}
          </Badge>
          {onToggleFavourite ? (
            <LocalFavouriteButton
              saved={saved}
              onToggle={onToggleFavourite}
              label={favouriteLabel}
            />
          ) : null}
        </div>
      </div>

      {store.blurb ? (
        <p className="mt-2 text-sm text-muted-foreground">{store.blurb}</p>
      ) : null}

      {store.matchReason ? (
        <p className="mt-2 rounded-lg border border-sky-100 bg-sky-50/80 px-3 py-2 text-sm text-sky-950">
          {store.matchReason}
        </p>
      ) : null}

      <p className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50/70 px-3 py-2 text-sm text-emerald-950">
        {store.availabilityHint}
        {hoursLine ? ` · ${hoursLine}` : ""}
      </p>

      {store.weeklyHours && store.weeklyHours.length > 1 ? (
        <div className="mt-2">
          <button
            type="button"
            className="inline-flex min-h-10 items-center gap-1 text-xs font-medium text-emerald-900 underline-offset-2 hover:underline"
            aria-expanded={hoursOpen}
            onClick={() => setHoursOpen((v) => !v)}
          >
            Weekly hours
            <ChevronDown
              className={cn(
                "size-3.5 transition-transform",
                hoursOpen && "rotate-180"
              )}
            />
          </button>
          {hoursOpen ? (
            <ul className="mt-1.5 space-y-0.5 rounded-lg border border-border/60 bg-cream/60 px-3 py-2 text-xs text-muted-foreground">
              {store.weeklyHours.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {store.matchingProductNames.length > 0 ? (
        <ul className="mt-3 space-y-1.5">
          {store.matchingProductNames.slice(0, 3).map((name) => (
            <li
              key={name}
              className="rounded-lg border border-border/60 bg-cream/70 px-3 py-2 text-sm font-medium text-primary"
            >
              Matches: {name}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          size="sm"
          className="gap-1.5"
          nativeButton={false}
          render={
            <a
              href={store.directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
            />
          }
        >
          <Navigation className="size-3.5" />
          Directions
        </Button>
        {askLeafyShare ? (
          <StoreShareButton store={store} askLeafyShare={askLeafyShare} />
        ) : null}
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          nativeButton={false}
          render={
            <a
              href={store.mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
            />
          }
        >
          <ExternalLink className="size-3.5" />
          Open in Maps
        </Button>
        {phoneHref && store.phoneNumber ? (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            nativeButton={false}
            render={<a href={phoneHref} />}
          >
            <Phone className="size-3.5" />
            {store.phoneNumber}
          </Button>
        ) : null}
        {websiteUrl ? (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            nativeButton={false}
            render={
              <a
                href={websiteUrl}
                target="_blank"
                rel="noopener noreferrer"
              />
            }
          >
            <Globe className="size-3.5" />
            Website
          </Button>
        ) : null}
        {store.shopSlug ? (
          <Button
            size="sm"
            variant="outline"
            nativeButton={false}
            render={<Link href={`/shop/${store.shopSlug}`} />}
          >
            Visit shop
          </Button>
        ) : null}
      </div>
    </article>
  );
}
