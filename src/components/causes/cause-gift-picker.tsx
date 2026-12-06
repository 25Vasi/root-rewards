"use client";

import { BookOpen, Check, Leaf, Minus, PawPrint, Plus, Sun, Waves } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { Badge } from "@/components/ui/badge";
import {
  CAUSE_GIFT_MIN_GBP,
  CAUSE_GIFT_PRESETS,
  clampCauseGiftGbp,
  formatCauseUnits,
  illustrativeUnitsForGift,
  syncCauseGifts,
  type Cause,
  type CauseGiftAmounts,
  type CauseId,
} from "@/lib/causes";
import {
  listDonateCauses,
  subscribeCauseActive,
} from "@/lib/cause-visibility";
import { cn } from "@/lib/utils";

const CAUSE_ICONS = {
  trees: Leaf,
  waves: Waves,
  paw: PawPrint,
  book: BookOpen,
  sun: Sun,
} as const;

const STEP_GBP = 1;

function formatAmountDraft(amount: number): string {
  if (!(amount > 0)) return "";
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
}

function parseAmountDraft(raw: string): number | null {
  const trimmed = raw.trim().replace(/£/g, "");
  if (trimmed === "") return null;
  const n = Number.parseFloat(trimmed);
  if (!Number.isFinite(n)) return null;
  return n;
}

export type CauseGiftChange =
  | CauseGiftAmounts
  | ((prev: CauseGiftAmounts) => CauseGiftAmounts);

function CauseAmountControls({
  cause,
  amount,
  onAmountChange,
  onRemove,
}: {
  cause: Cause;
  amount: number;
  onAmountChange: (next: number) => void;
  onRemove: () => void;
}) {
  const inputId = useId();
  const [draft, setDraft] = useState(() => formatAmountDraft(amount));
  const [focused, setFocused] = useState(false);

  // Keep the field in sync when presets/steppers change — never while typing.
  useEffect(() => {
    if (focused) return;
    setDraft(formatAmountDraft(amount));
  }, [amount, focused]);

  function commitDraft(raw: string) {
    const parsed = parseAmountDraft(raw);
    if (parsed == null) {
      // Empty / invalid mid-edit must not deselect — restore the last committed £.
      setDraft(formatAmountDraft(amount));
      return;
    }
    const next = clampCauseGiftGbp(parsed);
    if (next < CAUSE_GIFT_MIN_GBP) {
      setDraft(formatAmountDraft(amount));
      return;
    }
    onAmountChange(next);
    setDraft(formatAmountDraft(next));
  }

  function stepBy(delta: number) {
    const base = amount >= CAUSE_GIFT_MIN_GBP ? amount : CAUSE_GIFT_PRESETS[0];
    const next = clampCauseGiftGbp(Math.max(CAUSE_GIFT_MIN_GBP, base + delta));
    onAmountChange(next);
    setDraft(formatAmountDraft(next));
  }

  return (
    <div className="border-t border-current/10 px-3.5 pb-3.5 pt-3 sm:px-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] opacity-70">
        Amount for {cause.name}
      </p>

      <div className="mt-2 flex flex-wrap gap-2">
        {CAUSE_GIFT_PRESETS.map((preset) => {
          const active = amount === preset;
          return (
            <button
              key={preset}
              type="button"
              onClick={() => {
                onAmountChange(preset);
                setDraft(formatAmountDraft(preset));
              }}
              className={cn(
                "min-h-11 min-w-[3.25rem] flex-1 rounded-xl border px-3 py-1.5 text-sm font-medium tabular-nums transition-colors sm:flex-none",
                active
                  ? "border-emerald-800 bg-emerald-800 text-cream"
                  : "border-emerald-300/80 bg-white/85 hover:bg-white"
              )}
            >
              £{preset}
            </button>
          );
        })}
      </div>

      <label
        htmlFor={inputId}
        className="mt-3 block text-sm font-medium"
      >
        Custom (£{CAUSE_GIFT_MIN_GBP}+)
      </label>

      {/*
        Mobile browsers hide native number spinners. Use explicit steppers +
        a text field with decimal keypad so custom amounts stay editable.
      */}
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <div className="flex min-h-11 min-w-0 flex-1 items-stretch overflow-hidden rounded-xl border border-input bg-background focus-within:ring-2 focus-within:ring-ring sm:max-w-[14rem]">
          <button
            type="button"
            aria-label={`Decrease ${cause.name} amount by £${STEP_GBP}`}
            onClick={() => stepBy(-STEP_GBP)}
            disabled={amount <= CAUSE_GIFT_MIN_GBP}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center border-r border-input text-emerald-950 transition-colors hover:bg-emerald-50 disabled:pointer-events-none disabled:opacity-40"
          >
            <Minus className="size-4" strokeWidth={2.5} />
          </button>
          <div className="relative flex min-w-0 flex-1 items-center">
            <span
              className="pointer-events-none absolute left-2.5 text-sm text-muted-foreground"
              aria-hidden
            >
              £
            </span>
            <input
              id={inputId}
              type="text"
              inputMode="decimal"
              enterKeyHint="done"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              pattern="[0-9]*[.]?[0-9]*"
              value={draft}
              aria-label={`Custom amount in pounds for ${cause.name}`}
              onFocus={(e) => {
                setFocused(true);
                e.currentTarget.select();
              }}
              onChange={(e) => {
                // Allow empty / partial drafts without collapsing selection.
                const next = e.target.value.replace(/[^0-9.]/g, "");
                setDraft(next);
              }}
              onBlur={() => {
                setFocused(false);
                commitDraft(draft);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  (e.currentTarget as HTMLInputElement).blur();
                }
              }}
              className="h-11 w-full min-w-0 bg-transparent py-1.5 pl-7 pr-2 text-base tabular-nums focus:outline-none"
            />
          </div>
          <button
            type="button"
            aria-label={`Increase ${cause.name} amount by £${STEP_GBP}`}
            onClick={() => stepBy(STEP_GBP)}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center border-l border-input text-emerald-950 transition-colors hover:bg-emerald-50"
          >
            <Plus className="size-4" strokeWidth={2.5} />
          </button>
        </div>

        <button
          type="button"
          onClick={onRemove}
          className="min-h-11 rounded-xl px-3 text-sm font-medium text-emerald-900/80 underline-offset-2 hover:underline"
        >
          Remove
        </button>
      </div>

      <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
        Use − / + or type any amount from £{CAUSE_GIFT_MIN_GBP}. Clearing the
        field keeps this cause selected until you remove it.
      </p>
    </div>
  );
}

