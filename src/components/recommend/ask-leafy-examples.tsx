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
};

export function AskLeafyExamples({
  onSelect,
  className,
  compact,
}: AskLeafyExamplesProps) {
  return (
    <div className={cn("space-y-2.5", className)}>
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800/70">
          Try an example
        </p>
        {!compact && (
          <p className="mt-1 text-sm text-muted-foreground">
            Tap a chip to fill your question — then hit Ask Leafy when ready.
          </p>
        )}
      </div>
      <ul
        className={cn(
          "grid gap-2",
          compact ? "grid-cols-2" : "sm:grid-cols-2"
        )}
      >
        {ASK_LEAFY_EXAMPLES.map((example) => {
          const Icon = ICONS[example.icon];
          return (
            <li key={example.id}>
              <button
                type="button"
                onClick={() => onSelect(example)}
                className="flex min-h-14 w-full items-start gap-3 rounded-2xl border border-emerald-200/90 bg-white/90 px-3 py-2.5 text-left shadow-xs transition-all hover:border-emerald-400 hover:bg-emerald-50/80 hover:shadow-sm active:scale-[0.99] sm:min-h-[3.75rem]"
              >
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-800 text-cream">
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-emerald-950">
                    {example.label}
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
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
