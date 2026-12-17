"use client";

import {
  BookOpen,
  Download,
  PawPrint,
  Sun,
  TreePine,
  Waves,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { useAdminCauseContributions } from "@/components/admin/use-admin-cause-contributions";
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
import { ADMIN_EXPORT_CURRENCY } from "@/lib/admin-csv";
import { exportCausesCsv } from "@/lib/admin-export";
import {
  countAdminCauseFilters,
  countAdminCauseStatuses,
  filterAdminCauseGifts,
  splitRecentGifts,
  type AdminCauseFilter,
  type AdminCauseStatusFilter,
} from "@/lib/admin-cause-view";
import type { AdminCauseContribution } from "@/lib/admin-causes-ledger";
import {
  illustrativeUnitNote,
  listCauseProgrammes,
  setCauseActiveOnDonate,
  subscribeCauseActive,
} from "@/lib/cause-visibility";
import { formatCauseUnits, type Cause, type CauseId } from "@/lib/causes";

type CausesSubView = "programmes" | "ledger";

const CAUSE_ICONS: Record<Cause["icon"], LucideIcon> = {
  trees: TreePine,
  waves: Waves,
  paw: PawPrint,
  book: BookOpen,
  sun: Sun,
};

function formatWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso.slice(0, 16);
  }
}

function giftStatusBadge(status: AdminCauseContribution["status"]) {
  if (status === "pending") {
    return { label: "Pending", tone: "pending" as const };
  }
  return { label: "Recorded", tone: "approved" as const };
}

function GiftFacts({ row }: { row: AdminCauseContribution }) {
  return (
    <div className="mt-1 text-xs text-muted-foreground">
      <p>
        {row.units} unit{row.units === 1 ? "" : "s"} · {formatWhen(row.createdAt)}
      </p>
      <p className="break-all">{row.userEmail?.trim() || "guest"}</p>
    </div>
  );
}