export function CauseGiftPicker({
  gifts,
  onChange,
  className,
}: {
  gifts: CauseGiftAmounts;
  onChange: (next: CauseGiftChange) => void;
  className?: string;
}) {
  const [causes, setCauses] = useState<Cause[]>(() => listDonateCauses());

  useEffect(() => {
    const refresh = () => setCauses(listDonateCauses());
    refresh();
    return subscribeCauseActive(refresh);
  }, []);

  function setGift(id: CauseId, amount: number) {
    onChange((prev) =>
      syncCauseGifts({ ...prev, [id]: clampCauseGiftGbp(amount) })
    );
  }

  function toggle(id: CauseId) {
    const current = Number(gifts[id]) || 0;
    if (current >= CAUSE_GIFT_MIN_GBP) {
      setGift(id, 0);
      return;
    }
    setGift(id, CAUSE_GIFT_PRESETS[0]);
  }

  return (
    <div className={cn("space-y-3", className)}>
      {causes.length === 0 ? (
        <p className="rounded-xl border border-border/70 bg-white/80 px-4 py-6 text-center text-sm text-muted-foreground">
          No cause programmes are active right now.
        </p>
      ) : null}
      {causes.map((cause) => {
        const Icon = CAUSE_ICONS[cause.icon];
        const amount = Number(gifts[cause.id]) || 0;
        // Ticked only when this cause has a payable £ amount — never auto-select all.
        const selected = amount >= CAUSE_GIFT_MIN_GBP;
        const units = selected
          ? illustrativeUnitsForGift(cause, amount)
          : 0;

        return (
          <div
            key={cause.id}
            className={cn(
              "rounded-2xl border transition-all",
              selected
                ? `${cause.accentClass} shadow-sm ring-2 ring-emerald-600/35`
                : "border-border/70 bg-white/80"
            )}
          >
            <button
              type="button"
              onClick={() => toggle(cause.id)}
              aria-pressed={selected}
              className="flex w-full items-start gap-3 px-3.5 py-3.5 text-left sm:px-4"
            >
              <span
                className={cn(
                  "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors",
                  selected
                    ? "border-emerald-800 bg-emerald-800 text-cream"
                    : "border-emerald-300 bg-white text-transparent"
                )}
                aria-hidden
              >
                <Check className="size-3 stroke-[3]" />
              </span>
              <span
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-xl",
                  selected
                    ? "bg-emerald-800 text-cream"
                    : "bg-emerald-100 text-emerald-900"
                )}
              >
                <Icon className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="font-heading text-base font-semibold">
                    {cause.name}
                  </span>
                  {selected ? (
                    <span className="text-sm font-semibold tabular-nums">
                      £{amount.toFixed(2)}
                    </span>
                  ) : null}
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed opacity-90 sm:text-sm">
                  {cause.tagline}
                </span>
                {selected ? (
                  <Badge
                    variant="outline"
                    className="mt-1.5 border-current/20 text-[10px] font-normal"
                  >
                    ≈ {formatCauseUnits(cause, units)} illustrative
                  </Badge>
                ) : (
                  <span className="mt-1.5 block text-[11px] opacity-75">
                    Tap to add · £{CAUSE_GIFT_PRESETS.join(" / ")} or custom
                  </span>
                )}
              </span>
            </button>

            {selected ? (
              <CauseAmountControls
                cause={cause}
                amount={amount}
                onAmountChange={(next) => setGift(cause.id, next)}
                onRemove={() => setGift(cause.id, 0)}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
