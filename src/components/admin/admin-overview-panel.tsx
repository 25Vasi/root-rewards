"use client";

import {
  BarChart3,
  BookOpen,
  CheckCircle2,
  CreditCard,
  Download,
  Flag,
  HeartHandshake,
  MousePointerClick,
  Package,
  PawPrint,
  PoundSterling,
  Receipt,
  ShoppingBag,
  Store,
  Sun,
  TreePine,
  Users,
  Waves,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type MouseEvent } from "react";

import { useAdminCauseContributions } from "@/components/admin/use-admin-cause-contributions";
import type { AdminPendingQueueState } from "@/components/admin/use-admin-pending-queue";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { ADMIN_CAUSES_HREF } from "@/lib/admin-causes-ledger";
import { AMAZON_CLICK_COUNTS_NOTE } from "@/lib/amazon-click-counts";
import { formatCauseUnits, getCause, type Cause } from "@/lib/causes";
import { SELLERS_STORAGE_KEY } from "@/lib/seller-storage";
import { readLeaValleyShopForAdmin } from "@/lib/lea-valley-admin";
import {
  buildAdminRecentActivity,
  parseSignupResponse,
  type AdminActivityEvent,
  type AdminSignupRow,
} from "@/lib/admin-recent-activity";
import {
  formatVisitorCount,
  visitorCountValue,
  VISITOR_COUNTS_NOTE,
} from "@/lib/visitor-counts";
import {
  ADMIN_ORDERS_HREF,
  formatAdminGbp,
  overviewSearchHitHref,
  overviewUsersFromSources,
  parseAdminUserSearchResponse,
  searchAdminOverview,
  summarizeAdminSales,
  type AdminSalesSummary,
  type AdminUserEmailRecord,
  type OverviewSearchHit,
} from "@/lib/admin-overview-search";
import {
  AMAZON_AFFILIATE_EARNINGS_PLACEHOLDER,
  PLATFORM_FEE_OVERVIEW,
  PLATFORM_FIXED_COSTS,
  sumKnownPlatformCostsGbp,
} from "@/lib/admin-platform-finances";