export function AdminCausesPanel() {
  const [subView, setSubView] = useState<CausesSubView>("programmes");
  const { rows, totals, monthTotal } = useAdminCauseContributions();
  const [exportNote, setExportNote] = useState<string | null>(null);
  const [programmes, setProgrammes] = useState(() => listCauseProgrammes());
  const [causeFilter, setCauseFilter] = useState<AdminCauseFilter>("all");
  const [statusFilter, setStatusFilter] =
    useState<AdminCauseStatusFilter>("all");

  useEffect(() => {
    return subscribeCauseActive(() => setProgrammes(listCauseProgrammes()));
  }, []);

  const monthLabel = useMemo(
    () =>
      new Date().toLocaleDateString("en-GB", {
        month: "long",
        year: "numeric",
      }),
    []
  );

  const causeCounts = useMemo(
    () => countAdminCauseFilters(rows, statusFilter),
    [rows, statusFilter]
  );
  const statusCounts = useMemo(
    () => countAdminCauseStatuses(rows, causeFilter),
    [rows, causeFilter]
  );
  const filtered = useMemo(
    () => filterAdminCauseGifts(rows, causeFilter, statusFilter),
    [rows, causeFilter, statusFilter]
  );
  const { recent, earlier } = useMemo(
    () => splitRecentGifts(filtered),
    [filtered]
  );

  function handleExport() {
    const result = exportCausesCsv(rows);
    setExportNote(
      result.rowCount === 0
        ? `Downloaded ${result.filename} (headers only — no rows yet).`
        : `Downloaded ${result.filename} (${result.rowCount} row${result.rowCount === 1 ? "" : "s"}).`
    );
  }

  function toggleActive(id: (typeof programmes)[number]["id"], next: boolean) {
    setCauseActiveOnDonate(id, next);
    setProgrammes(listCauseProgrammes());
  }

  function selectCause(id: CauseId) {
    setCauseFilter((current) => (current === id ? "all" : id));
    setSubView("ledger");
  }

  const emptyGifts = (() => {
    if (rows.length === 0) return "No contributions yet.";
    if (causeFilter !== "all" && statusFilter !== "all") {
      return "No gifts match this cause and status.";
    }
    if (causeFilter !== "all") return "No gifts for this cause yet.";
    if (statusFilter === "pending") return "No pending gifts.";
    if (statusFilter === "recorded") return "No recorded gifts.";
    return "No gifts match this filter.";
  })();

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-heading text-2xl font-semibold text-primary">
            Causes
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {subView === "programmes"
              ? "Donate catalogue programmes — toggle which appear on /donate."
              : `Contribution ledger from Donate and checkout · ${ADMIN_EXPORT_CURRENCY}.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["programmes", "Programmes"],
              ["ledger", "Ledger"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubView(id)}
              className={`inline-flex min-h-11 items-center rounded-lg px-3.5 text-sm font-medium transition-colors ${
                subView === id
                  ? "bg-primary text-primary-foreground"
                  : "bg-background text-foreground/70 ring-1 ring-border hover:text-primary"
              }`}
            >
              {label}
            </button>
          ))}
          {subView === "ledger" ? (
            <Button
              type="button"
              variant="outline"
              className="h-11 min-h-11 shrink-0 gap-2"
              title="Exports the full ledger, including gifts hidden by the filter"
              onClick={handleExport}
            >
              <Download className="size-3.5" />
              Export CSV
            </Button>
          ) : null}
        </div>
      </div>

      {exportNote && subView === "ledger" ? (
        <p className="text-xs text-muted-foreground" role="status">
          {exportNote}
        </p>
      ) : null}

      <section aria-labelledby="admin-cause-totals" className="space-y-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3
              id="admin-cause-totals"
              className="font-heading text-lg font-semibold text-primary"
            >
              Cause totals
            </h3>
            <p className="text-xs text-muted-foreground">
              All-time donate and checkout gifts. This month £
              {monthTotal.toFixed(2)}. Choose a cause to see its gifts.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {totals.map((total) => {
            const programme = programmes.find((cause) => cause.id === total.id);
            const Icon = programme ? CAUSE_ICONS[programme.icon] : TreePine;
            const selected = causeFilter === total.id;
            return (
              <button
                key={total.id}
                type="button"
                aria-pressed={selected}
                onClick={() => selectCause(total.id)}
                className={`rounded-xl border p-3 text-left transition-colors ${
                  selected
                    ? "border-emerald-700 bg-emerald-50 ring-2 ring-emerald-700/30"
                    : "border-emerald-200/80 bg-white hover:bg-emerald-50/60"
                }`}
              >
                <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-emerald-900">
                  <Icon className="size-3.5" />
                  {total.name}
                </span>
                <span className="font-heading mt-1 block text-xl font-semibold tabular-nums text-primary sm:text-2xl">
                  £{total.amount.toFixed(2)}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {programme
                    ? formatCauseUnits(programme, total.units)
                    : `${total.units} units`}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {subView === "programmes" ? (
        <Card className="overflow-hidden border-primary/20">
          <CardHeader className="border-b border-primary/10 bg-emerald-50/40">
            <CardTitle className="font-heading flex items-center gap-2">
              <TreePine className="size-4 text-emerald-800" />
              Programmes
            </CardTitle>
            <CardDescription>
              Same catalogue as /donate (Trees, Ocean, Animals, Education,
              Climate). Off = hidden on /donate; ledger history stays.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <ul className="divide-y lg:hidden">
              {programmes.map((cause) => {
                const total = totals.find((row) => row.id === cause.id);
                return (
                  <li key={cause.id} className="space-y-3 px-4 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-base font-semibold text-primary">
                          {cause.name}
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {cause.tagline}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs font-semibold uppercase tracking-wide text-emerald-800">
                        {cause.activeOnDonate ? "On" : "Off"}
                      </span>
                    </div>
                    <p className="font-heading text-xl font-semibold tabular-nums text-primary">
                      £{(total?.amount ?? 0).toFixed(2)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatCauseUnits(cause, total?.units ?? 0)} ·{" "}
                      {illustrativeUnitNote(cause)}
                    </p>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={cause.activeOnDonate}
                        aria-label={`${cause.name} active on donate`}
                        onClick={() =>
                          toggleActive(cause.id, !cause.activeOnDonate)
                        }
                        className={`relative inline-flex h-11 w-16 shrink-0 items-center rounded-full transition-colors ${
                          cause.activeOnDonate ? "bg-emerald-700" : "bg-muted"
                        }`}
                      >
                        <span
                          className={`inline-block size-8 rounded-full bg-white shadow transition-transform ${
                            cause.activeOnDonate
                              ? "translate-x-7"
                              : "translate-x-1"
                          }`}
                        />
                      </button>
                      <span className="text-sm text-muted-foreground">
                        {cause.activeOnDonate
                          ? "Active on /donate"
                          : "Hidden on /donate"}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-border/80 bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Name</th>
                    <th className="px-4 py-3 font-medium">Short blurb</th>
                    <th className="px-4 py-3 font-medium">Recorded</th>
                    <th className="px-4 py-3 font-medium">Active on /donate</th>
                    <th className="px-4 py-3 font-medium">Unit note</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {programmes.map((cause) => {
                    const total = totals.find((row) => row.id === cause.id);
                    return (
                      <tr key={cause.id}>
                        <td className="px-4 py-4 font-semibold text-primary">
                          {cause.name}
                        </td>
                        <td className="max-w-xs px-4 py-4 text-muted-foreground">
                          {cause.tagline}
                        </td>
                        <td className="px-4 py-4">
                          <div className="font-semibold tabular-nums text-primary">
                            £{(total?.amount ?? 0).toFixed(2)}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {formatCauseUnits(cause, total?.units ?? 0)}
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={cause.activeOnDonate}
                            aria-label={`${cause.name} active on donate`}
                            onClick={() =>
                              toggleActive(cause.id, !cause.activeOnDonate)
                            }
                            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                              cause.activeOnDonate
                                ? "bg-emerald-700"
                                : "bg-muted"
                            }`}
                          >
                            <span
                              className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${
                                cause.activeOnDonate
                                  ? "translate-x-6"
                                  : "translate-x-1"
                              }`}
                            />
                          </button>
                          <span className="ml-2 text-xs text-muted-foreground">
                            {cause.activeOnDonate ? "On" : "Off"}
                          </span>
                        </td>
                        <td className="px-4 py-4 text-xs text-muted-foreground">
                          {illustrativeUnitNote(cause)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card className="border-emerald-200/80 bg-gradient-to-br from-emerald-50/70 via-cream to-white">
            <CardContent className="flex flex-wrap items-end justify-between gap-3 p-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800/70">
                  {monthLabel} total
                </p>
                <p className="font-heading mt-1 text-3xl font-semibold tabular-nums text-primary">
                  £{monthTotal.toFixed(2)}
                </p>
              </div>
              <p className="max-w-xs text-xs text-muted-foreground">
                Sum of donate and checkout gifts this calendar month (
                {ADMIN_EXPORT_CURRENCY}).
              </p>
            </CardContent>
          </Card>

          <div className="space-y-3">
            <AdminFilterChips
              label="Cause"
              value={causeFilter}
              onChange={setCauseFilter}
              options={[
                { value: "all", label: "All", count: causeCounts.all },
                { value: "trees", label: "Trees", count: causeCounts.trees },
                { value: "ocean", label: "Ocean", count: causeCounts.ocean },
                {
                  value: "animals",
                  label: "Animals",
                  count: causeCounts.animals,
                },
                {
                  value: "education",
                  label: "Education",
                  count: causeCounts.education,
                },
                {
                  value: "climate",
                  label: "Climate",
                  count: causeCounts.climate,
                },
              ]}
            />
            <AdminFilterChips
              label="Gift status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: "all", label: "All", count: statusCounts.all },
                {
                  value: "recorded",
                  label: "Recorded",
                  count: statusCounts.recorded,
                },
                {
                  value: "pending",
                  label: "Pending",
                  count: statusCounts.pending,
                },
              ]}
            />
          </div>

          <Card className="overflow-hidden border-primary/20">
            <CardHeader className="border-b border-primary/10 bg-emerald-50/40">
              <CardTitle className="font-heading flex items-center gap-2">
                <TreePine className="size-4 text-emerald-800" />
                Recent gifts
              </CardTitle>
              <CardDescription>
                Newest donate and checkout gifts
                {filtered.length > 0
                  ? ` · ${recent.length} of ${filtered.length}`
                  : ""}
                . Cause, amount, date, source, and status.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-4 sm:p-5">
              {filtered.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  {emptyGifts}
                </p>
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {recent.map((row) => {
                    const badge = giftStatusBadge(row.status);
                    return (
                      <li
                        key={row.id}
                        className={`rounded-xl border border-emerald-200/80 bg-white p-4 ${
                          row.status === "pending"
                            ? "border-l-4 border-l-amber-400"
                            : "border-l-4 border-l-emerald-600"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-heading text-base font-semibold text-primary">
                              {row.causeName}
                            </p>
                            <GiftFacts row={row} />
                          </div>
                          <p className="font-heading shrink-0 text-lg font-semibold tabular-nums text-primary">
                            £{row.amount.toFixed(2)}
                          </p>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <Badge variant="outline" className="capitalize">
                            {row.source}
                          </Badge>
                          <AdminStatusBadge
                            label={badge.label}
                            tone={badge.tone}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          {earlier.length > 0 ? (
            <Card className="overflow-hidden border-primary/20">
              <CardHeader className="border-b border-primary/10 bg-emerald-50/40">
                <CardTitle className="font-heading">Earlier gifts</CardTitle>
                <CardDescription>
                  {earlier.length} older gift
                  {earlier.length === 1 ? "" : "s"} in this filter
                </CardDescription>
              </CardHeader>
              <CardContent className="divide-y p-0">
                {earlier.map((row) => {
                  const badge = giftStatusBadge(row.status);
                  return (
                    <div
                      key={row.id}
                      className={`flex flex-col gap-2 border-l-4 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5 ${
                        row.status === "pending"
                          ? "border-l-amber-400"
                          : "border-l-emerald-600"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground">
                            {row.causeName}
                          </span>
                          <Badge variant="outline" className="capitalize">
                            {row.source}
                          </Badge>
                          <AdminStatusBadge
                            label={badge.label}
                            tone={badge.tone}
                          />
                        </div>
                        <GiftFacts row={row} />
                      </div>
                      <p className="shrink-0 font-semibold tabular-nums text-primary">
                        £{row.amount.toFixed(2)}
                      </p>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}
