"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

import { PRODUCT_PLACEHOLDER_IMAGE } from "@/lib/amazon-catalog-display";
import { cn } from "@/lib/utils";

/** True for local public paths or direct https image URLs (e.g. m.media-amazon.com). */
export function isRenderableProductImageUrl(
  url: string | null | undefined
): boolean {
  const s = String(url ?? "").trim();
  if (!s) return false;
  if (s.startsWith("data:image/")) return true;
  if (s.startsWith("/") && !s.startsWith("//")) return true;
  try {
    const u = new URL(s);
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

function isRemotePhoto(url: string | null): boolean {
  return Boolean(url && /^https:\/\//i.test(url));
}

function isSeedPaperCatalogArt(
  url: string | null,
  name: string
): boolean {
  return (
    url === "/eco-cards.svg" && /seed paper|greeting cards/i.test(name)
  );
}

function needsNeutralPlaceholder(
  url: string | null,
  name: string
): boolean {
  if (!url) return true;
  if (url === PRODUCT_PLACEHOLDER_IMAGE) return true;
  // Older Amazon rows stored the seed-card illustration as a missing-photo stand-in.
  if (url === "/eco-cards.svg" && !isSeedPaperCatalogArt(url, name)) return true;
  return false;
}

/**
 * Marketplace card / detail image: https (or local) imageUrl, neutral
 * placeholder art when the listing has no usable photo.
 */
export function MarketplaceProductImage({
  imageUrl,
  name,
  className,
  size = "card",
  service = false,
}: {
  imageUrl?: string | null;
  name: string;
  className?: string;
  size?: "card" | "detail";
  service?: boolean;
}) {
  const rawSrc = isRenderableProductImageUrl(imageUrl) ? imageUrl!.trim() : null;
  const src = needsNeutralPlaceholder(rawSrc, name)
    ? PRODUCT_PLACEHOLDER_IMAGE
    : rawSrc;
  const dataUrl = Boolean(src?.startsWith("data:"));
  const photo = isRemotePhoto(src);
  const placeholder = src === PRODUCT_PLACEHOLDER_IMAGE;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  function rejectTinyImage(img: HTMLImageElement | null) {
    if (!img || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;
    // Amazon returns a 1×1 GIF when the ASIN has no product photo.
    if (img.naturalWidth < 16 || img.naturalHeight < 16) {
      setFailed(true);
      return;
    }
    // Sponsored 320×45 strips are not product photos.
    const ratio = img.naturalWidth / img.naturalHeight;
    if (ratio >= 2.8 || ratio <= 1 / 2.8) {
      setFailed(true);
    }
  }

  const box =
    size === "detail"
      ? photo
        ? "h-24 w-24 sm:h-28 sm:w-28 rounded-2xl"
        : "size-16 sm:size-20 rounded-2xl"
      : "mb-3 size-20 sm:mb-4 sm:size-24 rounded-2xl";

  const showImage = Boolean(src) && !failed;
  const displaySrc = showImage ? src! : PRODUCT_PLACEHOLDER_IMAGE;
  const displayPlaceholder = !showImage || placeholder;

  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden",
        box,
        displayPlaceholder
          ? "bg-[#f4f1ea]"
          : service
            ? "bg-sky-100"
            : "bg-primary/5",
        className
      )}
    >
      {dataUrl && showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={displaySrc}
          alt={name}
          className={photo ? "size-full object-contain p-1" : "size-full object-cover"}
          onLoad={(e) => rejectTinyImage(e.currentTarget)}
          onError={() => setFailed(true)}
        />
      ) : (
        <Image
          src={displaySrc}
          alt={displayPlaceholder ? `${name} placeholder` : name}
          fill
          className={
            displayPlaceholder
              ? "object-cover"
              : photo
                ? "object-contain p-1"
                : "object-cover"
          }
          sizes={size === "detail" ? "112px" : "96px"}
          unoptimized={displaySrc.startsWith("https://")}
          onLoad={(e) => {
            if (!displayPlaceholder) rejectTinyImage(e.currentTarget);
          }}
          onError={() => setFailed(true)}
        />
      )}
      {displayPlaceholder ? (
        <span className="sr-only">No product photo available</span>
      ) : null}
    </div>
  );
}
