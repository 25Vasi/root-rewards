/**
 * Admin → Causes filters for the gift ledger.
 * Totals stay all-time; these only narrow the gift list.
 */

import type { AdminCauseContribution } from "@/lib/admin-causes-ledger";
import type { CauseId } from "@/lib/causes";

export const ADMIN_CAUSE_FILTERS = [
  "all",
  "trees",
  "ocean",
  "animals",
  "education",
  "climate",
] as const;

export type AdminCauseFilter = (typeof ADMIN_CAUSE_FILTERS)[number];

export const ADMIN_CAUSE_STATUS_FILTERS = [
  "all",
  "recorded",
  "pending",
] as const;

export type AdminCauseStatusFilter =
  (typeof ADMIN_CAUSE_STATUS_FILTERS)[number];

export const RECENT_GIFT_LIMIT = 5;

export function filterAdminCauseGifts(
  rows: AdminCauseContribution[],
  cause: AdminCauseFilter,
  status: AdminCauseStatusFilter
): AdminCauseContribution[] {
  return rows.filter((row) => {
    if (cause !== "all" && row.causeId !== cause) return false;
    if (status !== "all" && row.status !== status) return false;
    return true;
  });
}

export function countAdminCauseFilters(
  rows: AdminCauseContribution[],
  status: AdminCauseStatusFilter
): Record<AdminCauseFilter, number> {
  const counts = {
    all: 0,
    trees: 0,
    ocean: 0,
    animals: 0,
    education: 0,
    climate: 0,
  };
  for (const row of rows) {
    if (status !== "all" && row.status !== status) continue;
    counts.all += 1;
    if (row.causeId in counts) {
      counts[row.causeId as CauseId] += 1;
    }
  }
  return counts;
}

export function countAdminCauseStatuses(
  rows: AdminCauseContribution[],
  cause: AdminCauseFilter
): Record<AdminCauseStatusFilter, number> {
  const counts = { all: 0, recorded: 0, pending: 0 };
  for (const row of rows) {
    if (cause !== "all" && row.causeId !== cause) continue;
    counts.all += 1;
    if (row.status === "pending") counts.pending += 1;
    else counts.recorded += 1;
  }
  return counts;
}

export function splitRecentGifts(
  rows: AdminCauseContribution[],
  limit = RECENT_GIFT_LIMIT
): {
  recent: AdminCauseContribution[];
  earlier: AdminCauseContribution[];
} {
  return {
    recent: rows.slice(0, limit),
    earlier: rows.slice(limit),
  };
}