function StatTile({
  icon: Icon,
  label,
  value,
  hint,
  className,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
  className?: string;
}) {
  return (
    <Card className={cn("border-border/70", className)}>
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
  | "sellers"
  | "orders"
  | "users";

type DirectoryUser = {
  id: string;
  email: string;
  name?: string | null;
};

type AdminOverviewPanelProps = {
  onNavigate: (
    tab: OverviewNavigateTab,
    shopUid?: string | null,
    sellersView?: AdminSellersView
  ) => void;
  pending: AdminPendingQueueState;
  /** Users tab roster, searched by email. */
  directoryUsers?: DirectoryUser[];
  /** Amazon affiliate products currently in the admin catalog. */
  amazonListedCount?: number;
  /** Amazon rows with title, photo, and GBP price. */
  amazonFullCount?: number;
  /** Amazon rows missing title, photo, or price. */
  amazonPartialCount?: number;
  /** True while the catalog is still loading. */
  amazonListedLoading?: boolean;
};

function preferInAppNavigation(
  event: MouseEvent<HTMLAnchorElement>,
  onOpen: () => void
) {
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return;
  }
  event.preventDefault();
  onOpen();
}

const CAUSE_TILE_ICONS: Record<Cause["icon"], LucideIcon> = {
  trees: TreePine,
  waves: Waves,
  paw: PawPrint,
  book: BookOpen,
  sun: Sun,
};

function visitorTileValue(
  state: "loading" | "ready" | "error",
  value: number | undefined
) {
  if (state === "loading") return "…";
  return formatVisitorCount(value ?? 0);
}

function formatActivityWhen(iso: string) {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return "";
  return new Date(time).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function LinkedStatTile({
  href,
  onOpen,
  icon,
  label,
  value,
  hint,
}: {
  href: string;
  onOpen: () => void;
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <a
      href={href}
      onClick={(event) => preferInAppNavigation(event, onOpen)}
      className="group block h-full rounded-xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <StatTile
        icon={icon}
        label={label}
        value={value}
        hint={hint}
        className="h-full transition-colors group-hover:border-emerald-300 group-hover:bg-emerald-50/40"
      />
    </a>
  );
}

function ActivityRow({
  item,
  onOpen,
}: {
  item: AdminActivityEvent;
  onOpen: () => void;
}) {
  const href =
    item.shopUid && item.kind !== "signup"
      ? adminSellersHref({
          view: item.kind === "product" ? "listings" : "shops",
          shop: item.shopUid,
        })
      : null;
  const when = formatActivityWhen(item.at);
  return (
    <li className="flex items-baseline justify-between gap-3 border-b border-border/60 py-2.5 last:border-b-0">
      {href ? (
        <a
          href={href}
          onClick={(event) => preferInAppNavigation(event, onOpen)}
          className="min-w-0 font-medium text-primary underline-offset-2 hover:underline"
        >
          {item.label}
        </a>
      ) : (
        <span className="min-w-0 font-medium text-primary">{item.label}</span>
      )}
      {when ? (
        <time
          dateTime={item.at}
          className="shrink-0 text-xs text-muted-foreground tabular-nums"
        >
          {when}
        </time>
      ) : null}
    </li>
  );
}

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
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    preferInAppNavigation(event, onOpen);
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
  directoryUsers = [],
  amazonListedCount = 0,
  amazonFullCount = 0,
  amazonPartialCount = 0,
  amazonListedLoading = false,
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
  const {
    rows: causeRows,
    totals: causeTotals,
    monthTotal: causesMonth,
  } = useAdminCauseContributions();
  const [pendingHires, setPendingHires] = useState(0);
  const [leaShopUid, setLeaShopUid] = useState<string | null>(null);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const [visitorStats, setVisitorStats] = useState<{
    today: number;
    last7Days: number;
  }>({ today: 0, last7Days: 0 });
  const [visitorState, setVisitorState] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [amazonClicks, setAmazonClicks] = useState<{
    today: number;
    last7Days: number;
  }>({ today: 0, last7Days: 0 });
  const [amazonState, setAmazonState] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [signups, setSignups] = useState<AdminSignupRow[]>([]);
  const [signupState, setSignupState] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [sales, setSales] = useState<AdminSalesSummary>({
    totalOrders: 0,
    totalSalesGbp: 0,
  });
  const [salesState, setSalesState] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [remoteUsers, setRemoteUsers] = useState<AdminUserEmailRecord[]>([]);
  const [userSearchState, setUserSearchState] = useState<
    "idle" | "loading" | "ready"
  >("idle");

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
  const attentionTotal =
    pendingSummary.applications +
    pendingListingsAlert.total +
    openReports.length;

  const pendingTarget =
    pendingQueue.products[0]?.seller.uid ?? pendingQueue.shops[0]?.uid ?? null;

  useEffect(() => {
    const email = user?.email?.trim();
    if (!email) {
      setVisitorStats({ today: 0, last7Days: 0 });
      setVisitorState("error");
      setAmazonClicks({ today: 0, last7Days: 0 });
      setAmazonState("error");
      setSignups([]);
      setSignupState("error");
      return;
    }
    let cancelled = false;
    setVisitorState("loading");
    setAmazonState("loading");
    setSignupState("loading");
    const headers = { "x-admin-email": email };
    void (async () => {
      try {
        const res = await fetch("/api/admin/visitors", {
          headers,
          cache: "no-store",
        });
        const data = (await res.json().catch(() => null)) as {
          today?: unknown;
          last7Days?: unknown;
        } | null;
        if (cancelled) return;
        setVisitorStats({
          today: visitorCountValue(data?.today),
          last7Days: visitorCountValue(data?.last7Days),
        });
        setVisitorState(res.ok ? "ready" : "error");
      } catch {
        if (!cancelled) {
          setVisitorStats({ today: 0, last7Days: 0 });
          setVisitorState("error");
        }
      }
    })();
    void (async () => {
      try {
        const res = await fetch("/api/admin/amazon-clicks", {
          headers,
          cache: "no-store",
        });
        const data = (await res.json().catch(() => null)) as {
          today?: unknown;
          last7Days?: unknown;
        } | null;
        if (cancelled) return;
        setAmazonClicks({
          today: visitorCountValue(data?.today),
          last7Days: visitorCountValue(data?.last7Days),
        });
        setAmazonState(res.ok ? "ready" : "error");
      } catch {
        if (!cancelled) {
          setAmazonClicks({ today: 0, last7Days: 0 });
          setAmazonState("error");
        }
      }
    })();
    void (async () => {
      try {
        const res = await fetch("/api/admin/signups", {
          headers,
          cache: "no-store",
        });
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        setSignups(res.ok ? parseSignupResponse(data) : []);
        setSignupState(res.ok ? "ready" : "error");
      } catch {
        if (!cancelled) {
          setSignups([]);
          setSignupState("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.email]);

  useEffect(() => {
    const email = user?.email?.trim();
    if (!email) {
      setSales(summarizeAdminSales([]));
      setSalesState("error");
      return;
    }
    let cancelled = false;
    setSalesState("loading");
    void (async () => {
      try {
        const res = await fetch("/api/admin/orders", {
          headers: { "x-admin-email": email },
          cache: "no-store",
        });
        const data = (await res.json().catch(() => null)) as {
          orders?: unknown;
        } | null;
        if (cancelled) return;
        setSales(summarizeAdminSales(res.ok ? data?.orders : []));
        setSalesState(res.ok ? "ready" : "error");
      } catch {
        if (!cancelled) {
          setSales(summarizeAdminSales([]));
          setSalesState("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.email]);

  useEffect(() => {
    const q = searchQuery.trim();
    setRemoteUsers([]);
    if (q.length < 2) {
      setUserSearchState("idle");
      return;
    }
    const email = user?.email?.trim();
    if (!email) {
      setUserSearchState("idle");
      return;
    }
    let cancelled = false;
    setUserSearchState("loading");
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch(
            `/api/admin/users?q=${encodeURIComponent(q)}`,
            {
              headers: { "x-admin-email": email },
              cache: "no-store",
            }
          );
          const data = await res.json().catch(() => null);
          if (cancelled) return;
          setRemoteUsers(res.ok ? parseAdminUserSearchResponse(data) : []);
          setUserSearchState("ready");
        } catch {
          if (!cancelled) {
            setRemoteUsers([]);
            setUserSearchState("ready");
          }
        }
      })();
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, user?.email]);

  const recentActivity = useMemo(
    () =>
      buildAdminRecentActivity({
        signups,
        shops: applicationsReady ? shops : [],
      }),
    [signups, shops, applicationsReady]
  );
  const activitySettled = applicationsReady && signupState !== "loading";
  const pendingApplicationsValue = applicationsReady
    ? String(pendingSummary.applications)
    : "…";
  const pendingProductsValue = applicationsReady
    ? String(pendingQueue.products.length)
    : "…";
  const treesTotal = causeTotals.find((row) => row.id === "trees") ?? {
    id: "trees" as const,
    name: "Trees",
    units: 0,
    amount: 0,
  };
  const treesCause = getCause("trees");
  const ordersValue =
    salesState === "loading" ? "…" : String(sales.totalOrders);
  const salesValue =
    salesState === "loading" ? "…" : formatAdminGbp(sales.totalSalesGbp);
  const salesHint = salesState === "error" ? "Could not load" : "GBP";
  const amazonListedValue = amazonListedLoading
    ? "…"
    : formatVisitorCount(amazonListedCount);
  const amazonFullValue = amazonListedLoading
    ? "…"
    : formatVisitorCount(amazonFullCount);
  const amazonPartialValue = amazonListedLoading
    ? "…"
    : formatVisitorCount(amazonPartialCount);
  const affiliateEarnings = AMAZON_AFFILIATE_EARNINGS_PLACEHOLDER;
  const knownFixedCosts = sumKnownPlatformCostsGbp();
  const fixedCostsValue =
    knownFixedCosts == null ? "TBD" : formatAdminGbp(knownFixedCosts);
  const searchableUsers = useMemo(
    () =>
      overviewUsersFromSources({
        shops,
        members,
        directory: directoryUsers,
        remote: remoteUsers,
      }),
    [shops, members, directoryUsers, remoteUsers]
  );
  const searchHits = useMemo(
    () => searchAdminOverview(searchQuery, shops, searchableUsers),
    [searchQuery, shops, searchableUsers]
  );
  const trimmedSearch = searchQuery.trim();

  const openSearchHit = (hit: OverviewSearchHit) => {
    if (hit.target === "sellers") {
      onNavigate("sellers", hit.shopUid, "shops");
      return;
    }
    onNavigate(hit.target);
  };

  useEffect(() => {
    refresh();
    const unsubM = subscribeAdminMembers(refresh);
    const onStorage = (e: StorageEvent) => {
      if (e.key && e.key !== SELLERS_STORAGE_KEY) return;
      refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("forest-buddies-sellers-updated", refresh);
    return () => {
      unsubM();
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
          count: causeRows.length,
        },
      ] as const,
    [openReports.length, memberCount, shopCounts.total, causeRows.length]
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
              const r = exportCausesCsv(causeRows);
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
              const r = exportIncomeSummaryCsv(causeRows);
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

      {applicationsReady || openReports.length > 0 ? (
        <section
          aria-labelledby="admin-overview-attention"
          className="space-y-3"
          role="status"
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h3
              id="admin-overview-attention"
              className="font-heading text-lg font-semibold text-primary"
            >
              Needs attention
            </h3>
            {attentionTotal > 0 ? (
              <Badge className="bg-amber-100 text-amber-950 tabular-nums">
                {attentionTotal}
              </Badge>
            ) : applicationsReady ? (
              <Badge
                variant="secondary"
                className="bg-emerald-100 text-emerald-900"
              >
                Clear
              </Badge>
            ) : null}
          </div>
          {attentionTotal > 0 ? (
            <div
              className={cn(
                "grid gap-3",
                attentionTotal > 1 && "lg:grid-cols-2"
              )}
            >
              {applicationsReady && pendingSummary.applicationsHeadline ? (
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
              {applicationsReady && pendingListingsAlert.total > 0 ? (
                <PendingApprovalCard
                  icon={ShoppingBag}
                  headline={pendingListingsAlert.headline}
                  detail="Open Admin → Sellers → Listings to Approve or Reject."
                  href={adminSellersHref({ view: "listings" })}
                  cta="Review on Sellers"
                  onOpen={() => onNavigate("sellers", null, "listings")}
                />
              ) : null}
              {openReports.length > 0 ? (
                <PendingApprovalCard
                  icon={Flag}
                  headline={
                    openReports.length === 1
                      ? "1 listing report waiting for review"
                      : `${openReports.length} listing reports waiting for review`
                  }
                  detail="Open Admin → Reports to resolve or dismiss."
                  href="/admin?tab=reports"
                  cta={
                    openReports.length === 1
                      ? "Review report"
                      : "Review reports"
                  }
                  onOpen={() => onNavigate("reports")}
                />
              ) : null}
            </div>
          ) : applicationsReady ? (
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-4 py-3 text-sm text-emerald-950">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-800" />
              <p>
                All caught up — no seller applications, listings, or reports
                waiting for review
              </p>
            </div>
          ) : null}
        </section>
      ) : null}

      {exportNote ? (
        <p className="text-xs text-muted-foreground" role="status">
          {exportNote}
        </p>
      ) : null}

      <section aria-labelledby="admin-overview-pending" className="space-y-3">
        <h3
          id="admin-overview-pending"
          className="font-heading text-lg font-semibold text-primary"
        >
          Pending at a glance
        </h3>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <LinkedStatTile
            icon={Store}
            label="Seller applications"
            value={pendingApplicationsValue}
            hint={
              applicationsReady && pendingSummary.applications > 0
                ? "Needs review · Open Sellers"
                : "Open Sellers"
            }
            href={adminSellersHref({ view: "shops" })}
            onOpen={() => onNavigate("sellers", null, "shops")}
          />
          <LinkedStatTile
            icon={ShoppingBag}
            label="Products awaiting approval"
            value={pendingProductsValue}
            hint={
              applicationsReady && pendingQueue.products.length > 0
                ? "Needs review · Sellers → Listings"
                : "Open Sellers → Listings"
            }
            href={adminSellersHref({ view: "listings" })}
            onOpen={() => onNavigate("sellers", null, "listings")}
          />
          <LinkedStatTile
            icon={Flag}
            label="Listing reports"
            value={String(openReports.length)}
            hint={
              openReports.length > 0
                ? "Needs review · Open Reports"
                : "Open Reports"
            }
            href="/admin?tab=reports"
            onOpen={() => onNavigate("reports")}
          />
        </div>
      </section>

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
        <LinkedStatTile
          icon={TreePine}
          label="Causes this month"
          value={`£${causesMonth.toFixed(2)}`}
          hint={`Donate + checkout · ${ADMIN_EXPORT_CURRENCY}`}
          href={ADMIN_CAUSES_HREF}
          onOpen={() => onNavigate("causes")}
        />
      </div>

      <section aria-labelledby="admin-overview-causes" className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3
              id="admin-overview-causes"
              className="font-heading text-lg font-semibold text-primary"
            >
              Trees and causes
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              {`Donate and checkout gifts, all time. Causes this month £${causesMonth.toFixed(2)}.`}
            </p>
          </div>
          <Link
            href={ADMIN_CAUSES_HREF}
            onClick={(event) =>
              preferInAppNavigation(event, () => onNavigate("causes"))
            }
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-11 shrink-0 sm:h-9"
            )}
          >
            Causes
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <StatTile
            icon={TreePine}
            label="Trees funded"
            value={formatVisitorCount(treesTotal?.units ?? 0)}
            hint={
              treesCause
                ? `${formatCauseUnits(treesCause, treesTotal.units)} · £${treesTotal.amount.toFixed(2)}`
                : `£${treesTotal.amount.toFixed(2)}`
            }
          />
          {causeTotals
            .filter((row) => row.id !== "trees")
            .map((row) => {
              const cause = getCause(row.id);
              if (!cause) return null;
              return (
                <StatTile
                  key={row.id}
                  icon={CAUSE_TILE_ICONS[cause.icon]}
                  label={cause.name}
                  value={`£${row.amount.toFixed(2)}`}
                  hint={formatCauseUnits(cause, row.units)}
                />
              );
            })}
        </div>
      </section>

      <section aria-labelledby="admin-overview-sales" className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <h3
            id="admin-overview-sales"
            className="font-heading text-lg font-semibold text-primary"
          >
            Sales
          </h3>
          <Link
            href={ADMIN_ORDERS_HREF}
            onClick={(event) =>
              preferInAppNavigation(event, () => onNavigate("orders"))
            }
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-11 shrink-0 sm:h-9"
            )}
          >
            Orders
          </Link>
        </div>
        <Card className="border-border/70">
          <CardContent className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Total orders
              </p>
              <p className="font-heading mt-0.5 text-2xl font-semibold tabular-nums text-primary">
                {ordersValue}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {salesState === "error" ? "Could not load" : "Marketplace orders"}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Total sales GBP
              </p>
              <p className="font-heading mt-0.5 text-2xl font-semibold tabular-nums text-primary">
                {salesValue}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{salesHint}</p>
            </div>
          </CardContent>
        </Card>
      </section>

      <section
        aria-labelledby="admin-overview-analytics"
        aria-describedby="admin-overview-visitor-note"
        className="space-y-3"
      >
        <div>
          <h3
            id="admin-overview-analytics"
            className="font-heading text-lg font-semibold text-primary"
          >
            Visitors
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Unique browsers on public pages. Today is the current London day.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <StatTile
            icon={BarChart3}
            label="Today's visitors"
            value={visitorTileValue(visitorState, visitorStats.today)}
            hint={
              visitorState === "error"
                ? "Could not load"
                : "Unique browsers today · Europe/London"
            }
          />
          <StatTile
            icon={BarChart3}
            label="Last 7 days visitors"
            value={visitorTileValue(visitorState, visitorStats.last7Days)}
            hint={
              visitorState === "error"
                ? "Could not load"
                : "Rolling 7 London days, including today"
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

      <section
        aria-labelledby="admin-overview-amazon"
        aria-describedby="admin-overview-amazon-note"
        className="space-y-3"
      >
        <div>
          <h3
            id="admin-overview-amazon"
            className="font-heading text-lg font-semibold text-primary"
          >
            Amazon
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Catalog size, listing completeness, and Shop Amazon UK click-throughs.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <StatTile
            icon={Package}
            label="Amazon products listed"
            value={amazonListedValue}
            hint="Affiliate rows on Admin → Products"
          />
          <StatTile
            icon={Package}
            label="Full details"
            value={amazonFullValue}
            hint="Title, photo, and GBP price"
          />
          <StatTile
            icon={Package}
            label="Partial or fallback"
            value={amazonPartialValue}
            hint="Missing title, photo, or price"
          />
          <StatTile
            icon={MousePointerClick}
            label="Today's Amazon clicks"
            value={visitorTileValue(amazonState, amazonClicks.today)}
            hint={
              amazonState === "error"
                ? "Could not load"
                : "Shop Amazon UK clicks today"
            }
          />
          <StatTile
            icon={MousePointerClick}
            label="Last 7 days Amazon clicks"
            value={visitorTileValue(amazonState, amazonClicks.last7Days)}
            hint={
              amazonState === "error"
                ? "Could not load"
                : "Includes today"
            }
          />
        </div>
        <Card
          className="border-border/70"
          aria-labelledby="admin-overview-amazon-earnings"
        >
          <CardContent className="flex items-start gap-3 p-4 sm:p-5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-800/10 text-emerald-900">
              <PoundSterling className="size-4" />
            </span>
            <div className="min-w-0">
              <p
                id="admin-overview-amazon-earnings"
                className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
              >
                Amazon affiliate earnings
              </p>
              <p className="font-heading mt-0.5 text-2xl font-semibold tabular-nums text-primary">
                {formatAdminGbp(affiliateEarnings.amountGbp)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {affiliateEarnings.statusLabel} · {affiliateEarnings.connectNote}
              </p>
            </div>
          </CardContent>
        </Card>
        <p
          id="admin-overview-amazon-note"
          className="text-xs text-muted-foreground"
        >
          {AMAZON_CLICK_COUNTS_NOTE}
        </p>
      </section>

      <section
        aria-labelledby="admin-overview-platform-finances"
        className="space-y-3"
      >
        <div>
          <h3
            id="admin-overview-platform-finances"
            className="font-heading text-lg font-semibold text-primary"
          >
            Platform finances
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Forest Buddies fee, fixed running costs, and a simple payment
            schedule. Placeholders until invoices are connected.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <StatTile
            icon={Receipt}
            label="Platform fee"
            value={`${PLATFORM_FEE_OVERVIEW.percent}%`}
            hint={`${PLATFORM_FEE_OVERVIEW.label} · ${PLATFORM_FEE_OVERVIEW.hint}`}
          />
          <StatTile
            icon={CreditCard}
            label="Fixed costs / subscriptions"
            value={fixedCostsValue}
            hint={
              knownFixedCosts == null
                ? "Amounts TBD · see schedule below"
                : "Known lines total · GBP"
            }
          />
        </div>
        <Card className="border-border/70">
          <CardHeader className="pb-2">
            <CardTitle className="font-heading text-base">
              Cost schedule
            </CardTitle>
            <CardDescription>
              Monthly and yearly running costs with next payment notes.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 pb-4 sm:px-5 sm:pb-5">
            <ul className="divide-y divide-border/60">
              {PLATFORM_FIXED_COSTS.map((line) => (
                <li
                  key={line.id}
                  className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-primary">{line.label}</p>
                    <p className="text-xs capitalize text-muted-foreground">
                      {line.cadence}
                      {" · "}
                      {line.nextPaymentNote}
                    </p>
                  </div>
                  <p className="shrink-0 font-heading text-base font-semibold tabular-nums text-primary">
                    {line.amountGbp == null
                      ? "TBD"
                      : formatAdminGbp(line.amountGbp)}
                  </p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="admin-overview-activity" className="space-y-3">
        <h3
          id="admin-overview-activity"
          className="font-heading text-lg font-semibold text-primary"
        >
          Recent activity
        </h3>
        <Card className="border-primary/15">
          <CardContent className="px-4 py-1 sm:px-5">
            {recentActivity.length > 0 ? (
              <ul>
                {recentActivity.map((item) => (
                  <ActivityRow
                    key={item.id}
                    item={item}
                    onOpen={() => {
                      if (!item.shopUid || item.kind === "signup") return;
                      onNavigate(
                        "sellers",
                        item.shopUid,
                        item.kind === "product" ? "listings" : "shops"
                      );
                    }}
                  />
                ))}
              </ul>
            ) : activitySettled ? (
              <p className="py-3 text-sm text-muted-foreground">
                No recent sign-ups, applications, or products.
              </p>
            ) : (
              <p className="py-3 text-sm text-muted-foreground">
                Loading recent activity…
              </p>
            )}
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="admin-overview-search" className="space-y-3">
        <h3
          id="admin-overview-search"
          className="font-heading text-lg font-semibold text-primary"
        >
          Quick search
        </h3>
        <Card className="border-primary/15">
          <CardHeader className="pb-3">
            <CardDescription>
              Shops by name, or users by email.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Input
              aria-label="Search shops by name or users by email"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Shop name or user email"
              autoComplete="off"
            />
            {trimmedSearch.length >= 2 ? (
              <div aria-live="polite">
                {searchHits.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {userSearchState === "loading"
                      ? "Searching accounts…"
                      : "No matching shops or users."}
                  </p>
                ) : (
                  <ul
                    id="admin-overview-search-results"
                    className="divide-y overflow-hidden rounded-xl border border-border/70"
                  >
                    {searchHits.map((hit) => (
                      <li key={hit.id}>
                        <Link
                          href={overviewSearchHitHref(hit)}
                          onClick={(event) =>
                            preferInAppNavigation(event, () => openSearchHit(hit))
                          }
                          className="flex min-h-14 items-center gap-3 px-3.5 py-3 transition-colors hover:bg-emerald-50/50"
                        >
                          <Badge variant="secondary">
                            {hit.kind === "shop" ? "Shop" : "User"}
                          </Badge>
                          <span className="min-w-0">
                            <span className="block truncate font-medium text-primary">
                              {hit.title}
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {hit.subtitle}
                            </span>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : trimmedSearch.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                Type at least 2 characters.
              </p>
            ) : null}
          </CardContent>
        </Card>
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
