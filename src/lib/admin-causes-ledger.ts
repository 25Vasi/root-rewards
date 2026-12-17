/**
 * Admin cause ledger kept in this browser (localStorage).
 * Donate and checkout write it on the donor's device.
 * Overview totals also read paid checkout and donation sessions — see
 * admin-cause-gifts.ts — because this store is empty on the admin's browser.
 */

import {
  CAUSE_GIFT_MIN_GBP,
  CAUSES,
  emptyCauseSelection,
  getCause,
  illustrativeUnitsForGift,
  selectionCost,
  type CauseGiftAmounts,
  type CauseId,
  type CauseSelection,
} from "@/lib/causes";

const KEY = "forest-buddies-admin-causes";
const EVENT = "forest-buddies-admin-causes-updated";

export const ADMIN_CAUSES_HREF = "/admin?tab=causes";

export type CauseContributionSource = "donate" | "checkout";
export type CauseContributionStatus = "pending" | "recorded";

export type AdminCauseContribution = {
  id: string;
  causeId: CauseId;
  causeName: string;
  units: number;
  amount: number;
  createdAt: string;
  source: CauseContributionSource;
  status: CauseContributionStatus;
  /** Optional batch key from parent donation */
  batchId: string;
  /** Reporter email when known; export as guest if missing */
  userEmail?: string | null;
};

function emit() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(EVENT));
  }
}

export function subscribeAdminCauses(onChange: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = () => onChange();
  window.addEventListener(EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}

function loadRaw(): AdminCauseContribution[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AdminCauseContribution[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRaw(rows: AdminCauseContribution[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(rows.slice(0, 1000)));
    emit();
  } catch {
    // ignore
  }
}

export function loadAdminCauseContributions(): AdminCauseContribution[] {
  return loadRaw().sort(
    (a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)
  );
}

export type AdminCauseTotal = {
  id: CauseId;
  name: string;
  units: number;
  amount: number;
};

function finiteAmount(value: unknown): number {
  if (typeof value === "string") {
    value = value.trim().replace(/£/g, "").replace(/,/g, "");
  }
  const amount = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.round(amount * 100) / 100;
}

/** Pounds from amount, or from cost / gift / amountCents when amount was not stored. */
function readContributionAmount(row: Record<string, unknown>): number {
  let amount = finiteAmount(row.amount);
  if (amount <= 0) amount = finiteAmount(row.cost);
  if (amount <= 0) amount = finiteAmount(row.gift);
  if (amount <= 0) amount = finiteAmount(row.pounds);
  if (amount <= 0) {
    const cents = finiteAmount(row.amountCents);
    if (cents > 0) amount = Math.round(cents) / 100;
  }
  return amount;
}

/**
 * One ledger or checkout row → cause, units, and pounds.
 * Demo shop counters (`unitsSupported`) are ignored.
 * Exact gift pounds win over units × catalogue price.
 */
export function normalizeAdminCauseContribution(
  row: unknown
): AdminCauseContribution | null {
  if (!row || typeof row !== "object") return null;
  const record = row as Record<string, unknown>;
  const cause = getCause(String(record.causeId ?? "").trim().toLowerCase());
  if (!cause) return null;
  let units = finiteUnits(record.units);
  let amount = readContributionAmount(record);
  if (amount < CAUSE_GIFT_MIN_GBP && units > 0) {
    amount = Math.round(units * cause.unitPrice * 100) / 100;
  }
  if (units <= 0 && amount >= CAUSE_GIFT_MIN_GBP) {
    units = illustrativeUnitsForGift(cause, amount);
  }
  if (units <= 0 && amount < CAUSE_GIFT_MIN_GBP) return null;
  const createdAt =
    typeof record.createdAt === "string" && record.createdAt
      ? record.createdAt
      : new Date(0).toISOString();
  const email =
    typeof record.userEmail === "string" ? record.userEmail : null;
  return {
    id:
      typeof record.id === "string" && record.id
        ? record.id
        : `${cause.id}-${createdAt}`,
    causeId: cause.id,
    causeName: cause.name,
    units,
    amount,
    createdAt,
    source: record.source === "donate" ? "donate" : "checkout",
    status: record.status === "pending" ? "pending" : "recorded",
    batchId: typeof record.batchId === "string" ? record.batchId : "",
    userEmail: email,
  };
}

function finiteUnits(value: unknown): number {
  const units = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(units) || units <= 0) return 0;
  return Math.floor(units);
}

/**
 * All recorded donate and checkout gifts, one row per cause.
 * Trees units are trees funded. Amounts are the cause gifts.
 * Includes zeros so Ocean, Animals, Education, and Climate stay visible.
 */
export function summarizeAdminCauseTotals(
  rows: AdminCauseContribution[] | null | undefined
): AdminCauseTotal[] {
  const units = emptyCauseSelection();
  const amount = emptyCauseSelection();
  for (const row of Array.isArray(rows) ? rows : []) {
    const normalized = normalizeAdminCauseContribution(row);
    if (!normalized) continue;
    units[normalized.causeId] += normalized.units;
    amount[normalized.causeId] = Number(
      (amount[normalized.causeId] + normalized.amount).toFixed(2)
    );
  }
  return CAUSES.map((cause) => ({
    id: cause.id,
    name: cause.name,
    units: units[cause.id],
    amount: amount[cause.id],
  }));
}

/**
 * Sum of gift amounts in the calendar month of `now`.
 * Cause cards use the all-time total; only this figure is month-scoped.
 */
export function sumCauseAmountsInMonth(
  rows: AdminCauseContribution[] | null | undefined,
  now = new Date()
): number {
  const y = now.getFullYear();
  const m = now.getMonth();
  let total = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    const normalized = normalizeAdminCauseContribution(row);
    if (!normalized) continue;
    const created = new Date(normalized.createdAt);
    if (created.getFullYear() !== y || created.getMonth() !== m) continue;
    total += normalized.amount;
  }
  return Math.round(total * 100) / 100;
}

