"use client";

import { Loader2, Package, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  AdminFilterChips,
  AdminStatusBadge,
} from "@/components/admin/admin-status-controls";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAuth } from "@/contexts/auth-context";
import {
  adminOrderBadge,
  adminOrderStatusBucket,
  matchesAdminOrderSearch,
  matchesAdminOrderStatus,
  mergeAdminOrderRows,
  type AdminOrderStatusFilter,
} from "@/lib/admin-order-filters";
import { formatAdminGbp, summarizeAdminSales } from "@/lib/admin-overview-search";

type AdminOrderRow = {
  id: string;
  orderNumber: string;
  customerEmail: string | null;
  amountTotalCents: number;
  currency: string;
  status: string;
  kind: string;
  itemCount: number;
  fulfilledAt: string;
  source: "local" | "stripe";
};

function formatMoney(cents: number, currency: string): string {
  const amount = (cents / 100).toFixed(2);
  const cur = currency.toLowerCase();
  if (cur === "gbp") return `£${amount}`;
  if (cur === "usd") return `$${amount}`;
  return `${amount} ${currency.toUpperCase()}`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-GB", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso.slice(0, 16);
  }
}

function orderEdge(status: string): string {
  const bucket = adminOrderStatusBucket(status);
  if (bucket === "pending") return "border-l-amber-400";
  if (bucket === "cancelled") return "border-l-stone-300";
  return "border-l-emerald-600";
}

function orderTint(status: string): string {
  return adminOrderStatusBucket(status) === "pending" ? "bg-amber-50/40" : "";
}

function OrderIdentity({ order }: { order: AdminOrderRow }) {
  return (
    <div className="min-w-0">
      <div className="text-base font-semibold text-primary">
        {order.orderNumber}
      </div>
      <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
        {order.id}
      </div>
    </div>
  );
}

function OrderMeta({ order }: { order: AdminOrderRow }) {
  return (
    <div className="text-sm text-muted-foreground">
      <div className="break-all text-foreground">
        {order.customerEmail ?? "email missing"}
      </div>
      <div className="mt-1 text-xs">
        {formatDate(order.fulfilledAt)}
        {order.itemCount > 0
          ? ` · ${order.itemCount} line${order.itemCount === 1 ? "" : "s"}`
          : ""}
        {order.source === "stripe" ? " · Stripe" : ""}
      </div>
    </div>
  );
}

