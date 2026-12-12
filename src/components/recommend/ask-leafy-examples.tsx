"use client";

import { Leaf, MapPin, Recycle, Sparkles } from "lucide-react";

import {
  ASK_LEAFY_EXAMPLES,
  type AskLeafyExample,
} from "@/components/recommend/ask-leafy-examples-data";
import { cn } from "@/lib/utils";

export type { AskLeafyExample };
export { ASK_LEAFY_EXAMPLES };

const ICONS = {
  eco: Recycle,
  local: MapPin,
  materials: Leaf,
  care: Sparkles,
} as const;

type AskLeafyExamplesProps = {
  onSelect: (example: AskLeafyExample) => void;
  className?: string;
  compact?: boolean;
  /** Currently selected example id — shows a clear selected chip state. */
  selectedId?: string | null;
};

export function AskLeafyExamples({
  onSelect,
  className,
  compact,
  selectedId,
}: AskLeafyExamplesProps) {
  return (
    <div className={cn("space-y-3", className)}>
      <div>
        <p className="font-heading text-base font-semibold text-emerald-950 sm:text-lg">
          Try asking…
        </p>
        {!compact && (
          <p className="mt-1 text-sm text-muted-foreground">
            Tap a suggestion to fill your question — then hit Ask Leafy when
            ready.
          </p>
        )}
      </div>
      <ul
        className={cn(
          "grid gap-2.5",
          compact ? "grid-cols-2" : "sm:grid-cols-2"
        )}
      >
        {ASK_LEAFY_EXAMPLES.map((example) => {
          const Icon = ICONS[example.icon];
          const selected = selectedId === example.id;
          return (
            <li key={example.id}>
              <button
                type="button"
                onClick={() => onSelect(example)}
                aria-pressed={selected}
                className={cn(
                  "flex min-h-14 w-full items-start gap-3 rounded-2xl border px-3.5 py-3 text-left transition-all active:scale-[0.99] sm:min-h-[4rem]",
                  selected
                    ? "border-emerald-700 bg-emerald-800 text-cream shadow-md ring-2 ring-emerald-400/70 ring-offset-2 ring-offset-cream"
                    : "border-emerald-200/90 bg-white/95 text-emerald-950 shadow-xs hover:border-emerald-400 hover:bg-emerald-50/90 hover:shadow-sm"
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl",
                    selected
                      ? "bg-cream/20 text-cream"
                      : "bg-emerald-800 text-cream"
                  )}
                >
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span
                    className={cn(
                      "block text-sm font-semibold",
                      selected ? "text-cream" : "text-emerald-950"
                    )}
                  >
                    {example.label}
                  </span>
                  <span
                    className={cn(
                      "mt-0.5 block text-xs leading-snug",
                      selected ? "text-cream/80" : "text-muted-foreground"
                    )}
                  >
                    {example.hint}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
