"use client";

import { ExternalLink, Flag } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import {
  AdminFilterChips,
  AdminStatusBadge,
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
import {
  adminReportBadge,
  matchesAdminReportSearch,
  matchesAdminReportStatus,
  type AdminReportStatusFilter,
} from "@/lib/admin-inbox-filters";
import { cn } from "@/lib/utils";
import {
  REPORT_REASON_LABELS,
  REPORT_STATUS_LABELS,
  formatReportReporter,
  type ProductReport,
  type ReportStatus,
} from "@/types/moderation";

const STATUS_OPTIONS: ReportStatus[] = ["new", "reviewed", "resolved"];

function reportEdge(status: ReportStatus): string {
  if (status === "new") return "border-l-amber-400";
  if (status === "reviewed") return "border-l-sky-400";
  return "border-l-emerald-600";
}

function reportTint(status: ReportStatus): string {
  return status === "new" ? "bg-amber-50/40" : "";
}

function ReportBody({ report }: { report: ProductReport }) {
  const badge = adminReportBadge(report.status);
  const details = report.note.trim();
  return (
    <div className="min-w-0 flex-1 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="break-words text-base font-semibold text-primary">
          {report.productName}
        </span>
        <AdminStatusBadge label={badge.label} tone={badge.tone} />
      </div>
      <Badge
        variant="outline"
        className="h-auto max-w-full shrink overflow-visible whitespace-normal py-1 text-left leading-snug"
      >
        {REPORT_REASON_LABELS[report.reason]}
      </Badge>
      {details ? (
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
          {details}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">No details provided.</p>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        {new Date(report.createdAt).toLocaleString()}
        {" · "}
        {formatReportReporter(report)}
        {report.shopName ? ` · ${report.shopName}` : ""}
      </p>
      <p className="break-all font-mono text-[11px] text-muted-foreground">
        {report.productId}
      </p>
    </div>
  );
}

/**
 * Admin-only listing reports queue — not shown on public marketplace.
 */
export function AdminReportsPanel({
  className,
  showHeader = true,
}: {
  className?: string;
  showHeader?: boolean;
}) {
  const { reports, setReportStatus, openReports } = useModeration();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<AdminReportStatusFilter>("all");

  const searched = useMemo(
    () => reports.filter((report) => matchesAdminReportSearch(report, query)),
    [reports, query]
  );

  const counts = useMemo(() => {
    const next = { all: searched.length, new: 0, reviewed: 0, resolved: 0 };
    for (const report of searched) next[report.status] += 1;
    return next;
  }, [searched]);

  const visible = searched.filter((report) =>
    matchesAdminReportStatus(report.status, statusFilter)
  );

  const filterOptions: {
    value: AdminReportStatusFilter;
    label: string;
    count: number;
  }[] = [
    { value: "all", label: "All", count: counts.all },
    { value: "new", label: "New", count: counts.new },
    { value: "reviewed", label: "Reviewed", count: counts.reviewed },
    { value: "resolved", label: "Resolved", count: counts.resolved },
  ];

  const emptyMessage = (() => {
    if (reports.length === 0) return "No reports yet.";
    if (query.trim()) return "No reports match that product or reporter.";
    if (statusFilter === "new") return "No new reports.";
    if (statusFilter === "reviewed") return "No reviewed reports.";
    if (statusFilter === "resolved") return "No resolved reports.";
    return "No reports match this filter.";
  })();

  return (
    <div className={cn("space-y-6", className)}>
      {showHeader ? (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-heading text-2xl font-semibold text-primary">
              Listing reports
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Shopper “Report listing” submissions — newest first. Not visible
              on the public marketplace.
            </p>
          </div>
          {openReports.length > 0 ? (
            <Badge className="bg-amber-100 font-normal text-amber-950">
              {openReports.length} new
            </Badge>
          ) : null}
        </div>
      ) : null}

      <Card className="overflow-hidden border-primary/20">
        <CardHeader className="border-b border-primary/10 bg-emerald-50/40">
          <CardTitle className="font-heading flex items-center gap-2">
            <Flag className="size-4 text-emerald-800" />
            Reports inbox
          </CardTitle>
          <CardDescription>
            Product, reason, details, reporter, and status. The product link
            opens the marketplace.
          </CardDescription>
          <div className="space-y-3 pt-3">
            <label htmlFor="admin-report-search" className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-primary/80">
                Search by product or reporter
              </span>
              <input
                id="admin-report-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by product or reporter"
                autoComplete="off"
                className="h-11 w-full rounded-lg border border-input bg-background px-3 text-base focus:outline-none focus:ring-2 focus:ring-ring sm:text-sm"
              />
            </label>
            <AdminFilterChips
              label="Report status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={filterOptions}
            />
            <p className="text-sm text-muted-foreground">
              {visible.length === 1 ? "1 report" : `${visible.length} reports`}
            </p>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {visible.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-muted-foreground">
              {emptyMessage}
            </p>
          ) : (
            <ul className="divide-y">
              {visible.map((report) => (
                <li
                  key={report.id}
                  className={`flex flex-col gap-4 border-l-4 px-4 py-4 sm:px-5 lg:flex-row lg:items-start lg:justify-between ${reportEdge(report.status)} ${reportTint(report.status)}`}
                >
                  <ReportBody report={report} />
                  <div className="flex w-full shrink-0 flex-col gap-2 lg:w-52">
                    <Button
                      nativeButton={false}
                      render={
                        <Link
                          href={`/marketplace?product=${encodeURIComponent(report.productId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        />
                      }
                      variant="outline"
                      className="h-11 min-h-11 w-full gap-1.5"
                    >
                      View product
                      <ExternalLink className="size-3.5 opacity-70" />
                    </Button>
                    <label
                      htmlFor={`report-status-${report.id}`}
                      className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
                    >
                      Update status
                    </label>
                    <select
                      id={`report-status-${report.id}`}
                      value={report.status}
                      onChange={(event) =>
                        setReportStatus(
                          report.id,
                          event.target.value as ReportStatus
                        )
                      }
                      className="h-11 w-full rounded-lg border border-input bg-background px-2.5 text-sm font-medium"
                    >
                      {STATUS_OPTIONS.map((status) => (
                        <option key={status} value={status}>
                          {REPORT_STATUS_LABELS[status]}
                        </option>
                      ))}
                    </select>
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
