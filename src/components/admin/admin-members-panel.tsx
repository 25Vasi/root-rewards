"use client";

import { Download, HeartHandshake, Loader2, RefreshCw } from "lucide-react";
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
  adminMemberBadge,
  matchesAdminMemberSearch,
  matchesAdminMemberStatus,
  type AdminMemberStatusFilter,
} from "@/lib/admin-inbox-filters";
import type { AdminStripeMember } from "@/lib/admin-stripe-members";
import { ADMIN_EXPORT_CURRENCY } from "@/lib/admin-csv";
import { exportStripeMembersCsv } from "@/lib/admin-export";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso.slice(0, 10);
  }
}

function memberEdge(status: AdminStripeMember["status"]): string {
  if (status === "active") return "border-l-emerald-600";
  if (status === "trialing") return "border-l-sky-400";
  if (status === "past_due") return "border-l-amber-400";
  return "border-l-stone-300";
}

function memberTint(status: AdminStripeMember["status"]): string {
  return status === "past_due" ? "bg-amber-50/50" : "";
}

function MemberIdentity({ member }: { member: AdminStripeMember }) {
  const name = member.name?.trim();
  return (
    <div className="min-w-0">
      {name ? (
        <div className="break-words text-base font-semibold text-primary">
          {name}
        </div>
      ) : null}
      {member.email ? (
        <div
          className={
            name
              ? "mt-0.5 break-all text-sm text-foreground"
              : "break-all text-base font-semibold text-primary"
          }
        >
          {member.email}
        </div>
      ) : (
        <div className={name ? "mt-0.5" : ""}>
          <span className="break-all font-mono text-xs text-foreground">
            {member.customerId}
          </span>
          <p className="mt-0.5 text-xs font-medium text-amber-800">
            email missing in Stripe
          </p>
        </div>
      )}
    </div>
  );
}

function MemberStatus({ member }: { member: AdminStripeMember }) {
  const badge = adminMemberBadge(member.status);
  return (
    <div className="shrink-0">
      <AdminStatusBadge label={badge.label} tone={badge.tone} />
      {member.cancelAtPeriodEnd && member.status === "active" ? (
        <p className="mt-1.5 text-xs font-medium text-amber-900">
          Cancels at period end
        </p>
      ) : null}
    </div>
  );
}

function MemberFacts({ member }: { member: AdminStripeMember }) {
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
      <div>
        <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Plan
        </dt>
        <dd className="mt-0.5 text-foreground">{member.plan}</dd>
      </div>
      <div>
        <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Period end
        </dt>
        <dd className="mt-0.5 tabular-nums text-foreground">
          {formatDate(member.periodEndsAt)}
        </dd>
      </div>
      <div>
        <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Started
        </dt>
        <dd className="mt-0.5 tabular-nums text-foreground">
          {formatDate(member.startedAt)}
        </dd>
      </div>
      <div>
        <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Monthly
        </dt>
        <dd className="mt-0.5 tabular-nums text-foreground">
          £{member.amountMonthly.toFixed(2)}
        </dd>
      </div>
    </dl>
  );
}

