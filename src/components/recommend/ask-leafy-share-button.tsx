"use client";

import { Check, Share2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  buildAskLeafyShareText,
  buildAskLeafyShareUrl,
} from "@/lib/ask-leafy-share";

export function AskLeafyShareButton({
  question,
  matchCount,
  className,
}: {
  question?: string | null;
  matchCount?: number;
  className?: string;
}) {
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
    });
    const text = buildAskLeafyShareText({ question, matchCount });
    const title = "Ask Leafy · Forest Buddies";

    try {
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function"
      ) {
        await navigator.share({ title, text, url });
        setStatus("shared");
        window.setTimeout(() => setStatus("idle"), 2000);
        return;
      }
    } catch (err) {
      // User cancel — stay idle; other errors fall through to clipboard
      if (
        err instanceof DOMException &&
        (err.name === "AbortError" || err.name === "NotAllowedError")
      ) {
        return;
      }
    }

    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      setStatus("copied");
      window.setTimeout(() => setStatus("idle"), 2200);
    } catch {
      // Last resort: select via prompt is too intrusive; keep idle
      setStatus("idle");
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
