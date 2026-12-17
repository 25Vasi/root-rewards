"use client";

import { Check, ExternalLink, Flag, Shield, Store, X } from "lucide-react";
import type { ComponentType } from "react";
import Link from "next/link";
import { useMemo, useState } from "react";

import {
  AdminFilterChips,
  AdminStatusBadge,
  adminApproveButtonClass,
} from "@/components/admin/admin-status-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useModeration } from "@/contexts/moderation-context";
import { useSeller } from "@/contexts/seller-context";
import {
  adminFlagBadge,
  compareFlagsForReview,
  flagRuleLabel,
  flagSourceLabel,
  matchesAdminReportSearch,
  matchesFlagSearch,
  matchesFlagSeverity,
  type AdminFlagSeverityFilter,
} from "@/lib/admin-inbox-filters";
import { REPORT_FLAG_THRESHOLD } from "@/lib/moderation";
import { REPORT_REASON_LABELS, type ModerationFlag } from "@/types/moderation";

const actionStackClass = "flex w-full shrink-0 flex-col gap-2 lg:w-48";

const secondaryActionClass =
  "h-11 min-h-11 w-full gap-1.5 px-4 text-sm font-semibold";

function flagEdge(severity: string): string {
  if (severity === "block" || severity === "high") return "border-l-red-500";
  if (severity === "warn") return "border-l-amber-400";
  return "border-l-stone-300";
}

function flagTint(severity: string): string {
  if (severity === "block" || severity === "high") return "bg-red-50/50";
  if (severity === "warn") return "bg-amber-50/40";
  return "";
}

