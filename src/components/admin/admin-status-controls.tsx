import type {
  AdminProductStatusFilter,
  AdminShopStatusFilter,
} from "@/lib/admin-queue-filters";

export type AdminStatusTone =
  | "live"
  | "approved"
  | "pending"
  | "paused"
  | "rejected"
  | "neutral"
  | "sky";

const TONE_CLASS: Record<AdminStatusTone, string> = {
  live: "border-emerald-400 bg-emerald-100 text-emerald-950",
  approved: "border-emerald-400 bg-emerald-100 text-emerald-950",
  pending: "border-amber-400 bg-amber-100 text-amber-950",
  paused: "border-orange-300 bg-orange-50 text-orange-950",
  rejected: "border-red-300 bg-red-100 text-red-900",
  neutral: "border-border bg-muted text-muted-foreground",
  sky: "border-sky-400 bg-sky-100 text-sky-950",
};

/** High-contrast status pill used across the admin lists. */
export function AdminStatusBadge({
  label,
  tone,
}: {
  label: string;
  tone: AdminStatusTone;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${TONE_CLASS[tone]}`}
    >
      <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden />
      {label}
    </span>
  );
}

type FilterValue = AdminProductStatusFilter | AdminShopStatusFilter | string;

export function AdminFilterChips<T extends FilterValue>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: string; count?: number }[];
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-colors ${
              selected
                ? "bg-primary text-primary-foreground shadow-sm"
                : "bg-background text-foreground/80 ring-1 ring-emerald-900/15 hover:bg-emerald-50 hover:text-primary"
            }`}
          >
            {option.label}
            {option.count != null ? (
              <span
                className={`tabular-nums ${
                  selected
                    ? "text-primary-foreground/80"
                    : "text-muted-foreground"
                }`}
              >
                {option.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** Solid green approve control — tall enough to tap on a phone. */
export const adminApproveButtonClass =
  "h-11 min-h-11 w-full gap-1.5 px-4 text-sm font-semibold shadow-sm sm:w-auto sm:min-w-28";

/** Solid red reject control so it is not a faint outline. */
export const adminRejectButtonClass =
  "h-11 min-h-11 w-full gap-1.5 border-red-700 bg-red-700 px-4 text-sm font-semibold text-white shadow-sm hover:border-red-800 hover:bg-red-800 sm:w-auto sm:min-w-28";