/** Sum of device-ledger amounts in the current calendar month. */
export function sumAdminCausesThisMonth(now = new Date()): number {
  return sumCauseAmountsInMonth(loadAdminCauseContributions(), now);
}

export function recordAdminCauseContribution(
  selection: CauseSelection,
  opts: {
    source: CauseContributionSource;
    status?: CauseContributionStatus;
    createdAt?: string;
    userEmail?: string | null;
    /** Exact £ charged. Wins over units × catalogue price. */
    gifts?: CauseGiftAmounts | null;
  }
): AdminCauseContribution[] {
  const createdAt = opts.createdAt ?? new Date().toISOString();
  const status = opts.status ?? "recorded";
  const batchId = `batch-${Date.now()}`;
  const userEmail = opts.userEmail?.trim() || null;
  const rows = loadRaw();
  const created: AdminCauseContribution[] = [];

  for (const cause of CAUSES) {
    const exact = finiteAmount(opts.gifts?.[cause.id]);
    const selectedUnits = Math.floor(selection[cause.id] || 0);
    const units =
      selectedUnits > 0
        ? selectedUnits
        : illustrativeUnitsForGift(cause, exact);
    if (units <= 0 && exact < CAUSE_GIFT_MIN_GBP) continue;
    const amount =
      exact >= CAUSE_GIFT_MIN_GBP
        ? exact
        : Math.round(Math.max(units, 0) * cause.unitPrice * 100) / 100;
    if (amount < CAUSE_GIFT_MIN_GBP && units <= 0) continue;
    const row: AdminCauseContribution = {
      id: `cause-${Date.now()}-${cause.id}-${Math.random().toString(36).slice(2, 6)}`,
      causeId: cause.id,
      causeName: cause.name,
      units: Math.max(units, 0),
      amount,
      createdAt,
      source: opts.source,
      status,
      batchId,
      userEmail,
    };
    created.push(row);
  }

  if (created.length === 0) return [];
  saveRaw([...created, ...rows]);
  return created;
}

export function totalSelectionAmount(selection: CauseSelection): number {
  return selectionCost(selection);
}
