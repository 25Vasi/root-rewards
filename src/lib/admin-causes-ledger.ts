/**
 * Admin-only cause / tree contribution ledger (localStorage).
 * Internal batching view — not public. Fed by donate + checkout cause gifts.
 */

import {
  CAUSES,
  emptyCauseSelection,
  getCause,
  selectionCost,
  selectionTotalUnits,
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
  const amount = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.round(amount * 100) / 100;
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
    if (!row || typeof row !== "object") continue;
    const cause = getCause(row.causeId);
    if (!cause) continue;
    units[cause.id] += finiteUnits(row.units);
    amount[cause.id] = Number(
      (amount[cause.id] + finiteAmount(row.amount)).toFixed(2)
    );
  }
  return CAUSES.map((cause) => ({
    id: cause.id,
    name: cause.name,
    units: units[cause.id],
    amount: amount[cause.id],
  }));
}

/** Sum of contribution amounts in the current calendar month. */
export function sumAdminCausesThisMonth(now = new Date()): number {
  const y = now.getFullYear();
  const m = now.getMonth();
  return loadAdminCauseContributions()
    .filter((row) => {
      const d = new Date(row.createdAt);
      return d.getFullYear() === y && d.getMonth() === m;
    })
    .reduce((sum, row) => sum + row.amount, 0);
}

export function recordAdminCauseContribution(
  selection: CauseSelection,
  opts: {
    source: CauseContributionSource;
    status?: CauseContributionStatus;
    createdAt?: string;
    userEmail?: string | null;
  }
): AdminCauseContribution[] {
  if (selectionTotalUnits(selection) < 1) return [];

  const createdAt = opts.createdAt ?? new Date().toISOString();
  const status = opts.status ?? "recorded";
  const batchId = `batch-${Date.now()}`;
  const userEmail = opts.userEmail?.trim() || null;
  const rows = loadRaw();
  const created: AdminCauseContribution[] = [];

  for (const cause of CAUSES) {
    const units = selection[cause.id] || 0;
    if (units <= 0) continue;
    const row: AdminCauseContribution = {
      id: `cause-${Date.now()}-${cause.id}-${Math.random().toString(36).slice(2, 6)}`,
      causeId: cause.id,
      causeName: cause.name,
      units,
      amount: units * cause.unitPrice,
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
