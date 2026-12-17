"use client";

import {
  BarChart3,
  CheckCircle2,
  Download,
  Flag,
  HeartHandshake,
  ShoppingBag,
  Store,
  TreePine,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type MouseEvent } from "react";

import type { AdminPendingQueueState } from "@/components/admin/use-admin-pending-queue";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAuth } from "@/contexts/auth-context";
import { useModeration } from "@/contexts/moderation-context";
import { cn } from "@/lib/utils";
import {
  adminSellersHref,
  countKnownAccounts,
  type AdminSellersView,
} from "@/lib/admin-seller-shops";
import { ADMIN_EXPORT_CURRENCY } from "@/lib/admin-csv";
import {
  exportCausesCsv,
  exportIncomeSummaryCsv,
  exportMembersCsv,
} from "@/lib/admin-export";
import {
  countActiveAdminMembers,
  loadAdminMembers,
  subscribeAdminMembers,
  type AdminMemberRecord,
} from "@/lib/admin-members-ledger";
import {
  loadAdminCauseContributions,
  subscribeAdminCauses,
  sumAdminCausesThisMonth,
} from "@/lib/admin-causes-ledger";
import { SELLERS_STORAGE_KEY } from "@/lib/seller-storage";
import { readLeaValleyShopForAdmin } from "@/lib/lea-valley-admin";
import {
  formatVisitorCount,
  VISITOR_COUNTS_NOTE,
} from "@/lib/visitor-counts";

