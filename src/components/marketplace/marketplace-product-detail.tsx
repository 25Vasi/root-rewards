"use client";

import { Leaf, X } from "lucide-react";
import { useEffect } from "react";

import { MarketplaceBrandBadge } from "@/components/brand/brand-mark";
import { MarketplaceProductImage } from "@/components/marketplace/marketplace-product-image";
import {
  ServiceRentalBookingBlock,
  ServiceRentalMeta,
} from "@/components/marketplace/service-rental-booking";
import { ProductDetailsPanel } from "@/components/product/product-details-panel";
import { ProductPartnerLinks } from "@/components/product/product-partner-links";
import { ProductReviews } from "@/components/product/product-reviews";
import { TrustBadges } from "@/components/trust/trust-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isAffiliateProduct } from "@/lib/commerce-type";
import { PublicHireTerms } from "@/components/hire/hire-listing-terms";
import { isLeaValleyHireListing } from "@/lib/lea-valley-guest";
import { isStudioOrganicTee, STUDIO_TEE_ECO } from "@/lib/studio-listing";
import {
  canAddProductToCart,
  formatListingPrice,
  isRentalListing,
  isServiceListing,
  listingTypeLabel,
} from "@/lib/listing-categories";
import {
  AMAZON_SEE_PRICE_LABEL,
  formatCatalogPrice,
  polishAmazonCatalogProduct,
} from "@/lib/amazon-catalog-display";
import type { Product } from "@/types";

