/**
 * Admin overview sales totals and quick search.
 * Shops match by name. Users match by email. Orders stay in GBP.
 */

import { adminSellersHref } from "@/lib/admin-seller-shops";

export const ADMIN_ORDERS_HREF = "/admin?tab=orders";

const SEARCH_MIN = 2;
const SEARCH_LIMIT = 8;

export type AdminSalesSummary = {
  totalOrders: number;
  totalSalesGbp: number;
};

export type AdminUserEmailRecord = {
  id: string;
  email: string | null;
  displayName?: string | null;
};

export type OverviewSearchShop = {
  uid: string;
  shopName?: string | null;
  tradingName?: string | null;
  companyName?: string | null;
  email?: string | null;
  status?: string | null;
};

export type OverviewSearchTarget = "sellers" | "members" | "users";

export type OverviewSearchUser = {
  id: string;
  email?: string | null;
  name?: string | null;
  target: OverviewSearchTarget;
  shopUid?: string | null;
};

export type OverviewSearchHit = {
  kind: "shop" | "user";
  id: string;
  title: string;
  subtitle: string;
  target: OverviewSearchTarget;
  shopUid: string | null;
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function moneyCents(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const cents = Math.round(value);
  if (cents < 0) return null;
  return cents;
}

/** Marketplace order rows → order count and GBP total (major units). */
export function summarizeAdminSales(orders: unknown): AdminSalesSummary {
  const rows = Array.isArray(orders) ? orders : [];
  let totalOrders = 0;
  let cents = 0;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    totalOrders += 1;
    const record = row as { amountTotalCents?: unknown; currency?: unknown };
    const currency = text(record.currency).toLowerCase();
    if (currency && currency !== "gbp") continue;
    const amount = moneyCents(record.amountTotalCents);
    if (amount != null) cents += amount;
  }
  return { totalOrders, totalSalesGbp: cents / 100 };
}

export function formatAdminGbp(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `£${safe.toFixed(2)}`;
}

function userSubtitle(user: OverviewSearchUser): string {
  const name = text(user.name);
  if (user.target === "sellers") return name ? `${name} · shop` : "Shop account";
  if (user.target === "members") return name ? `${name} · member` : "Member";
  return name || "Account";
}

const TARGET_RANK: Record<OverviewSearchTarget, number> = {
  users: 1,
  members: 2,
  sellers: 3,
};

export function overviewUsersFromSources(input: {
  shops?: OverviewSearchShop[];
  members?: { id: string; email?: string | null; displayName?: string | null }[];
  directory?: { id: string; email?: string | null; name?: string | null }[];
  remote?: AdminUserEmailRecord[];
}): OverviewSearchUser[] {
  const byEmail = new Map<string, OverviewSearchUser>();

  const consider = (user: OverviewSearchUser) => {
    const email = text(user.email);
    const key = email.toLowerCase();
    if (!key) return;
    const next = { ...user, email };
    const prev = byEmail.get(key);
    if (!prev || TARGET_RANK[next.target] >= TARGET_RANK[prev.target]) {
      byEmail.set(key, next);
    }
  };

  for (const row of input.directory ?? []) {
    consider({
      id: text(row.id) || text(row.email),
      email: row.email,
      name: row.name,
      target: "users",
    });
  }
  for (const row of input.remote ?? []) {
    consider({
      id: text(row.id) || text(row.email),
      email: row.email,
      name: row.displayName,
      target: "users",
    });
  }
  for (const row of input.members ?? []) {
    consider({
      id: text(row.id) || text(row.email),
      email: row.email,
      name: row.displayName,
      target: "members",
    });
  }
  for (const shop of input.shops ?? []) {
    const uid = text(shop.uid);
    if (!uid) continue;
    consider({
      id: uid,
      email: shop.email,
      name: shop.shopName,
      target: "sellers",
      shopUid: uid,
    });
  }

  return [...byEmail.values()];
}

