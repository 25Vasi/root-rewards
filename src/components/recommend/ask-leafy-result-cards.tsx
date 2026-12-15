"use client";

import { Leaf, ShoppingBag, Sparkles } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { EcoEmptyPanel } from "@/components/ui/eco-empty-panel";
import {
  formatEcoBadge,
  formatMatchBadge,
} from "@/lib/ask-leafy-badges";
import {
  resolveAskLeafyCardImageUrl,
} from "@/lib/vision/catalog-match";
import type { ProductRecommendation } from "@/lib/recommendation-agent";
import type { Product } from "@/types";

export function productDetailsHref(product: Product): string {
  return `/marketplace?product=${encodeURIComponent(product.id)}`;
}

export { formatEcoBadge, formatMatchBadge };

/** Fixed-size badge chrome so every card lines up the same. */
const BADGE_CLASS =
  "inline-flex h-8 min-w-[5.5rem] items-center justify-center rounded-full px-2.5 text-xs font-bold tabular-nums tracking-tight shadow-sm sm:h-9 sm:min-w-[6.25rem] sm:text-sm";

function ResultCardImage({
  imageUrl,
  productId,
  name,
  priority = false,
}: {
  imageUrl?: string | null;
  productId?: string | null;
  name: string;
  priority?: boolean;
}) {
  const src = resolveAskLeafyCardImageUrl(productId, imageUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const showImage = Boolean(src) && !failed;
  const isDataUrl = Boolean(src?.startsWith("data:"));
  const isSvg = Boolean(src && /\.svg(?:$|\?)/i.test(src));
  const isRemoteHttps = Boolean(src?.startsWith("https://"));

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden bg-primary/5">
      {showImage ? (
        isDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src!} alt={name} className="size-full object-cover" />
        ) : (
          <Image
            src={src!}
            alt={name}
            fill
            className="object-cover"
            sizes="(max-width: 640px) 100vw, 320px"
            // Local SVGs + remote https must not go through the optimizer
            // (SVG blocked by default; remote hosts need remotePatterns otherwise).
            unoptimized={isRemoteHttps || isSvg}
            priority={priority}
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

/** How many top shared-link cards get Gift this guidance. */
export const ASK_LEAFY_GIFT_GUIDANCE_TOP = 3;

export function AskLeafyResultCards({
  picks,
  addedId,
  onAdd,
  heading = "Here are some matches",
  photoPreviewUrl,
  photoPreviewAlt = "Your uploaded photo",
  /** Shared-link recipients: badge + gift CTA on top matches only */
  showGiftGuidance = false,
}: {
  picks: ProductRecommendation[];
  addedId: string | null;
  onAdd: (product: Product) => void;
  heading?: string;
  photoPreviewUrl?: string | null;
  photoPreviewAlt?: string;
  showGiftGuidance?: boolean;
}) {
  return (
    <section className="space-y-2.5 sm:space-y-4" aria-labelledby="ask-leafy-matches-heading">
      {photoPreviewUrl ? (
        <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-200/80 bg-white/90 px-2.5 py-2 sm:gap-4 sm:px-4 sm:py-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photoPreviewUrl}
            alt={photoPreviewAlt}
            className="size-12 shrink-0 rounded-xl object-cover ring-1 ring-emerald-200/80 sm:size-[4.5rem]"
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
          className="font-heading text-lg font-semibold text-primary sm:text-2xl"
        >
          {heading}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Product image, price, eco score, and why Leafy thinks it fits.
        </p>
      </div>

      {picks.length === 0 ? (
        <EcoEmptyPanel
          icon={Sparkles}
          title="No twin this time"
          description="Leafy couldn’t match that to the catalog. Try another photo, or rephrase your question — a clearer shot or a few more details usually helps."
          className="py-6 sm:py-9"
          primaryAction={{ href: "#ask-leafy-ask", label: "Try again" }}
        />
      ) : null}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4">
        {picks.map((pick, i) => {
          const giftThis =
            showGiftGuidance && i < ASK_LEAFY_GIFT_GUIDANCE_TOP;
          const addLabel =
            addedId === pick.product.id
              ? "Added!"
              : giftThis
                ? "Add to cart - gift this"
                : "Add to cart";

          return (
            <article
              key={pick.product.id}
              className="flex h-full flex-col overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm"
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <div className="relative">
                <ResultCardImage
                  productId={pick.product.id}
                  imageUrl={pick.product.imageUrl}
                  name={pick.product.name}
                  priority={i < 2}
                />
                <div className="absolute top-2 left-2 right-2 flex flex-wrap items-start gap-1.5 sm:top-2.5 sm:left-2.5 sm:right-2.5">
                  <span
                    className={`${BADGE_CLASS} bg-cream/95 text-emerald-950 ring-1 ring-emerald-900/15`}
                    title="Eco / sustainability score"
                  >
                    {formatEcoBadge(pick.product.sustainabilityScore)}
                  </span>
                  <span
                    className={`${BADGE_CLASS} bg-emerald-800 text-cream`}
                    title="Match percentage"
                  >
                    {formatMatchBadge(pick.score)}
                  </span>
                  {giftThis ? (
                    <span
                      className="inline-flex h-8 items-center rounded-full bg-amber-50/95 px-2.5 text-xs font-bold tracking-tight text-emerald-950 ring-1 ring-emerald-900/12 sm:h-9 sm:px-3 sm:text-sm"
                      title="Gift this match"
                    >
                      Gift this
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-1 flex-col gap-2 p-3 sm:gap-3 sm:p-5">
                <div className="flex items-start justify-between gap-2.5 sm:gap-3">
                  <h3 className="font-heading text-base font-semibold leading-snug text-primary sm:text-xl">
                    {pick.product.name}
                  </h3>
                  <p className="shrink-0 font-heading text-lg font-semibold tabular-nums text-primary sm:text-xl">
                    £{pick.product.price.toFixed(2)}
                  </p>
                </div>

                <p className="line-clamp-3 text-sm leading-relaxed text-emerald-950/90">
                  {pick.reason}
                </p>

                <div className="mt-auto flex flex-col gap-1.5 pt-0.5 sm:flex-row sm:gap-2 sm:pt-1">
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
                    aria-label={
                      giftThis
                        ? `Add ${pick.product.name} to cart to gift this`
                        : undefined
                    }
                  >
                    <ShoppingBag className="size-3.5 shrink-0" />
                    <span className="text-pretty">{addLabel}</span>
                  </Button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
