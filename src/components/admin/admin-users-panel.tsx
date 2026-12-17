"use client";

import { TreePine, TrendingUp, Users } from "lucide-react";
import { useMemo, useState, type ComponentType } from "react";

import {
  AdminFilterChips,
  AdminStatusBadge,
} from "@/components/admin/admin-status-controls";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  adminUserAccountStatus,
  adminUserRoleLabel,
  adminUserStatusBadge,
  countAdminUserStatuses,
  filterAdminUsers,
  type AdminDirectoryUser,
  type AdminDirectoryUserRole,
  type AdminUserStatusFilter,
} from "@/lib/admin-user-filters";

function roleBadgeClass(role: AdminDirectoryUserRole): string {
  if (role === "affiliate") return "bg-gold/20 text-primary";
  if (role === "admin") return "bg-primary text-primary-foreground";
  return "bg-muted text-foreground";
}

function userEdge(status: ReturnType<typeof adminUserAccountStatus>): string {
  return status === "suspended" ? "border-l-orange-300" : "border-l-emerald-600";
}

function userTint(status: ReturnType<typeof adminUserAccountStatus>): string {
  return status === "suspended" ? "bg-orange-50/50" : "";
}

function RoleBadge({ role }: { role: AdminDirectoryUserRole }) {
  return <Badge className={roleBadgeClass(role)}>{adminUserRoleLabel(role)}</Badge>;
}

function UserIdentity({ user }: { user: AdminDirectoryUser }) {
  return (
    <div className="min-w-0">
      <div className="text-base font-semibold text-primary">{user.name}</div>
      <div className="mt-0.5 break-all text-sm text-muted-foreground">
        {user.email}
      </div>
    </div>
  );
}

function UserFacts({ user }: { user: AdminDirectoryUser }) {
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
      <div>
        <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Joined
        </dt>
        <dd className="mt-0.5 text-foreground">{user.joined}</dd>
      </div>
      <div>
        <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Role
        </dt>
        <dd className="mt-0.5">
          <RoleBadge role={user.role} />
        </dd>
      </div>
      <div>
        <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Orders
        </dt>
        <dd className="mt-0.5 tabular-nums text-foreground">{user.orders}</dd>
      </div>
      <div>
        <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Trees
        </dt>
        <dd className="mt-0.5 tabular-nums text-foreground">{user.treesPlanted}</dd>
      </div>
    </dl>
  );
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
      className={
        accent ? "border-emerald-200 bg-emerald-50/50" : "border-border/80"
      }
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
        <div
          className={`mt-1 text-xs ${
            accent ? "text-emerald-700" : "text-muted-foreground"
          }`}
        >
          {hint}
        </div>
      </CardContent>
    </Card>
  );
}

export function AdminUsersPanel({ users }: { users: AdminDirectoryUser[] }) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<AdminUserStatusFilter>("all");

  const affiliateCount = users.filter((user) => user.role === "affiliate").length;
  const treeTotal = users.reduce((sum, user) => sum + user.treesPlanted, 0);

  const searched = useMemo(
    () => filterAdminUsers(users, "all", query),
    [users, query]
  );
  const counts = useMemo(() => countAdminUserStatuses(searched), [searched]);
  const visible = useMemo(
    () => filterAdminUsers(users, statusFilter, query),
    [users, statusFilter, query]
  );

  const filterOptions: {
    value: AdminUserStatusFilter;
    label: string;
    count: number;
  }[] = [
    { value: "all", label: "All", count: counts.all },
    { value: "active", label: "Active", count: counts.active },
    { value: "suspended", label: "Suspended", count: counts.suspended },
  ];

  const emptyMessage = (() => {
    if (users.length === 0) return "No users on the demo roster yet.";
    if (query.trim()) return "No users match that name or email.";
    if (statusFilter === "active") return "No active users.";
    if (statusFilter === "suspended") return "No suspended users.";
    return "No users match this filter.";
  })();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading text-2xl font-semibold text-primary">
          User management
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Customers and affiliates on the demo roster. Totals stay on the full
          list when you search or filter.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          icon={Users}
          label="Total users"
          value={String(users.length)}
          hint="Demo roster"
        />
        <StatCard
          icon={TrendingUp}
          label="Affiliates"
          value={String(affiliateCount)}
          hint="Earning commissions"
        />
        <StatCard
          icon={TreePine}
          label="User tree total"
          value={String(treeTotal)}
          hint="From checkout donations"
          accent
        />
      </div>

      <Card className="overflow-hidden border-primary/20">
        <CardHeader className="border-b border-primary/10 bg-emerald-50/40">
          <CardTitle className="font-heading flex items-center gap-2">
            <Users className="size-4 text-emerald-800" />
            User list
          </CardTitle>
          <CardDescription>
            Name, email, joined date, and status.
          </CardDescription>
          <div className="space-y-3 pt-3">
            <label htmlFor="admin-user-search" className="block">
              <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-primary/80">
                Search by name or email
              </span>
              <input
                id="admin-user-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by name or email"
                autoComplete="off"
                className="h-11 w-full rounded-lg border border-input bg-background px-3 text-base focus:outline-none focus:ring-2 focus:ring-ring sm:text-sm"
              />
            </label>
            <AdminFilterChips
              label="User status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={filterOptions}
            />
            <p className="text-sm text-muted-foreground">
              {visible.length === 1 ? "1 user" : `${visible.length} users`}
            </p>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {visible.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-muted-foreground">
              {emptyMessage}
            </p>
          ) : (
            <>
              <ul className="divide-y lg:hidden">
                {visible.map((user) => {
                  const status = adminUserAccountStatus(user);
                  const badge = adminUserStatusBadge(status);
                  return (
                    <li
                      key={user.id}
                      className={`space-y-3 border-l-4 px-4 py-4 ${userEdge(status)} ${userTint(status)}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <UserIdentity user={user} />
                        <AdminStatusBadge label={badge.label} tone={badge.tone} />
                      </div>
                      <UserFacts user={user} />
                    </li>
                  );
                })}
              </ul>
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="border-b border-border/80 bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3 font-medium">Name</th>
                      <th className="px-4 py-3 font-medium">Email</th>
                      <th className="px-4 py-3 font-medium">Joined</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Role</th>
                      <th className="px-4 py-3 font-medium">Orders</th>
                      <th className="px-4 py-3 font-medium">Trees</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {visible.map((user) => {
                      const status = adminUserAccountStatus(user);
                      const badge = adminUserStatusBadge(status);
                      return (
                        <tr
                          key={user.id}
                          className={`align-top ${userTint(status)}`}
                        >
                          <td
                            className={`border-l-4 px-4 py-4 font-semibold text-primary ${userEdge(status)}`}
                          >
                            {user.name}
                          </td>
                          <td className="max-w-[240px] break-all px-4 py-4 text-foreground">
                            {user.email}
                          </td>
                          <td className="whitespace-nowrap px-4 py-4 text-muted-foreground">
                            {user.joined}
                          </td>
                          <td className="px-4 py-4">
                            <AdminStatusBadge
                              label={badge.label}
                              tone={badge.tone}
                            />
                          </td>
                          <td className="px-4 py-4">
                            <RoleBadge role={user.role} />
                          </td>
                          <td className="px-4 py-4 tabular-nums text-foreground">
                            {user.orders}
                          </td>
                          <td className="px-4 py-4 tabular-nums text-foreground">
                            {user.treesPlanted}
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
