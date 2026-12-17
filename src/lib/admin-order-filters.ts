/**
 * Admin → Orders filters.
 * Completed is a paid or fulfilled marketplace order.
 * Pending and cancelled are open and expired checkouts.
 * Overview sales read the paid `orders` list only.
 */

import { matchesAdminTextSearch } from "@/lib/admin-queue-filters";

export type AdminOrderStatusFilter =
  | "all"
  | "pending"
  | "completed"
  | "cancelled"
  | "other";

export type AdminOrderSearchFields = {
  id: string;
  orderNumber: string;
  customerEmail?: string | null;
  status: string;
};

const PENDING = new Set([
  "pending",
  "open",
  "unpaid",
  "processing",
  "requires_payment",
]);

const CANCELLED = new Set(["cancelled", "canceled", "expired", "refunded"]);

const COMPLETED = new Set([
  "paid",
  "fulfilled",
  "complete",
  "completed",
  "no_payment_required",
]);

export function normalizeAdminOrderStatus(status: string): string {
  return status.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

/** Map a stored or Stripe status onto the Orders chips. */
export function adminOrderStatusBucket(
  status: string
): Exclude<AdminOrderStatusFilter, "all"> {
  const key = normalizeAdminOrderStatus(status);
  if (PENDING.has(key)) return "pending";
  if (CANCELLED.has(key)) return "cancelled";
  if (COMPLETED.has(key)) return "completed";
  return "other";
}

export function adminOrderBadge(status: string): {
  label: string;
  tone: "live" | "approved" | "pending" | "neutral";
} {
  const key = normalizeAdminOrderStatus(status);
  if (key === "fulfilled") return { label: "Fulfilled", tone: "approved" };
  if (key === "paid" || key === "complete" || key === "completed") {
    return { label: "Paid", tone: "live" };
  }
  if (key === "no_payment_required") {
    return { label: "No payment", tone: "live" };
  }
  const bucket = adminOrderStatusBucket(status);
  if (bucket === "pending") return { label: "Pending", tone: "pending" };
  if (bucket === "cancelled") return { label: "Cancelled", tone: "neutral" };
  const raw = status.trim().replace(/_/g, " ");
  if (!raw) return { label: "Unknown", tone: "neutral" };
  return {
    label: raw.charAt(0).toUpperCase() + raw.slice(1),
    tone: "neutral",
  };
}

/** Order number, Stripe session id, or customer email. */
export function matchesAdminOrderSearch(
  order: AdminOrderSearchFields,
  query: string
): boolean {
  return matchesAdminTextSearch(query, [
    order.orderNumber,
    order.id,
    order.customerEmail,
  ]);
}

export function matchesAdminOrderStatus(
  status: string,
  filter: AdminOrderStatusFilter
): boolean {
  if (filter === "all") return true;
  return adminOrderStatusBucket(status) === filter;
}

/**
 * Same marketplace gate as the paid orders list:
 * skip membership and donate checkouts, keep payment-mode sessions.
 */
export function isAdminMarketplaceCheckout(input: {
  kind?: string | null;
  mode?: string | null;
}): boolean {
  const metaKind = (input.kind ?? "").trim();
  if (metaKind === "impact_member" || metaKind === "cause_donation") {
    return false;
  }
  if (metaKind && metaKind !== "marketplace_order") return false;
  if (!metaKind && input.mode !== "payment") return false;
  return true;
}

/**
 * Status string stored on an admin order row.
 * Complete + paid keeps Stripe's payment_status so existing paid rows stay "paid".
 * Unpaid complete and open sessions are pending. Expired unpaid sessions are cancelled.
 */
export function checkoutRowStatus(input: {
  sessionStatus: string;
  paymentStatus?: string | null;
}): string | null {
  const payment = (input.paymentStatus ?? "").trim();
  const paymentKey = payment.toLowerCase();
  const settled =
    paymentKey === "paid" || paymentKey === "no_payment_required";

  if (input.sessionStatus === "complete") {
    if (settled) return payment || "paid";
    return "pending";
  }
  if (settled) return payment || "paid";
  if (input.sessionStatus === "expired") return "cancelled";
  if (input.sessionStatus === "open") return "pending";
  return null;
}

/** Paid rows win over an open or expired session with the same id. */
export function mergeAdminOrderRows<
  T extends { id: string; fulfilledAt: string },
>(paid: T[], inactive: T[]): T[] {
  const byId = new Map<string, T>();
  for (const row of inactive) {
    if (row?.id) byId.set(row.id, row);
  }
  for (const row of paid) {
    if (row?.id) byId.set(row.id, row);
  }
  return [...byId.values()].sort(
    (a, b) =>
      new Date(b.fulfilledAt).getTime() - new Date(a.fulfilledAt).getTime()
  );
}