export function searchAdminOverview(
  query: string,
  shops: OverviewSearchShop[],
  users: OverviewSearchUser[],
  limit = SEARCH_LIMIT
): OverviewSearchHit[] {
  const q = query.trim().toLowerCase();
  const cap = Math.max(0, Math.floor(limit));
  if (q.length < SEARCH_MIN || cap === 0) return [];

  const shopHits: OverviewSearchHit[] = [];
  const seenShops = new Set<string>();
  for (const shop of shops) {
    const uid = text(shop.uid);
    if (!uid || seenShops.has(uid)) continue;
    const names = [shop.shopName, shop.tradingName, shop.companyName]
      .map((name) => text(name))
      .filter(Boolean);
    if (!names.some((name) => name.toLowerCase().includes(q))) continue;
    seenShops.add(uid);
    shopHits.push({
      kind: "shop",
      id: `shop:${uid}`,
      title: text(shop.shopName) || names[0] || "Shop",
      subtitle: text(shop.status) || "Shop",
      target: "sellers",
      shopUid: uid,
    });
  }

  const userHits: OverviewSearchHit[] = [];
  const seenEmails = new Set<string>();
  for (const user of users) {
    const email = text(user.email);
    const key = email.toLowerCase();
    if (!key || seenEmails.has(key) || !key.includes(q)) continue;
    seenEmails.add(key);
    const shopUid = text(user.shopUid) || null;
    userHits.push({
      kind: "user",
      id: `user:${key}`,
      title: email,
      subtitle: userSubtitle(user),
      target: user.target,
      shopUid,
    });
  }

  const hits: OverviewSearchHit[] = [];
  for (
    let i = 0;
    hits.length < cap && (i < shopHits.length || i < userHits.length);
    i += 1
  ) {
    if (i < shopHits.length && hits.length < cap) hits.push(shopHits[i]);
    if (i < userHits.length && hits.length < cap) hits.push(userHits[i]);
  }
  return hits;
}

export function overviewSearchHitHref(
  hit: Pick<OverviewSearchHit, "target" | "shopUid" | "id">
): string {
  if (hit.target === "sellers") {
    const shop = text(hit.shopUid) || text(hit.id).replace(/^shop:/, "");
    return adminSellersHref({ view: "shops", shop });
  }
  if (hit.target === "members") return "/admin?tab=members";
  return "/admin?tab=users";
}

/** Firestore / API rows whose email contains the query. */
export function filterUsersByEmail(
  records: AdminUserEmailRecord[],
  query: string,
  limit = SEARCH_LIMIT
): AdminUserEmailRecord[] {
  const q = query.trim().toLowerCase();
  const cap = Math.max(0, Math.floor(limit));
  if (q.length < SEARCH_MIN || q.length > 320 || cap === 0) return [];
  const out: AdminUserEmailRecord[] = [];
  const seen = new Set<string>();
  for (const record of records) {
    const email = text(record.email);
    const key = email.toLowerCase();
    const id = text(record.id);
    if (!id || !key.includes("@") || !key.includes(q) || seen.has(key)) continue;
    seen.add(key);
    const displayName = text(record.displayName) || null;
    out.push({ id, email, displayName });
    if (out.length >= cap) break;
  }
  return out;
}

export function parseAdminUserSearchResponse(value: unknown): AdminUserEmailRecord[] {
  if (!value || typeof value !== "object") return [];
  const raw = (value as { users?: unknown }).users;
  if (!Array.isArray(raw)) return [];
  const out: AdminUserEmailRecord[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as {
      id?: unknown;
      email?: unknown;
      displayName?: unknown;
    };
    const id = text(row.id);
    const email = text(row.email);
    const key = email.toLowerCase();
    if (!id || !key.includes("@") || seen.has(key)) continue;
    seen.add(key);
    out.push({
      id,
      email,
      displayName: text(row.displayName) || null,
    });
    if (out.length >= SEARCH_LIMIT) break;
  }
  return out;
}
