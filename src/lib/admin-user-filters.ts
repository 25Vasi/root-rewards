/**
 * Admin → Users filters for the Firestore directory.
 * Status is Active or Suspended. Search matches name or email.
 */

import { matchesAdminTextSearch } from "@/lib/admin-queue-filters";

export type AdminUserAccountStatus = "active" | "suspended";

export type AdminUserStatusFilter = "all" | AdminUserAccountStatus;

export type AdminDirectoryUserRole = "customer" | "affiliate" | "admin";

export type AdminDirectoryUser = {
  id: string;
  name: string;
  email: string;
  role: AdminDirectoryUserRole;
  joined: string;
  orders: number;
  treesPlanted: number;
  /** Omitted rows stay Active so older roster entries still list. */
  status?: AdminUserAccountStatus;
};

/** Missing or unknown status stays Active. */
export function adminUserAccountStatus(user: {
  status?: string | null;
}): AdminUserAccountStatus {
  return user.status === "suspended" ? "suspended" : "active";
}

export function matchesAdminUserStatus(
  status: AdminUserAccountStatus,
  filter: AdminUserStatusFilter
): boolean {
  return filter === "all" || status === filter;
}

/** Name or email. An empty query matches every row. */
export function matchesAdminUserSearch(
  user: { name?: string | null; email?: string | null },
  query: string
): boolean {
  return matchesAdminTextSearch(query, [user.name, user.email]);
}

export function adminUserStatusBadge(status: AdminUserAccountStatus): {
  label: string;
  tone: "live" | "paused";
} {
  if (status === "suspended") return { label: "Suspended", tone: "paused" };
  return { label: "Active", tone: "live" };
}

export function adminUserRoleLabel(role: AdminDirectoryUserRole): string {
  if (role === "affiliate") return "Affiliate";
  if (role === "admin") return "Admin";
  return "Customer";
}

export function countAdminUserStatuses(
  users: Array<{ status?: string | null }>
): { all: number; active: number; suspended: number } {
  const counts = { all: users.length, active: 0, suspended: 0 };
  for (const user of users) {
    counts[adminUserAccountStatus(user)] += 1;
  }
  return counts;
}

export function filterAdminUsers<
  T extends { name?: string | null; email?: string | null; status?: string | null },
>(users: T[], status: AdminUserStatusFilter, query: string): T[] {
  return users.filter(
    (user) =>
      matchesAdminUserSearch(user, query) &&
      matchesAdminUserStatus(adminUserAccountStatus(user), status)
  );
}
