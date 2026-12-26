"use client";

import { Leaf } from "lucide-react";
import Image from "next/image";
import { useEffect, useState } from "react";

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

/**
 * Marketplace card / detail image: https (or local) imageUrl, leaf placeholder on miss/error.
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
  const src = isRenderableProductImageUrl(imageUrl) ? imageUrl!.trim() : null;
  const dataUrl = Boolean(src?.startsWith("data:"));
  const photo = isRemotePhoto(src);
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

  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden",
        box,
        service ? "bg-sky-100" : "bg-primary/5",
        className
      )}
    >
      {showImage ? (
        dataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src!}
            alt={name}
            className={photo ? "size-full object-contain p-1" : "size-full object-cover"}
            onLoad={(e) => rejectTinyImage(e.currentTarget)}
            onError={() => setFailed(true)}
          />
        ) : (
          <Image
            src={src!}
            alt={name}
            fill
            className={photo ? "object-contain p-1" : "object-cover"}
            sizes={size === "detail" ? "112px" : "96px"}
            unoptimized={src!.startsWith("https://")}
            onLoad={(e) => rejectTinyImage(e.currentTarget)}
            onError={() => setFailed(true)}
          />
        )
      ) : (
        <Leaf
          className={cn(
            size === "detail" ? "size-8 sm:size-9" : "size-7 sm:size-8",
            service ? "text-sky-800" : "text-primary"
          )}
        />
      )}
    </div>
  );
}
