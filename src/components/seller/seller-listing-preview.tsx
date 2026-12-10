"use client";

import { Leaf } from "lucide-react";

import { MarketplaceProductImage } from "@/components/marketplace/marketplace-product-image";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { listingTypeLabel } from "@/lib/listing-categories";
import type { ListingType } from "@/types";

export type SellerListingPreviewProps = {
  listingType: ListingType;
  name: string;
  subtitle?: string;
  description: string;
  category: string;
  price: string;
  ecoScore: string;
  imageUrl?: string;
  materials?: string;
  madeIn?: string;
  vehicleMake?: string;
  vehicleModel?: string;
  oemNote?: string;
};

/**
 * Compact Marketplace-style card preview for the Seller Hub listing form.
 */
export function SellerListingPreview({
  listingType,
  name,
  subtitle,
  description,
  category,
  price,
  ecoScore,
  imageUrl,
  materials,
  madeIn,
  vehicleMake,
  vehicleModel,
  oemNote,
}: SellerListingPreviewProps) {
  const title = name.trim() || "Your listing title";
  const blurb =
    description.trim() ||
    subtitle?.trim() ||
    "Description will show here as shoppers see it.";
  const priceNum = Number(price);
  const priceLabel = Number.isFinite(priceNum) && price.trim()
    ? `£${priceNum.toFixed(2)}`
    : "£—";
  const eco = Math.min(100, Math.max(0, Number(ecoScore) || 0));
  const isServiceOrHire =
    listingType === "service" || listingType === "rental";

  const materialChip = materials?.trim();
  const originChip = madeIn?.trim();
  const fitment = [vehicleMake?.trim(), vehicleModel?.trim()]
    .filter(Boolean)
    .join(" ");
  const oemChip = oemNote?.trim();

  const detailChips = [
    materialChip
      ? {
          key: "materials",
          label:
            materialChip.length > 28
              ? `${materialChip.slice(0, 26)}…`
              : materialChip,
        }
      : null,
    originChip ? { key: "origin", label: originChip } : null,
    fitment ? { key: "fitment", label: fitment } : null,
    oemChip
      ? {
          key: "oem",
          label: oemChip.length > 22 ? `OEM ${oemChip.slice(0, 18)}…` : `OEM ${oemChip}`,
        }
      : null,
  ].filter(Boolean) as { key: string; label: string }[];

  return (
    <div className="sm:col-span-2">
      <p className="mb-2 text-sm font-medium text-foreground">
        Live preview
        <span className="font-normal text-foreground/70">
          {" "}
          — Marketplace card
        </span>
      </p>
      <Card className="mx-auto max-w-sm border-border/80 shadow-sm">
        <CardHeader className="px-4 pt-5 sm:px-6">
          <MarketplaceProductImage
            imageUrl={imageUrl}
            name={title}
            service={isServiceOrHire}
          />
          <CardTitle className="font-heading text-lg leading-tight sm:text-xl">
            {title}
          </CardTitle>
          <CardDescription className="line-clamp-2">{blurb}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 px-4 pb-5 sm:px-6">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <Badge variant="outline">{category || "Category"}</Badge>
            <Badge
              variant="secondary"
              className={
                isServiceOrHire ? "bg-sky-100 text-sky-900" : "text-xs"
              }
            >
              {listingTypeLabel(listingType)}
            </Badge>
            {!isServiceOrHire ? (
              <Badge
                className={
                  eco >= 90
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-gold/15 text-primary"
                }
              >
                {eco}% eco
              </Badge>
            ) : null}
          </div>
          {detailChips.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {detailChips.slice(0, 3).map((chip) => (
                <Badge
                  key={chip.key}
                  variant="outline"
                  className="max-w-full truncate text-[11px] font-normal text-muted-foreground"
                >
                  {chip.label}
                </Badge>
              ))}
            </div>
          ) : null}
          <div className="mt-1 flex items-center justify-between gap-2">
            <p className="font-heading text-lg font-semibold text-primary">
              {priceLabel}
            </p>
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Leaf className="size-3.5 text-primary" />
              Preview only
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