export function AdminMembersPanel() {
  const { user } = useAuth();
  const [members, setMembers] = useState<AdminStripeMember[]>([]);
  const [mode, setMode] = useState<"live" | "demo" | null>(null);
  const [keyMode, setKeyMode] = useState<"test" | "live" | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<AdminMemberStatusFilter>("all");

  const load = useCallback(async () => {
    const email = user?.email?.trim();
    if (!email) {
      setError("Sign in as admin to load Stripe members.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/members?email=${encodeURIComponent(email)}`,
        {
          headers: { "x-admin-email": email },
          cache: "no-store",
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        members?: AdminStripeMember[];
        mode?: "live" | "demo";
        keyMode?: "test" | "live" | null;
        error?: string;
        stripeError?: string;
      };
      if (!res.ok) {
        setError(
          [data.error ?? "Could not load members from Stripe.", data.stripeError]
            .filter(Boolean)
            .join(" ")
        );
        setMembers([]);
        return;
      }
      setMembers(data.members ?? []);
      setMode(data.mode ?? null);
      setKeyMode(data.keyMode ?? null);
      if (data.error && (data.members?.length ?? 0) === 0) {
        setError([data.error, data.stripeError].filter(Boolean).join(" "));
      }
    } catch {
      setError("Could not load members from Stripe.");
      setMembers([]);
    } finally {
      setLoading(false);
    }
  }, [user?.email]);

  useEffect(() => {
    void load();
  }, [load]);

  function handleExport() {
    const result = exportStripeMembersCsv(members);
    setExportNote(
      result.rowCount === 0
        ? `Downloaded ${result.filename} (headers only — no rows yet).`
        : `Downloaded ${result.filename} (${result.rowCount} row${result.rowCount === 1 ? "" : "s"}).`
    );
  }

  const searched = useMemo(
    () => members.filter((member) => matchesAdminMemberSearch(member, query)),
    [members, query]
  );

  const counts = useMemo(() => {
    const next = {
      all: searched.length,
      active: 0,
      trialing: 0,
      past_due: 0,
      cancelled: 0,
    };
    for (const member of searched) next[member.status] += 1;
    return next;
  }, [searched]);

  const visible = searched.filter((member) =>
    matchesAdminMemberStatus(member.status, statusFilter)
  );

  const filterOptions: {
    value: AdminMemberStatusFilter;
    label: string;
    count: number;
  }[] = [
    { value: "all", label: "All", count: counts.all },
    { value: "active", label: "Active", count: counts.active },
    { value: "trialing", label: "Trialing", count: counts.trialing },
    { value: "past_due", label: "Past due", count: counts.past_due },
    { value: "cancelled", label: "Cancelled", count: counts.cancelled },
  ];

  const emptyMessage = (() => {
    if (loading && members.length === 0) return "Loading from Stripe…";
    if (members.length === 0) {
      return "No Impact Member subscriptions found in Stripe.";
    }
    if (query.trim()) return "No members match that email or name.";
    if (statusFilter === "active") return "No active members.";
    if (statusFilter === "trialing") return "No members on a trial.";
    if (statusFilter === "past_due") return "No past-due members.";
    if (statusFilter === "cancelled") return "No cancelled members.";
    return "No members match this filter.";
  })();

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-heading text-2xl font-semibold text-primary">
            Members
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Impact Member subscriptions from Stripe
            {mode === "demo"
              ? " · Stripe not configured (demo)"
              : keyMode
                ? ` · ${keyMode} mode`
                : ""}
            . Export uses {ADMIN_EXPORT_CURRENCY} · monthly plan.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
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
          <Button
            type="button"
            variant="outline"
            className="h-11 min-h-11 shrink-0 gap-2"
            onClick={handleExport}
            disabled={loading}
          >
            <Download className="size-3.5" />
            Export CSV
          </Button>
        </div>
      </div>

      {exportNote ? (
        <p className="text-xs text-muted-foreground" role="status">
          {exportNote}
        </p>
      ) : null}
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <Card className="overflow-hidden border-primary/20">
        <CardHeader className="border-b border-primary/10 bg-emerald-50/40">
          <CardTitle className="font-heading flex items-center gap-2">
            <HeartHandshake className="size-4 text-emerald-800" />
            Membership list
          </CardTitle>
          <CardDescription>
            Name, email, status, plan, period end, and start date.
          </CardDescription>
          <div className="space-y-3 pt-3">
            <label htmlFor="admin-member-search" className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-primary/80">
                Search by email or name
              </span>
              <input
                id="admin-member-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by email or name"
                autoComplete="off"
                className="h-11 w-full rounded-lg border border-input bg-background px-3 text-base focus:outline-none focus:ring-2 focus:ring-ring sm:text-sm"
              />
            </label>
            <AdminFilterChips
              label="Member status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={filterOptions}
            />
            <p className="text-sm text-muted-foreground">
              {loading && members.length === 0
                ? "Loading…"
                : visible.length === 1
                  ? "1 member"
                  : `${visible.length} members`}
            </p>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading && members.length === 0 ? (
            <p className="flex items-center justify-center gap-2 px-6 py-12 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading from Stripe…
            </p>
          ) : visible.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-muted-foreground">
              {emptyMessage}
            </p>
          ) : (
            <>
              <ul className="divide-y lg:hidden">
                {visible.map((member) => (
                  <li
                    key={member.subscriptionId}
                    className={`space-y-3 border-l-4 px-4 py-4 ${memberEdge(member.status)} ${memberTint(member.status)}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <MemberIdentity member={member} />
                      <MemberStatus member={member} />
                    </div>
                    <MemberFacts member={member} />
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="border-b border-border/80 bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3 font-medium">Member</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Plan</th>
                      <th className="px-4 py-3 font-medium">Monthly</th>
                      <th className="px-4 py-3 font-medium">Period end</th>
                      <th className="px-4 py-3 font-medium">Started</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {visible.map((member) => (
                      <tr
                        key={member.subscriptionId}
                        className={`align-top ${memberTint(member.status)}`}
                      >
                        <td
                          className={`border-l-4 px-4 py-4 ${memberEdge(member.status)}`}
                        >
                          <MemberIdentity member={member} />
                        </td>
                        <td className="px-4 py-4">
                          <MemberStatus member={member} />
                        </td>
                        <td className="px-4 py-4 text-foreground">
                          {member.plan}
                        </td>
                        <td className="whitespace-nowrap px-4 py-4 tabular-nums text-foreground">
                          £{member.amountMonthly.toFixed(2)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-4 tabular-nums text-muted-foreground">
                          {formatDate(member.periodEndsAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-4 tabular-nums text-muted-foreground">
                          {formatDate(member.startedAt)}
                        </td>
                      </tr>
                    ))}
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
