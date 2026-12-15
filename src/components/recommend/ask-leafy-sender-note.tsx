"use client";

import { MessageSquareHeart } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Plain-text sender note on a shared Ask Leafy page.
 * Renders as text only — never HTML.
 */
export function AskLeafySenderNote({
  note,
  className,
}: {
  note: string;
  className?: string;
}) {
  const text = note.trim();
  if (!text) return null;

  return (
    <aside
      role="note"
      aria-label="Note from the sender"
      className={cn(
        "rounded-2xl border border-amber-200/90 bg-amber-50/70 px-3.5 py-3 sm:px-4",
        className
      )}
    >
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-amber-950/70">
        <MessageSquareHeart className="size-3.5 shrink-0" aria-hidden />
        Note from the sender
      </p>
      <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap text-emerald-950">
        {text}
      </p>
    </aside>
  );
}