export function MarketplaceProductDetail({
  product: incomingProduct,
  onClose,
  onAdd,
  addedLabel,
  addLabel,
}: {
  product: Product;
  onClose: () => void;
  onAdd: () => void;
  addedLabel?: string;
  addLabel?: string;
}) {
  const product = polishAmazonCatalogProduct(incomingProduct);
  const isService = isServiceListing(product);
  const isRental = isRentalListing(product);
  const isAffiliate = isAffiliateProduct(product);
  const studioTee = isStudioOrganicTee(product);
  const showAsAffiliate = isAffiliate && !studioTee;
  const showAddToCart = studioTee || canAddProductToCart(product);
  const isBookable = isService || isRental;
  const isLeaValleyHire = isLeaValleyHireListing(product);
  const ecoScore =
    studioTee && product.sustainabilityScore <= 0
      ? STUDIO_TEE_ECO
      : product.sustainabilityScore;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const detailEyebrow = isService
    ? "Service details"
    : isRental
      ? "Rental details"
      : "Product details";

  const trustCopy = showAsAffiliate
    ? "Sold on Amazon via our Associates link — stock and fulfilment are handled by Amazon."
    : isRental
      ? "Rental — partner confirms dates. Availability is not live on Forest Buddies®."
      : isService
        ? "Request a time with the provider. Availability is not live on Forest Buddies®."
        : "Clear materials, care, and sizing help you order once — and keep returns low for you and the planet.";

  const ctaLabel = isLeaValleyHire
    ? addLabel && !addLabel.includes("£")
      ? addLabel
      : "Request to rent"
    : addLabel ??
      (isRental
        ? `Request to rent — ${formatListingPrice(product.price, product.priceNote)}`
        : `Add to cart — ${formatCatalogPrice(product)}`);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-forest/45 p-0 backdrop-blur-[6px] sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={product.name}
      onClick={onClose}
    >
      <div
        className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-border bg-cream shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border/60 bg-cream/95 px-4 py-3 backdrop-blur-md sm:px-6">
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <MarketplaceBrandBadge className="text-[10px]" />
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {detailEyebrow}
              </p>
            </div>
            <h2 className="font-heading truncate text-lg font-semibold text-primary sm:text-xl">
              {product.name}
            </h2>
          </div>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="Close"
            onClick={onClose}
          >
            <X className="size-5" />
          </Button>
        </div>

        <div className="space-y-5 p-4 sm:p-6">
          <div className="flex items-start gap-4">
            <MarketplaceProductImage
              imageUrl={product.imageUrl}
              name={product.name}
              size="detail"
              service={isBookable}
            />
            <div className="min-w-0 flex-1">
              {!isService ? (
                formatCatalogPrice(product) === AMAZON_SEE_PRICE_LABEL ? (
                  <p className="inline-flex items-center rounded-lg border border-primary/20 bg-primary/5 px-2.5 py-1.5 font-heading text-base font-medium text-primary sm:text-lg">
                    {AMAZON_SEE_PRICE_LABEL}
                  </p>
                ) : (
                  <p className="font-heading text-3xl font-semibold tabular-nums text-primary">
                    {formatCatalogPrice(product)}
                  </p>
                )
              ) : null}
              <div className="mt-2 flex flex-wrap gap-2">
                <Badge variant="outline">{product.category}</Badge>
                {showAsAffiliate ? (
                  <Badge className="bg-emerald-100 text-emerald-900">
                    Amazon affiliate
                  </Badge>
                ) : (
                  <Badge
                    variant="secondary"
                    className={
                      isBookable ? "bg-sky-100 text-sky-900" : undefined
                    }
                  >
                    {listingTypeLabel(product.listingType)}
                  </Badge>
                )}
                {!isBookable && (
                  <Badge
                    className={
                      ecoScore >= 90
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-gold/15 text-primary"
                    }
                  >
                    {ecoScore}% eco
                  </Badge>
                )}
              </div>
            </div>
          </div>

          {isBookable ? (
            <ServiceRentalMeta product={product} hidePrice={isLeaValleyHire} />
          ) : null}

          <p className="text-base leading-relaxed text-foreground/90">
            {product.description}
          </p>

          {!isBookable &&
            (product.vehicleMake ||
              product.vehicleModel ||
              product.vehicleYear ||
              product.oemNote) && (
              <div className="rounded-xl border border-border/70 bg-secondary/40 px-3.5 py-2.5 text-sm text-foreground/90">
                <p className="font-medium text-primary">Fitment</p>
                <p className="mt-1">
                  {[product.vehicleMake, product.vehicleModel, product.vehicleYear]
                    .filter(Boolean)
                    .join(" · ") || "See OEM note"}
                </p>
                {product.oemNote ? (
                  <p className="mt-1 text-muted-foreground">
                    OEM / note: {product.oemNote}
                  </p>
                ) : null}
              </div>
            )}

          {isBookable && !isLeaValleyHire ? (
            <ServiceRentalBookingBlock product={product} />
          ) : null}

          {isRental ? (
            <PublicHireTerms
              listingId={product.id}
              hireTerms={product.hireTerms}
              showFallback={isLeaValleyHire}
            />
          ) : null}

          {isRental || !isBookable ? (
            <p className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-900/90 sm:text-sm">
              {trustCopy}
            </p>
          ) : null}

          <TrustBadges variant="product" />

          {!isBookable && showAsAffiliate && (
            <ProductPartnerLinks product={product} />
          )}

          {!showAsAffiliate && (
            <ProductDetailsPanel
              details={product}
              category={product.category}
              fallbackSizeGuide={
                !isBookable && product.category === "Apparel"
              }
            />
          )}

          <ProductReviews
            productId={product.id}
            productName={product.name}
            listingType={isService ? "service" : "product"}
            hideDemoReviews={isLeaValleyHireListing(product)}
          />

          {showAddToCart && (
            <div className="sticky bottom-0 -mx-4 border-t border-border/60 bg-cream/95 px-4 py-3 backdrop-blur-md sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0">
              <Button
                size="lg"
                className="min-h-12 w-full gap-2 text-base"
                onClick={onAdd}
              >
                <Leaf className="size-4" />
                {ctaLabel}
              </Button>
              {isRental && !isLeaValleyHire ? (
                <p className="mt-2 text-center text-sm text-muted-foreground">
                  Rental — partner confirms dates.
                </p>
              ) : null}
              {addedLabel && (
                <p className="mt-2 text-center text-sm text-emerald-800">
                  {addedLabel}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
