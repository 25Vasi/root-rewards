import { matchesAdminTextSearch } from "@/lib/admin-queue-filters";
import type {
  AdminMemberStatus,
  AdminStripeMember,
} from "@/lib/admin-stripe-members";
import type {
  FlagSeverity,
  ModerationFlag,
  ProductReport,
  ReportStatus,
} from "@/types/moderation";
import {
  REPORT_REASON_LABELS,
  formatReportReporter,
} from "@/types/moderation";

export type AdminMemberStatusFilter =
  | "all"
  | "active"
  | "trialing"
  | "past_due"
  | "cancelled";

export function matchesAdminMemberStatus(
  status: AdminMemberStatus,
  filter: AdminMemberStatusFilter
): boolean {
  return filter === "all" || status === filter;
}

/** Email, Stripe customer name, or customer id. An empty query matches every row. */
export function matchesAdminMemberSearch(
  member: Pick<AdminStripeMember, "email" | "customerId"> & {
    name?: string | null;
  },
  query: string
): boolean {
  return matchesAdminTextSearch(query, [
    member.name,
    member.email,
    member.customerId,
  ]);
}

export function adminMemberBadge(status: AdminMemberStatus): {
  label: string;
  tone: "live" | "sky" | "pending" | "neutral";
} {
  if (status === "active") return { label: "Active", tone: "live" };
  if (status === "trialing") return { label: "Trialing", tone: "sky" };
  if (status === "past_due") return { label: "Past due", tone: "pending" };
  return { label: "Cancelled", tone: "neutral" };
}

export type AdminReportStatusFilter = "all" | ReportStatus;

export function matchesAdminReportStatus(
  status: ReportStatus,
  filter: AdminReportStatusFilter
): boolean {
  return filter === "all" || status === filter;
}

/** Product, shop, reporter, note, or reason label. */
export function matchesAdminReportSearch(
  report: ProductReport,
  query: string
): boolean {
  return matchesAdminTextSearch(query, [
    report.productName,
    report.shopName,
    formatReportReporter(report),
    report.note,
    REPORT_REASON_LABELS[report.reason],
  ]);
}

export function adminReportBadge(status: ReportStatus): {
  label: string;
  tone: "pending" | "sky" | "live";
} {
  if (status === "new") return { label: "New", tone: "pending" };
  if (status === "reviewed") return { label: "Reviewed", tone: "sky" };
  return { label: "Resolved", tone: "live" };
}

export type AdminFlagSeverityFilter = "all" | FlagSeverity;

export function matchesFlagSeverity(
  severity: FlagSeverity,
  filter: AdminFlagSeverityFilter
): boolean {
  return filter === "all" || severity === filter;
}

function severityRank(severity: string): number {
  if (severity === "block") return 0;
  if (severity === "high") return 1;
  if (severity === "warn") return 2;
  if (severity === "info") return 3;
  return 4;
}

/** Block and high flags first, then newest within the same severity. */
export function compareFlagsForReview(
  a: Pick<ModerationFlag, "severity" | "createdAt">,
  b: Pick<ModerationFlag, "severity" | "createdAt">
): number {
  const rank = severityRank(a.severity) - severityRank(b.severity);
  if (rank !== 0) return rank;
  const aTime = Date.parse(a.createdAt);
  const bTime = Date.parse(b.createdAt);
  return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
}

export function matchesFlagSearch(
  flag: Pick<ModerationFlag, "productName" | "shopName" | "message" | "ruleId">,
  query: string
): boolean {
  return matchesAdminTextSearch(query, [
    flag.productName,
    flag.shopName,
    flag.message,
    flag.ruleId,
  ]);
}

export function adminFlagBadge(severity: FlagSeverity): {
  label: string;
  tone: "rejected" | "pending" | "neutral";
} {
  if (severity === "block") return { label: "Block", tone: "rejected" };
  if (severity === "high") return { label: "High", tone: "rejected" };
  if (severity === "warn") return { label: "Warning", tone: "pending" };
  return { label: "Info", tone: "neutral" };
}

/** "low_eco_score" → "Low eco score". */
export function flagRuleLabel(ruleId: string): string {
  const phrase = ruleId
    .split("_")
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
  if (!phrase) return ruleId;
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

export function flagSourceLabel(source: string): string {
  if (source === "rule") return "Rule";
  if (source === "report") return "User report";
  if (source === "manual") return "Manual";
  return source;
}
