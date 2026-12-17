/**
 * Admin → Users directory rows from Firestore `users` profiles.
 * Pure mappers — safe for client and tests. Listing lives in
 * `admin-directory-users-server.ts`.
 */

import type {
  AdminDirectoryUser,
  AdminDirectoryUserRole,
  AdminUserAccountStatus,
} from "@/lib/admin-user-filters";

export type AdminDirectoryUserRecord = {
  id: string;
  email?: unknown;
  displayName?: unknown;
  role?: unknown;
  accountStatus?: unknown;
  createdAt?: unknown;
  orders?: unknown;
  treesPlanted?: unknown;
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isoTimestamp(value: unknown): string | null {
  if (typeof value === "string") {
    const time = Date.parse(value);
    return Number.isFinite(time) ? new Date(time).toISOString() : null;
  }
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate: unknown }).toDate === "function"
  ) {
    const date = (value as { toDate: () => Date }).toDate();
    const time = date?.getTime?.();
    return typeof time === "number" && Number.isFinite(time)
      ? new Date(time).toISOString()
      : null;
  }
  return null;
}

function nonNegativeInt(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  }
  return 0;
}

/** Display name, or email when the profile has no name. */
export function adminDirectoryDisplayName(input: {
  displayName?: unknown;
  email?: unknown;
}): string {
  const name = text(input.displayName);
  if (name) return name.slice(0, 120);
  const email = text(input.email);
  if (email) return email.slice(0, 320);
  return "Unknown user";
}

export function adminDirectoryRole(value: unknown): AdminDirectoryUserRole {
  const role = text(value).toLowerCase();
  if (role === "affiliate") return "affiliate";
  if (role === "admin") return "admin";
  return "customer";
}

/** Firestore `deactivated` maps to the Users filter Suspended chip. */
export function adminDirectoryStatus(value: unknown): AdminUserAccountStatus {
  const status = text(value).toLowerCase();
  if (status === "deactivated" || status === "suspended") return "suspended";
  return "active";
}

export function formatAdminDirectoryJoined(iso: string | null): string {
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

/** Map one Firestore profile doc into a directory row. */
export function directoryUserFromRecord(
  record: AdminDirectoryUserRecord
): AdminDirectoryUser | null {
  const id = text(record.id);
  const email = text(record.email);
  if (!id || !email.includes("@")) return null;
  const createdAt = isoTimestamp(record.createdAt);
  return {
    id,
    name: adminDirectoryDisplayName(record),
    email,
    role: adminDirectoryRole(record.role),
    joined: formatAdminDirectoryJoined(createdAt),
    orders: nonNegativeInt(record.orders),
    treesPlanted: nonNegativeInt(record.treesPlanted),
    status: adminDirectoryStatus(record.accountStatus),
  };
}

export function directoryUsersFromRecords(
  records: AdminDirectoryUserRecord[]
): AdminDirectoryUser[] {
  const out: AdminDirectoryUser[] = [];
  const seen = new Set<string>();
  for (const record of records) {
    const row = directoryUserFromRecord(record);
    if (!row) continue;
    const key = row.email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  out.sort((a, b) => {
    const byName = a.name.localeCompare(b.name, undefined, {
      sensitivity: "base",
    });
    if (byName !== 0) return byName;
    return a.email.localeCompare(b.email, undefined, { sensitivity: "base" });
  });
  return out;
}

/** Accept API directory rows (already mapped) for the Users panel. */
export function parseAdminDirectoryUsersResponse(
  value: unknown
): AdminDirectoryUser[] {
  if (!value || typeof value !== "object") return [];
  const raw = (value as { users?: unknown }).users;
  if (!Array.isArray(raw)) return [];
  const out: AdminDirectoryUser[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as {
      id?: unknown;
      name?: unknown;
      email?: unknown;
      role?: unknown;
      joined?: unknown;
      orders?: unknown;
      treesPlanted?: unknown;
      status?: unknown;
    };
    const id = text(row.id);
    const email = text(row.email);
    if (!id || !email.includes("@")) continue;
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const name = text(row.name) || email;
    out.push({
      id,
      name: name.slice(0, 120),
      email,
      role: adminDirectoryRole(row.role),
      joined: text(row.joined) || "—",
      orders: nonNegativeInt(row.orders),
      treesPlanted: nonNegativeInt(row.treesPlanted),
      status: adminDirectoryStatus(row.status),
    });
  }
  return out;
}
