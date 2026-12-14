"use client";

import { Check, Share2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useAppToast } from "@/components/ui/app-toast";
import {
  buildAskLeafyShareUrl,
  buildStoreSharePayload,
  describeShareResult,
  shareOrCopy,
} from "@/lib/ask-leafy-share";
import type { NearbyStore } from "@/lib/local-commerce";
import { cn } from "@/lib/utils";

export function StoreShareButton({
  store,
  askLeafyShare,
  compact = false,
  className,
}: {
  store: Pick<
    NearbyStore,
    "name" | "address" | "city" | "directionsUrl" | "mapsUrl"
  >;
  /** Optional Ask Leafy deep-link context (no photo). */
  askLeafyShare?: {
    productIds?: string[];
    productNames?: string[];
    summary?: string | null;
    labels?: string[];
    categoryHint?: string | null;
    cityId?: string | null;
    maxMiles?: number | null;
    question?: string | null;
  } | null;
  compact?: boolean;
  className?: string;
}) {
  const { showSuccess } = useAppToast();
  const [status, setStatus] = useState<"idle" | "copied" | "shared">("idle");

  async function share() {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const askLeafyUrl = askLeafyShare
      ? buildAskLeafyShareUrl({
          origin,
          pathname: "/recommend",
          kind: "vision",
          ...askLeafyShare,
        })
      : null;
    const payload = buildStoreSharePayload({ store, askLeafyUrl });
    const result = await shareOrCopy(payload);
    const feedback = describeShareResult(result, "store");
    if (feedback) {
      showSuccess(feedback.title, feedback.description, {
        tone: feedback.tone,
      });
    }

    if (result === "shared") {
      setStatus("shared");
      window.setTimeout(() => setStatus("idle"), 2000);
    } else if (result === "copied") {
      setStatus("copied");
      window.setTimeout(() => setStatus("idle"), 2200);
    }
  }

  const label =
    status === "copied"
      ? "Link copied"
      : status === "shared"
        ? "Shared"
        : compact
          ? "Share"
          : "Share store";

  return (
    <Button
      type="button"
      size="sm"
      variant={compact ? "ghost" : "outline"}
      className={cn(
        "gap-1.5",
        compact ? "shrink-0" : "min-h-9",
        className
      )}
      onClick={() => void share()}
      aria-live="polite"
      aria-label={`Share ${store.name}`}
    >
      {status === "copied" || status === "shared" ? (
        <Check className="size-3.5 text-emerald-800" aria-hidden />
      ) : (
        <Share2 className="size-3.5" aria-hidden />
      )}
      {label}
    </Button>
  );
}