function StatTile({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Card className="border-border/70">
      <CardContent className="flex items-start gap-3 p-4 sm:p-5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-800/10 text-emerald-900">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          <p className="font-heading mt-0.5 text-2xl font-semibold tabular-nums text-primary">
            {value}
          </p>
          {hint ? (
            <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

export type OverviewNavigateTab =
  | "reports"
  | "members"
  | "causes"
  | "sellers";

type AdminOverviewPanelProps = {
  onNavigate: (
    tab: OverviewNavigateTab,
    shopUid?: string | null,
    sellersView?: AdminSellersView
  ) => void;
  pending: AdminPendingQueueState;
};

function PendingApprovalCard({
  icon: Icon,
  headline,
  detail,
  href,
  cta,
  onOpen,
}: {
  icon: LucideIcon;
  headline: string;
  detail: string;
  href: string;
  cta: string;
  onOpen: () => void;
}) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    // Let modified clicks open the deep link in a new tab.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    e.preventDefault();
    onOpen();
  };
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-amber-300/80 bg-amber-50 px-4 py-3.5 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-amber-200/60 text-amber-950">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 space-y-1">
          <p className="font-medium">{headline}</p>
          <p className="text-amber-900/85">{detail}</p>
        </div>
      </div>
      <a
        href={href}
        onClick={onClick}
        className={cn(buttonVariants(), "h-11 shrink-0 sm:h-9")}
      >
        {cta}
      </a>
    </div>
  );
}

export function AdminOverviewPanel({
  onNavigate,
  pending,
}: AdminOverviewPanelProps) {
  const { user } = useAuth();
  const { openReports } = useModeration();
  const {
    ready: applicationsReady,
    shops,
    shopCounts,
    queue: pendingQueue,
    summary: pendingSummary,
  } = pending;
  const [memberCount, setMemberCount] = useState(0);
  const [members, setMembers] = useState<AdminMemberRecord[]>([]);
  const [causesMonth, setCausesMonth] = useState(0);
  const [pendingHires, setPendingHires] = useState(0);
  const [leaShopUid, setLeaShopUid] = useState<string | null>(null);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const [visitorStats, setVisitorStats] = useState<{
    today: number;
    last7Days: number;
  } | null>(null);
  const [visitorState, setVisitorState] = useState<
    "loading" | "ready" | "error"
  >("loading");

  const knownAccounts = useMemo(
    () => countKnownAccounts(shops, members),
    [shops, members]
  );
  // Until Firestore applications load, shops are local-only and would undercount.
  const storesValue = applicationsReady ? String(shopCounts.total) : "…";
  const accountsValue = applicationsReady ? String(knownAccounts) : "…";
  const storesHint = [
    `${shopCounts.pending} awaiting`,
    `${pendingQueue.products.length} listings in review`,
    `${shopCounts.approved} approved`,
    `${shopCounts.paused} paused`,
    ...(shopCounts.demo > 0 ? [`${shopCounts.demo} demo`] : []),
  ].join(" · ");

  const refresh = () => {
    setMemberCount(countActiveAdminMembers());
    setMembers(loadAdminMembers());
    setCausesMonth(sumAdminCausesThisMonth());
    try {
      const lea = readLeaValleyShopForAdmin();
      setPendingHires(lea.pendingHires);
      setLeaShopUid(lea.uid);
    } catch (err) {
      console.warn("[admin] Pending hires count failed", err);
      setPendingHires(0);
      setLeaShopUid(null);
    }
  };

  const pendingListingsAlert = pendingSummary.listings;
  const singlePendingShopUid =
    pendingQueue.shops.length === 1 ? pendingQueue.shops[0].uid : null;

  const pendingTarget =
    pendingQueue.products[0]?.seller.uid ?? pendingQueue.shops[0]?.uid ?? null;

  useEffect(() => {
    const email = user?.email?.trim();
    if (!email) {
      setVisitorState("error");
      setVisitorStats(null);
      return;
    }
    let cancelled = false;
    setVisitorState("loading");
    void (async () => {
      try {
        const res = await fetch("/api/admin/visitors", {
          headers: { "x-admin-email": email },
          cache: "no-store",
        });
        const data = (await res.json().catch(() => null)) as {
          today?: unknown;
          last7Days?: unknown;
        } | null;
        if (cancelled) return;
        if (
          !res.ok ||
          !data ||
          typeof data.today !== "number" ||
          typeof data.last7Days !== "number"
        ) {
          setVisitorStats(null);
          setVisitorState("error");
          return;
        }
        setVisitorStats({ today: data.today, last7Days: data.last7Days });
        setVisitorState("ready");
      } catch {
        if (!cancelled) {
          setVisitorStats(null);
          setVisitorState("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.email]);

  useEffect(() => {
    refresh();
    const unsubM = subscribeAdminMembers(refresh);
    const unsubC = subscribeAdminCauses(refresh);
    const onStorage = (e: StorageEvent) => {
      if (e.key && e.key !== SELLERS_STORAGE_KEY) return;
      refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("forest-buddies-sellers-updated", refresh);
    return () => {
      unsubM();
      unsubC();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("forest-buddies-sellers-updated", refresh);
    };
  }, []);

  const links = useMemo(
    () =>
      [
        {
          id: "sellers" as const,
          label: "Stores",
          description: "Seller shops table",
          count: shopCounts.total,
        },
        {
          id: "reports" as const,
          label: "Reports",
          description: "Listing reports inbox",
          count: openReports.length,
        },
        {
          id: "members" as const,
          label: "Members",
          description: "Impact memberships",
          count: memberCount,
        },
        {
          id: "causes" as const,
          label: "Causes",
          description: "Tree & cause ledger",
          count: loadAdminCauseContributions().length,
        },
      ] as const,
    [openReports.length, memberCount, shopCounts.total]
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-heading text-2xl font-semibold text-primary">
            Overview
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Lean admin snapshot — zeros are fine until real activity lands.
            CSV exports use {ADMIN_EXPORT_CURRENCY}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11 gap-2 sm:h-9"
            onClick={() => {
              const r = exportCausesCsv();
              setExportNote(
                r.rowCount === 0
                  ? `Causes CSV: headers only (${r.filename}).`
                  : `Causes CSV: ${r.rowCount} rows (${r.filename}).`
              );
            }}
          >
            <Download className="size-3.5" />
            Export causes
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-11 gap-2 sm:h-9"
            onClick={() => {
              const r = exportMembersCsv();
              setExportNote(
                r.rowCount === 0
                  ? `Members CSV: headers only (${r.filename}).`
                  : `Members CSV: ${r.rowCount} rows (${r.filename}).`
              );
            }}
          >
            <Download className="size-3.5" />
            Export members
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="h-11 gap-2 sm:h-9"
            onClick={() => {
              const r = exportIncomeSummaryCsv();
              setExportNote(
                r.rowCount === 0
                  ? `Income summary: headers only (${r.filename}).`
                  : `Income summary: ${r.rowCount} rows (${r.filename}).`
              );
            }}
          >
            <Download className="size-3.5" />
            Income summary
          </Button>
        </div>
      </div>

      {applicationsReady ? (
        <div role="status" aria-live="polite">
          {pendingSummary.total > 0 ? (
            <div
              className={cn(
                "grid gap-3",
                pendingSummary.applications > 0 &&
                  pendingListingsAlert.total > 0 &&
                  "lg:grid-cols-2"
              )}
            >
              {pendingSummary.applicationsHeadline ? (
                <PendingApprovalCard
                  icon={Store}
                  headline={pendingSummary.applicationsHeadline}
                  detail="Review the shop on Admin → Sellers to Approve or Reject."
                  href={adminSellersHref({
                    view: "shops",
                    shop: singlePendingShopUid,
                  })}
                  cta={
                    pendingSummary.applications === 1
                      ? "Review application"
                      : "Review applications"
                  }
                  onOpen={() =>
                    onNavigate("sellers", singlePendingShopUid, "shops")
                  }
                />
              ) : null}
              {pendingListingsAlert.total > 0 ? (
                <PendingApprovalCard
                  icon={ShoppingBag}
                  headline={pendingListingsAlert.headline}
                  detail="Open Admin → Sellers → Listings to Approve or Reject."
                  href={adminSellersHref({ view: "listings" })}
                  cta="Review on Sellers"
                  onOpen={() => onNavigate("sellers", null, "listings")}
                />
              ) : null}
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-4 py-3 text-sm text-emerald-950">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-800" />
              <p>{pendingSummary.emptyHeadline}</p>
            </div>
          )}
        </div>
      ) : null}

      {exportNote ? (
        <p className="text-xs text-muted-foreground" role="status">
          {exportNote}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {pendingTarget ? (
          <button
            type="button"
            onClick={() => onNavigate("sellers", pendingTarget)}
            className="h-full w-full text-left"
          >
            <StatTile
              icon={Store}
              label="Stores"
              value={storesValue}
              hint={storesHint}
            />
          </button>
        ) : (
          <StatTile
            icon={Store}
            label="Stores"
            value={storesValue}
            hint={storesHint}
          />
        )}
        <button
          type="button"
          onClick={() => onNavigate("sellers", leaShopUid)}
          className="text-left"
        >
          <StatTile
            icon={Store}
            label="Pending hires"
            value={String(pendingHires)}
            hint="Lea Valley Cycle Hire"
          />
        </button>
        <StatTile
          icon={Users}
          label="Known accounts"
          value={accountsValue}
          hint="Unique sellers + members (by email, demo shops excluded)"
        />
        <StatTile
          icon={HeartHandshake}
          label="Active members"
          value={String(memberCount)}
          hint="Impact Member (ledger)"
        />
        <StatTile
          icon={Flag}
          label="New listing reports"
          value={String(openReports.length)}
          hint="Awaiting review"
        />
        <StatTile
          icon={TreePine}
          label="Causes this month"
          value={`£${causesMonth.toFixed(2)}`}
          hint={`Donate + checkout · ${ADMIN_EXPORT_CURRENCY}`}
        />
      </div>

      <section
        aria-labelledby="admin-overview-analytics"
        aria-describedby="admin-overview-visitor-note"
        className="space-y-3"
      >
        <h3
          id="admin-overview-analytics"
          className="font-heading text-lg font-semibold text-primary"
        >
          Visitors
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <StatTile
            icon={BarChart3}
            label="Today's visitors"
            value={
              visitorState === "ready" && visitorStats
                ? formatVisitorCount(visitorStats.today)
                : visitorState === "loading"
                  ? "…"
                  : "—"
            }
            hint={
              visitorState === "error"
                ? "Could not load"
                : "Unique browsers · London day"
            }
          />
          <StatTile
            icon={BarChart3}
            label="Last 7 days visitors"
            value={
              visitorState === "ready" && visitorStats
                ? formatVisitorCount(visitorStats.last7Days)
                : visitorState === "loading"
                  ? "…"
                  : "—"
            }
            hint={
              visitorState === "error" ? "Could not load" : "Includes today"
            }
          />
        </div>
        <p
          id="admin-overview-visitor-note"
          className="text-xs text-muted-foreground"
        >
          {VISITOR_COUNTS_NOTE}
        </p>
      </section>

      <Card className="border-primary/15">
        <CardHeader className="pb-3">
          <CardTitle className="font-heading text-lg">Quick links</CardTitle>
          <CardDescription>
            Jump to Stores, Reports, Members, or the causes ledger.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {links.map((link) => (
            <button
              key={link.id}
              type="button"
              onClick={() => onNavigate(link.id)}
              className="flex min-h-14 flex-col items-start rounded-xl border border-border/70 bg-white/80 px-3.5 py-3 text-left transition-colors hover:border-emerald-300 hover:bg-emerald-50/50"
            >
              <span className="flex w-full items-center justify-between gap-2">
                <span className="font-medium text-primary">{link.label}</span>
                <Badge variant="secondary" className="tabular-nums">
                  {link.count}
                </Badge>
              </span>
              <span className="mt-0.5 text-xs text-muted-foreground">
                {link.description}
              </span>
            </button>
          ))}
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        Prefer a focused reports page?{" "}
        <Link
          href="/admin/reports"
          className="font-medium text-primary underline-offset-2 hover:underline"
        >
          Open /admin/reports
        </Link>
        .
      </p>
    </div>
  );
}