export function AdminOrdersPanel() {
  const { user } = useAuth();
  const [paid, setPaid] = useState<AdminOrderRow[]>([]);
  const [inactive, setInactive] = useState<AdminOrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [keyMode, setKeyMode] = useState<"test" | "live" | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<AdminOrderStatusFilter>("all");

  const load = useCallback(async () => {
    const email = user?.email?.trim();
    if (!email) {
      setError("Sign in as admin to load orders.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/orders?email=${encodeURIComponent(email)}&scope=all`,
        {
          headers: { "x-admin-email": email },
          cache: "no-store",
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        orders?: AdminOrderRow[];
        inactive?: AdminOrderRow[];
        keyMode?: "test" | "live" | null;
        error?: string;
        stripeError?: string;
      };
      if (!res.ok) {
        setError(
          [data.error ?? "Could not load orders.", data.stripeError]
            .filter(Boolean)
            .join(" ")
        );
        setPaid([]);
        setInactive([]);
        return;
      }
      setPaid(data.orders ?? []);
      setInactive(data.inactive ?? []);
      setKeyMode(data.keyMode ?? null);
    } catch {
      setError("Could not load orders.");
      setPaid([]);
      setInactive([]);
    } finally {
      setLoading(false);
    }
  }, [user?.email]);

  useEffect(() => {
    void load();
  }, [load]);

  const orders = useMemo(
    () => mergeAdminOrderRows(paid, inactive),
    [inactive, paid]
  );

  const searched = useMemo(
    () => orders.filter((order) => matchesAdminOrderSearch(order, query)),
    [orders, query]
  );

  const counts = useMemo(() => {
    const next = {
      all: searched.length,
      pending: 0,
      completed: 0,
      cancelled: 0,
      other: 0,
    };
    for (const order of searched) {
      next[adminOrderStatusBucket(order.status)] += 1;
    }
    return next;
  }, [searched]);

  const visible = searched.filter((order) =>
    matchesAdminOrderStatus(order.status, statusFilter)
  );
  const visibleSales = summarizeAdminSales(visible);

  const filterOptions: {
    value: AdminOrderStatusFilter;
    label: string;
    count: number;
  }[] = [
    { value: "all", label: "All", count: counts.all },
    { value: "pending", label: "Pending", count: counts.pending },
    { value: "completed", label: "Completed", count: counts.completed },
    { value: "cancelled", label: "Cancelled", count: counts.cancelled },
  ];
  if (counts.other > 0) {
    filterOptions.push({
      value: "other",
      label: "Other",
      count: counts.other,
    });
  }

  const emptyMessage = (() => {
    if (loading && orders.length === 0) return "Loading orders…";
    if (orders.length === 0) return "No Stripe marketplace orders yet.";
    if (query.trim()) return "No orders match that ID or email.";
    if (statusFilter === "pending") return "No pending checkouts.";
    if (statusFilter === "completed") return "No completed orders.";
    if (statusFilter === "cancelled") return "No cancelled checkouts.";
    if (statusFilter === "other") return "No orders with another status.";
    return "No orders match this filter.";
  })();

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-heading text-2xl font-semibold text-primary">
            Orders
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            First-party Stripe Checkout sessions in GBP
            {keyMode ? ` · Stripe ${keyMode}` : ""}. Pending checkouts are
            still open. Cancelled checkouts expired before payment.
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          className="h-11 min-h-11 shrink-0 gap-2"
          disabled={loading}
          onClick={() => void load()}
        >
          {loading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <RefreshCw className="size-3.5" />
          )}
          Refresh
        </Button>
      </div>

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <Card className="overflow-hidden border-primary/20">
        <CardHeader className="border-b border-primary/10 bg-emerald-50/40">
          <CardTitle className="font-heading flex items-center gap-2">
            <Package className="size-4 text-emerald-800" />
            Marketplace orders
          </CardTitle>
          <CardDescription>
            User, amount, status, and date for each Stripe marketplace order.
          </CardDescription>
          <div className="space-y-3 pt-3">
            <label htmlFor="admin-order-search" className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-primary/80">
                Search by order ID or email
              </span>
              <input
                id="admin-order-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by order ID or email"
                autoComplete="off"
                className="h-11 w-full rounded-lg border border-input bg-background px-3 text-base focus:outline-none focus:ring-2 focus:ring-ring sm:text-sm"
              />
            </label>
            <AdminFilterChips
              label="Order status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={filterOptions}
            />
            <p className="text-sm text-muted-foreground">
              {loading && orders.length === 0
                ? "Loading…"
                : visible.length === 1
                  ? "1 order"
                  : `${visible.length} orders`}
              {orders.length > 0
                ? ` · ${formatAdminGbp(visibleSales.totalSalesGbp)} shown`
                : ""}
            </p>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading && orders.length === 0 ? (
            <p className="flex items-center justify-center gap-2 px-6 py-12 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading orders…
            </p>
          ) : visible.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-muted-foreground">
              {emptyMessage}
            </p>
          ) : (
            <>
              <ul className="divide-y lg:hidden">
                {visible.map((order) => {
                  const badge = adminOrderBadge(order.status);
                  return (
                    <li
                      key={order.id}
                      className={`space-y-3 border-l-4 px-4 py-4 ${orderEdge(order.status)} ${orderTint(order.status)}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <OrderIdentity order={order} />
                        <AdminStatusBadge
                          label={badge.label}
                          tone={badge.tone}
                        />
                      </div>
                      <OrderMeta order={order} />
                      <div className="font-heading text-lg font-semibold tabular-nums text-primary">
                        {formatMoney(order.amountTotalCents, order.currency)}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="border-b border-border/80 bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3 font-medium">Order</th>
                      <th className="px-4 py-3 font-medium">User</th>
                      <th className="px-4 py-3 font-medium">Date</th>
                      <th className="px-4 py-3 font-medium">Items</th>
                      <th className="px-4 py-3 font-medium">Amount</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {visible.map((order) => {
                      const badge = adminOrderBadge(order.status);
                      return (
                        <tr
                          key={order.id}
                          className={`align-top ${orderTint(order.status)}`}
                        >
                          <td
                            className={`border-l-4 px-4 py-4 ${orderEdge(order.status)}`}
                          >
                            <OrderIdentity order={order} />
                          </td>
                          <td className="max-w-[240px] break-all px-4 py-4 text-foreground">
                            {order.customerEmail ?? "email missing"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-4 text-muted-foreground">
                            {formatDate(order.fulfilledAt)}
                            {order.source === "stripe" ? (
                              <div className="text-xs">Stripe</div>
                            ) : null}
                          </td>
                          <td className="px-4 py-4 tabular-nums text-muted-foreground">
                            {order.itemCount > 0 ? order.itemCount : "—"}
                          </td>
                          <td className="px-4 py-4 font-semibold tabular-nums text-primary">
                            {formatMoney(
                              order.amountTotalCents,
                              order.currency
                            )}
                          </td>
                          <td className="px-4 py-4">
                            <AdminStatusBadge
                              label={badge.label}
                              tone={badge.tone}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
