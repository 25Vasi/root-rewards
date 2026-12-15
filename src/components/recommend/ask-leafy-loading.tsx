"use client";

import { Leaf, Loader2 } from "lucide-react";

export const VISION_PROGRESS_STAGES = [
  "Uploading…",
  "Analysing photo…",
  "Finding matches…",
] as const;

export type VisionProgressStage = (typeof VISION_PROGRESS_STAGES)[number];

/** Friendly Leafy lines paired with staged progress (vision). */
export const VISION_LEAFY_MESSAGES: Record<VisionProgressStage, string> = {
  "Uploading…": "Got it — tucking your photo into my satchel…",
  "Analysing photo…": "Hmm, let me study the shapes and materials…",
  "Finding matches…": "Almost there — picking eco twins from the marketplace…",
};

export function AskLeafyMatchSkeletonCards({ count = 4 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4"
      aria-hidden
    >
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="overflow-hidden rounded-2xl border border-border/60 bg-card/80"
        >
          <div className="aspect-[4/3] w-full animate-pulse bg-emerald-100/70 motion-reduce:animate-none" />
          <div className="space-y-2.5 p-3.5 sm:p-4">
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

  const leafyLine =
    mode === "vision" &&
    progressLabel &&
    progressLabel in VISION_LEAFY_MESSAGES
      ? VISION_LEAFY_MESSAGES[progressLabel as VisionProgressStage]
      : null;

  const subtitle =
    mode === "vision"
      ? leafyLine
        ? leafyLine
        : progressLabel
          ? progressLabel
          : visionEngine === "grok"
            ? "Grok Vision → eco twins from the marketplace"
            : "Matching shapes & vibes to Forest Buddies® finds"
      : "Matching budget, occasion, and eco scores — hang tight";

  return (
    <div
      className="min-h-[20rem] scroll-mt-24 rounded-2xl border border-dashed border-emerald-300 bg-emerald-50/50 px-3.5 py-4 sm:min-h-[24rem] sm:px-5 sm:py-6"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-atomic="true"
    >
      <div className="text-center">
        <div className="mx-auto flex size-11 items-center justify-center rounded-full bg-cream/90 shadow-sm ring-1 ring-emerald-200/80 sm:size-12">
          <Leaf
            className="size-6 animate-fb-float text-primary sm:size-7 motion-reduce:animate-none"
            aria-hidden
          />
        </div>
        <p className="font-heading mt-2.5 text-base font-semibold text-primary sm:mt-3 sm:text-lg">
          {title}
        </p>
        <p className="mt-1 inline-flex items-center justify-center gap-2 px-1 text-sm text-muted-foreground">
          <Loader2
            className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none"
            aria-hidden
          />
          <span>{subtitle}</span>
        </p>
        {mode === "vision" && progressLabel ? (
          <p className="mt-1.5 text-[11px] font-medium uppercase tracking-wide text-emerald-800/65">
            {progressLabel}
          </p>
        ) : null}
      </div>
      {mode === "vision" ? (
        <div className="mt-4 sm:mt-5">
          <AskLeafyMatchSkeletonCards count={4} />
        </div>
      ) : (
        <div className="mx-auto mt-5 max-w-md space-y-2 sm:mt-6" aria-hidden>
          <div className="h-3 w-full animate-pulse rounded-full bg-emerald-100/80 motion-reduce:animate-none" />
          <div className="h-3 w-[83%] animate-pulse rounded-full bg-emerald-100/60 motion-reduce:animate-none" />
          <div className="h-3 w-[66%] animate-pulse rounded-full bg-emerald-100/50 motion-reduce:animate-none" />
        </div>
      )}
    </div>
  );
}
