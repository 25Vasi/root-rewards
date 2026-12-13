"use client";

import { Leaf, Loader2 } from "lucide-react";

export const VISION_PROGRESS_STAGES = [
  "Uploading…",
  "Analysing photo…",
  "Finding matches…",
] as const;

export type VisionProgressStage = (typeof VISION_PROGRESS_STAGES)[number];

export function AskLeafyMatchSkeletonCards({ count = 4 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-1 gap-4 sm:grid-cols-2"
      aria-hidden
    >
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="overflow-hidden rounded-2xl border border-border/60 bg-card/80"
        >
          <div className="aspect-[4/3] w-full animate-pulse bg-emerald-100/70 motion-reduce:animate-none" />
          <div className="space-y-2.5 p-4">
            <div className="h-5 w-[75%] animate-pulse rounded-md bg-emerald-100/80 motion-reduce:animate-none" />
            <div className="h-4 w-[33%] animate-pulse rounded-md bg-emerald-100/60 motion-reduce:animate-none" />
            <div className="h-12 w-full animate-pulse rounded-md bg-emerald-50 motion-reduce:animate-none" />
            <div className="flex gap-2 pt-1">
              <div className="h-11 flex-1 animate-pulse rounded-xl bg-emerald-100/50 motion-reduce:animate-none" />
              <div className="h-11 flex-1 animate-pulse rounded-xl bg-emerald-100/50 motion-reduce:animate-none" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function AskLeafyLoadingPanel({
  mode,
  progressLabel,
  visionEngine,
}: {
  mode: "text" | "vision";
  progressLabel?: string | null;
  visionEngine?: "unknown" | "grok" | "mock";
}) {
  const title =
    mode === "vision"
      ? "Leafy is peering through the leaves…"
      : "Scanning the canopy…";
  const subtitle =
    mode === "vision"
      ? progressLabel
        ? progressLabel
        : visionEngine === "grok"
          ? "Grok Vision → eco twins from the marketplace"
          : "Matching shapes & vibes to Forest Buddies® finds"
      : "Matching budget, occasion, and eco scores";

  return (
    <div
      className="min-h-[22rem] scroll-mt-24 rounded-2xl border border-dashed border-emerald-300 bg-emerald-50/50 px-4 py-5 sm:min-h-[24rem] sm:px-5 sm:py-6"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-atomic="true"
    >
      <div className="text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-cream/90 shadow-sm ring-1 ring-emerald-200/80">
          <Leaf
            className="size-7 animate-fb-float text-primary motion-reduce:animate-none"
            aria-hidden
          />
        </div>
        <p className="font-heading mt-3 text-lg font-semibold text-primary">
          {title}
        </p>
        <p className="mt-1 inline-flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <Loader2
            className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none"
            aria-hidden
          />
          <span>{subtitle}</span>
        </p>
      </div>
      {mode === "vision" ? (
        <div className="mt-5">
          <AskLeafyMatchSkeletonCards count={4} />
        </div>
      ) : (
        <div className="mx-auto mt-6 max-w-md space-y-2" aria-hidden>
          <div className="h-3 w-full animate-pulse rounded-full bg-emerald-100/80 motion-reduce:animate-none" />
          <div className="h-3 w-[83%] animate-pulse rounded-full bg-emerald-100/60 motion-reduce:animate-none" />
          <div className="h-3 w-[66%] animate-pulse rounded-full bg-emerald-100/50 motion-reduce:animate-none" />
        </div>
      )}
    </div>
  );
}
