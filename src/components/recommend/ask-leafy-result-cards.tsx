"use client";

import { Leaf, ShoppingBag } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

import { isRenderableProductImageUrl } from "@/components/marketplace/marketplace-product-image";
import { Button } from "@/components/ui/button";
import type { ProductRecommendation } from "@/lib/recommendation-agent";
import type { Product } from "@/types";

export function productDetailsHref(product: Product): string {
  return `/marketplace?product=${encodeURIComponent(product.id)}`;
}

function formatEcoBadge(score: number | null | undefined): string {
  if (typeof score === "number" && Number.isFinite(score)) {
    return `Eco ${Math.round(score)}`;
  }
  return "Eco —";
}

function formatMatchBadge(score: number | null | undefined): string {
  if (typeof score === "number" && Number.isFinite(score)) {
    return `${Math.round(score)}% match`;
  }
  return "—% match";
}

function ResultCardImage({
  imageUrl,
  name,
}: {
  imageUrl?: string | null;
  name: string;
}) {
  const src = isRenderableProductImageUrl(imageUrl) ? imageUrl!.trim() : null;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const showImage = Boolean(src) && !failed;

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden bg-primary/5">
      {showImage ? (
        src!.startsWith("data:") ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src!} alt={name} className="size-full object-cover" />
        ) : (
          <Image
            src={src!}
            alt={name}
            fill
            className="object-cover"
            sizes="(max-width: 640px) 100vw, 320px"
            unoptimized={src!.startsWith("https://")}
            onError={() => setFailed(true)}
          />
        )
      ) : (
        <div className="flex size-full items-center justify-center">
          <Leaf className="size-12 text-primary sm:size-14" aria-hidden />
        </div>
      )}
    </div>
  );
}

export function AskLeafyResultCards({
  picks,
  addedId,
  onAdd,
  heading = "Here are some matches",
  photoPreviewUrl,
  photoPreviewAlt = "Your uploaded photo",
}: {
  picks: ProductRecommendation[];
  addedId: string | null;
  onAdd: (product: Product) => void;
  heading?: string;
  photoPreviewUrl?: string | null;
  photoPreviewAlt?: string;
}) {
  if (picks.length === 0) return null;

  return (
    <section className="space-y-4" aria-labelledby="ask-leafy-matches-heading">
      {photoPreviewUrl ? (
        <div className="flex items-center gap-3.5 rounded-2xl border border-emerald-200/80 bg-white/90 px-3.5 py-3 sm:gap-4 sm:px-4 sm:py-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photoPreviewUrl}
            alt={photoPreviewAlt}
            className="size-16 shrink-0 rounded-xl object-cover ring-1 ring-emerald-200/80 sm:size-[4.5rem]"
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800/70">
              Your photo
            </p>
            <p className="mt-0.5 text-sm leading-snug text-muted-foreground">
              Matches below are based on this upload.
            </p>
          </div>
        </div>
      ) : null}

      <div>
        <h2
          id="ask-leafy-matches-heading"
          className="font-heading text-xl font-semibold text-primary sm:text-2xl"
        >
          {heading}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Product image, price, eco score, and why Leafy thinks it fits.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-4">
        {picks.map((pick, i) => (
          <article
            key={pick.product.id}
            className="flex h-full flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm"
            style={{ animationDelay: `${i * 60}ms` }}
          >
            <div className="relative">
              <ResultCardImage
                imageUrl={pick.product.imageUrl}
                name={pick.product.name}
              />
              <div className="absolute top-2.5 left-2.5 right-2.5 flex flex-wrap gap-1.5">
                <span
                  className="inline-flex min-h-8 items-center rounded-full bg-cream/95 px-2.5 text-xs font-semibold tabular-nums text-emerald-950 shadow-sm ring-1 ring-emerald-900/10 sm:text-[0.8125rem]"
                  title="Eco / sustainability score"
                >
                  {formatEcoBadge(pick.product.sustainabilityScore)}
                </span>
                <span
                  className="inline-flex min-h-8 items-center rounded-full bg-emerald-800/95 px-2.5 text-xs font-semibold tabular-nums text-cream shadow-sm sm:text-[0.8125rem]"
                  title="Match percentage"
                >
                  {formatMatchBadge(pick.score)}
                </span>
              </div>
            </div>

            <div className="flex flex-1 flex-col gap-3 p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-heading text-lg font-semibold leading-snug text-primary sm:text-xl">
                  {pick.product.name}
                </h3>
                <p className="shrink-0 font-heading text-xl font-semibold tabular-nums text-primary">
                  £{pick.product.price.toFixed(2)}
                </p>
              </div>

              <p className="line-clamp-3 text-sm leading-relaxed text-emerald-950/90">
                {pick.reason}
              </p>

              <div className="mt-auto flex flex-col gap-2.5 pt-1 sm:flex-row sm:gap-2">
                <Button
                  variant="outline"
                  className="min-h-11 w-full flex-none sm:flex-1"
                  nativeButton={false}
                  render={
                    <Link href={productDetailsHref(pick.product)} />
                  }
                >
                  View details
                </Button>
                <Button
                  className="min-h-11 w-full flex-none gap-1.5 sm:flex-1"
                  onClick={() => onAdd(pick.product)}
                >
                  <ShoppingBag className="size-3.5" />
                  {addedId === pick.product.id ? "Added!" : "Add to cart"}
                </Button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
