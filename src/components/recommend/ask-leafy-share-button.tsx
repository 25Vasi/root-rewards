"use client";

import { Check, Share2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useAppToast } from "@/components/ui/app-toast";
import {
  buildAskLeafyShareText,
  buildAskLeafyShareUrl,
  describeShareResult,
  shareOrCopy,
  type AskLeafyShareMatchInput,
} from "@/lib/ask-leafy-share";

export function AskLeafyShareButton({
  question,
  matchCount,
  summary,
  productIds,
  productNames,
  categoryHint,
  labels,
  cityId,
  maxMiles,
  kind = "vision",
  className,
}: AskLeafyShareMatchInput & {
  className?: string;
}) {
  const { showSuccess } = useAppToast();
  const [status, setStatus] = useState<"idle" | "copied" | "shared">("idle");

  async function share() {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    const pathname =
      typeof window !== "undefined" ? window.location.pathname : "/recommend";
    const url = buildAskLeafyShareUrl({
      origin,
      pathname,
      question,
      summary,
      productIds,
      categoryHint,
      labels,
      cityId,
      maxMiles,
      kind,
    });
    const text = buildAskLeafyShareText({
      question,
      matchCount,
      summary,
      productNames,
    });
    const title = "Ask Leafy · Forest Buddies";

    const result = await shareOrCopy({ title, text, url });
    const feedback = describeShareResult(result, "match");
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
        : "Share this match";

  return (
    <div className={className}>
      <Button
        type="button"
        variant="outline"
        className="min-h-11 gap-2 rounded-2xl border-emerald-300/90 bg-white/90 text-sm font-semibold text-emerald-950"
        onClick={() => void share()}
        aria-live="polite"
      >
        {status === "copied" || status === "shared" ? (
          <Check className="size-4 text-emerald-800" aria-hidden />
        ) : (
          <Share2 className="size-4" aria-hidden />
        )}
        {label}
      </Button>
    </div>
  );
}
