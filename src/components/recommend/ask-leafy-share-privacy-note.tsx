"use client";

import { X } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Soft privacy note for recipients who opened a shared Ask Leafy link
 * (photo never travels with the URL).
 */
export function AskLeafySharePrivacyNote({
  className,
}: {
  className?: string;
}) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex items-start gap-3 rounded-2xl border border-emerald-200/90 bg-emerald-50/80 px-3.5 py-3 text-sm leading-relaxed text-emerald-950",
        className
      )}
    >
      <p className="min-w-0 flex-1">
        Someone shared these matches with you - add one to the cart if you&apos;d
        like to gift it. Their photo stayed private; you&apos;re seeing the same
        Forest Buddies finds from the catalog. Nearby stores use the shared city
        and radius when available.
      </p>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="mt-0.5 shrink-0 rounded-md p-1 text-emerald-800/55 transition-colors hover:bg-emerald-100 hover:text-emerald-950"
        aria-label="Dismiss privacy note"
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </div>
  );
}
