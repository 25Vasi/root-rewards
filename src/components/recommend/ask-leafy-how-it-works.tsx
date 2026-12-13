"use client";

import { HelpCircle } from "lucide-react";

/**
 * Compact, dismissible 3-step tip beside the photo upload.
 * Uses <details> so it stays tap-friendly and keyboard-accessible on mobile.
 */
export function AskLeafyHowItWorks() {
  return (
    <details className="group rounded-xl border border-emerald-200/70 bg-emerald-50/50 open:bg-emerald-50/80">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm font-medium text-emerald-950 marker:content-none [&::-webkit-details-marker]:hidden">
        <HelpCircle className="size-3.5 shrink-0 text-emerald-800" aria-hidden />
        <span>How it works</span>
        <span className="ml-auto text-xs font-normal text-muted-foreground group-open:hidden">
          Show
        </span>
        <span className="ml-auto hidden text-xs font-normal text-muted-foreground group-open:inline">
          Hide
        </span>
      </summary>
      <ol className="space-y-1.5 border-t border-emerald-200/60 px-3 py-2.5 text-sm leading-snug text-emerald-950/90">
        <li>
          <span className="font-semibold text-emerald-900">1.</span> Snap or
          choose a product photo (JPG/PNG).
        </li>
        <li>
          <span className="font-semibold text-emerald-900">2.</span> Tap{" "}
          <span className="font-medium">Match photo</span> — Leafy analyses it
          (Grok Vision when configured).
        </li>
        <li>
          <span className="font-semibold text-emerald-900">3.</span> Browse eco
          matches, then find nearby stores or add to cart.
        </li>
      </ol>
    </details>
  );
}