function formatWhen(iso: string): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return iso.slice(0, 10);
  return new Date(time).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function productHref(productId: string): string {
  return `/marketplace?product=${encodeURIComponent(productId)}`;
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  accent,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint: string;
  accent?: boolean;
}) {
  return (
    <Card
      className={accent ? "border-emerald-200 bg-emerald-50/50" : "border-border/80"}
    >
      <CardHeader className="pb-2">
        <CardTitle
          className={`flex items-center gap-2 text-sm font-medium ${
            accent ? "text-emerald-700" : "text-muted-foreground"
          }`}
        >
          <Icon className="size-4" />
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div
          className={`text-3xl font-semibold tabular-nums ${
            accent ? "text-emerald-800" : "text-primary"
          }`}
        >
          {value}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}

function ViewProductButton({ productId }: { productId: string }) {
  return (
    <Button
      nativeButton={false}
      render={
        <Link
          href={productHref(productId)}
          target="_blank"
          rel="noopener noreferrer"
        />
      }
      variant="outline"
      className={secondaryActionClass}
    >
      View product
      <ExternalLink className="size-3.5 opacity-70" />
    </Button>
  );
}

export function AdminModerationPanel({
  onOpenReports,
}: {
  onOpenReports: () => void;
}) {
  const { openFlags, openReports, resolveFlag, setReportStatus } =
    useModeration();
  const { allSellers } = useSeller();
  const [query, setQuery] = useState("");
  const [severityFilter, setSeverityFilter] =
    useState<AdminFlagSeverityFilter>("all");

  const searchedFlags = useMemo(
    () => openFlags.filter((flag) => matchesFlagSearch(flag, query)),
    [openFlags, query]
  );

  const severityCounts = useMemo(() => {
    const next = { all: searchedFlags.length, block: 0, high: 0, warn: 0, info: 0 };
    for (const flag of searchedFlags) next[flag.severity] += 1;
    return next;
  }, [searchedFlags]);

  const visibleFlags = useMemo(
    () =>
      searchedFlags
        .filter((flag) => matchesFlagSeverity(flag.severity, severityFilter))
        .sort(compareFlagsForReview),
    [searchedFlags, severityFilter]
  );

  const visibleReports = useMemo(
    () => openReports.filter((report) => matchesAdminReportSearch(report, query)),
    [openReports, query]
  );

  const trustedShops = allSellers.filter((seller) => seller.trustTier === "trusted")
    .length;

  const flagEmpty = (() => {
    if (openFlags.length === 0) return "No open flags. Queue is clear.";
    if (query.trim()) return "No open flags match that product or shop.";
    if (severityFilter === "block") return "No block-level flags.";
    if (severityFilter === "high") return "No high flags.";
    if (severityFilter === "warn") return "No warnings.";
    if (severityFilter === "info") return "No info flags.";
    return "No open flags in this view.";
  })();

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-heading text-2xl font-semibold text-primary">
          Moderation queue
        </h2>
        <p className="mt-1 text-muted-foreground">
          Rule flags, user reports, and trusted-seller automation. The most
          serious open flags are listed first.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          icon={Flag}
          label="Open flags"
          value={String(openFlags.length)}
          hint="Rule + report escalations"
          accent
        />
        <StatCard
          icon={Shield}
          label="Open reports"
          value={String(openReports.length)}
          hint="Shopper submissions"
        />
        <StatCard
          icon={Store}
          label="Trusted shops"
          value={String(trustedShops)}
          hint="Eligible for auto-approve"
        />
      </div>

      <label htmlFor="admin-moderation-search" className="block">
        <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-primary/80">
          Search by product or shop
        </span>
        <input
          id="admin-moderation-search"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by product or shop"
          autoComplete="off"
          className="h-11 w-full rounded-lg border border-input bg-background px-3 text-base focus:outline-none focus:ring-2 focus:ring-ring sm:max-w-md sm:text-sm"
        />
      </label>

      <Card className="overflow-hidden border-primary/20">
        <CardHeader className="border-b border-primary/10 bg-emerald-50/40">
          <CardTitle className="font-heading">AI-like flags</CardTitle>
          <CardDescription>
            Low eco scores, greenwashing risk, spam titles, and suspicious
            prices. Resolve keeps a record. Dismiss clears the flag.
          </CardDescription>
          <div className="space-y-3 pt-3">
            <AdminFilterChips
              label="Flag severity"
              value={severityFilter}
              onChange={setSeverityFilter}
              options={[
                { value: "all", label: "All", count: severityCounts.all },
                { value: "block", label: "Block", count: severityCounts.block },
                { value: "high", label: "High", count: severityCounts.high },
                { value: "warn", label: "Warning", count: severityCounts.warn },
                { value: "info", label: "Info", count: severityCounts.info },
              ]}
            />
            <p className="text-sm text-muted-foreground">
              {visibleFlags.length === 1
                ? "1 open flag"
                : `${visibleFlags.length} open flags`}
            </p>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {visibleFlags.length === 0 ? (
            <p className="px-6 py-10 text-center text-sm text-muted-foreground">
              {flagEmpty}
            </p>
          ) : (
            <ul className="divide-y">
              {visibleFlags.map((flag) => (
                <FlagRow
                  key={flag.id}
                  flag={flag}
                  onResolve={() => resolveFlag(flag.id, "resolved")}
                  onDismiss={() => resolveFlag(flag.id, "dismissed")}
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-hidden border-primary/20">
        <CardHeader className="border-b border-primary/10 bg-gold/10">
          <CardTitle className="font-heading">User reports</CardTitle>
          <CardDescription>
            New listing reports also appear under Reports.{" "}
            {REPORT_FLAG_THRESHOLD}+ new reports escalate to a high flag.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {visibleReports.length === 0 ? (
            <p className="px-6 py-10 text-center text-sm text-muted-foreground">
              {openReports.length === 0
                ? "No new reports. "
                : "No new reports match that product or shop. "}
              <button
                type="button"
                className="font-medium text-primary underline-offset-2 hover:underline"
                onClick={onOpenReports}
              >
                Open Reports inbox
              </button>
            </p>
          ) : (
            <ul className="divide-y">
              {visibleReports.map((report) => (
                <li
                  key={report.id}
                  className="flex flex-col gap-4 border-l-4 border-l-amber-400 bg-amber-50/40 px-4 py-4 sm:px-5 lg:flex-row lg:items-start lg:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="break-words text-base font-semibold text-primary">
                        {report.productName}
                      </span>
                      <AdminStatusBadge label="New" tone="pending" />
                    </div>
                    <Badge
                      variant="outline"
                      className="h-auto max-w-full shrink overflow-visible whitespace-normal py-1 text-left leading-snug"
                    >
                      {REPORT_REASON_LABELS[report.reason]}
                    </Badge>
                    {report.note.trim() ? (
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                        {report.note.trim()}
                      </p>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        No details provided.
                      </p>
                    )}
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {report.shopName ?? "Catalog"}
                      {" · "}
                      {formatWhen(report.createdAt)}
                    </p>
                  </div>
                  <div className={actionStackClass}>
                    <ViewProductButton productId={report.productId} />
                    <Button
                      type="button"
                      className={`${adminApproveButtonClass} sm:w-full`}
                      onClick={() => setReportStatus(report.id, "reviewed")}
                    >
                      <Check className="size-4" />
                      Reviewed
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className={secondaryActionClass}
                      onClick={() => setReportStatus(report.id, "resolved")}
                    >
                      Resolved
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function FlagRow({
  flag,
  onResolve,
  onDismiss,
}: {
  flag: ModerationFlag;
  onResolve: () => void;
  onDismiss: () => void;
}) {
  const badge = adminFlagBadge(flag.severity);
  return (
    <li
      className={`flex flex-col gap-4 border-l-4 px-4 py-4 sm:px-5 lg:flex-row lg:items-start lg:justify-between ${flagEdge(flag.severity)} ${flagTint(flag.severity)}`}
    >
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="break-words text-base font-semibold text-primary">
            {flag.productName}
          </span>
          <AdminStatusBadge label={badge.label} tone={badge.tone} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="outline">{flagRuleLabel(flag.ruleId)}</Badge>
          <Badge variant="secondary">{flagSourceLabel(flag.source)}</Badge>
        </div>
        <p className="text-sm leading-relaxed text-foreground">{flag.message}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {flag.shopName ?? "Catalog"}
          {" · "}
          {formatWhen(flag.createdAt)}
        </p>
      </div>
      <div className={actionStackClass}>
        <ViewProductButton productId={flag.productId} />
        <Button
          type="button"
          className={`${adminApproveButtonClass} sm:w-full`}
          onClick={onResolve}
        >
          <Check className="size-4" />
          Resolve
        </Button>
        <Button
          type="button"
          variant="outline"
          className={secondaryActionClass}
          onClick={onDismiss}
        >
          <X className="size-4" />
          Dismiss
        </Button>
      </div>
    </li>
  );
}
