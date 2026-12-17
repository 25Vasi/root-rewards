import "server-only";

import {
  adminOrderStatusBucket,
  checkoutRowStatus,
  isAdminMarketplaceCheckout,
} from "@/lib/admin-order-filters";
import {
  getStripeKeyMode,
  isStripeConfigured,
  STRIPE_CHECKOUT_CURRENCY,
} from "@/lib/stripe/config";
import {
  listConfirmedOrders,
  makeOrderNumber,
  type ConfirmedOrder,
} from "@/lib/stripe/orders";
import { getStripe } from "@/lib/stripe/server";

export type AdminOrderRow = {
  id: string;
  orderNumber: string;
  customerEmail: string | null;
  amountTotalCents: number;
  currency: string;
  status: string;
  kind: "marketplace_order" | "impact_member" | string;
  itemCount: number;
  fulfilledAt: string;
  source: "local" | "stripe";
};

type CheckoutListStatus = "open" | "complete" | "expired";

function fromConfirmed(order: ConfirmedOrder): AdminOrderRow {
  return {
    id: order.sessionId,
    orderNumber: order.orderNumber,
    customerEmail: order.customerEmail,
    amountTotalCents: order.amountTotalCents,
    currency: (order.currency || STRIPE_CHECKOUT_CURRENCY).toLowerCase(),
    status: order.status,
    kind: order.kind,
    itemCount: order.lineItems.reduce((n, li) => n + (li.quantity || 1), 0),
    fulfilledAt: order.fulfilledAt,
    source: "local",
  };
}

function fromStripeSession(
  session: {
    id: string;
    customer_details?: { email?: string | null } | null;
    customer_email?: string | null;
    amount_total?: number | null;
    currency?: string | null;
    created?: number | null;
  },
  status: string
): AdminOrderRow {
  return {
    id: session.id,
    orderNumber: makeOrderNumber(session.id),
    customerEmail:
      session.customer_details?.email ?? session.customer_email ?? null,
    amountTotalCents: session.amount_total ?? 0,
    currency: (session.currency || STRIPE_CHECKOUT_CURRENCY).toLowerCase(),
    status,
    kind: "marketplace_order",
    itemCount: 0,
    fulfilledAt: new Date(
      (session.created || Math.floor(Date.now() / 1000)) * 1000
    ).toISOString(),
    source: "stripe",
  };
}

async function listCheckoutSessions(status: CheckoutListStatus) {
  const stripe = getStripe();
  const sessions = [];
  let startingAfter: string | undefined;

  for (let i = 0; i < 5; i++) {
    const page = await stripe.checkout.sessions.list({
      limit: 100,
      status,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    sessions.push(...page.data);
    if (!page.has_more || page.data.length === 0) break;
    startingAfter = page.data[page.data.length - 1]?.id;
  }

  return sessions;
}

function byNewest(a: AdminOrderRow, b: AdminOrderRow): number {
  return new Date(b.fulfilledAt).getTime() - new Date(a.fulfilledAt).getTime();
}

/**
 * Admin Orders: local fulfilled store first, then Stripe Checkout sessions.
 * `orders` stays paid and fulfilled marketplace rows — Overview sales use that list.
 * `inactive` is open and expired checkouts, and only when the Orders page asks.
 */
export async function listAdminOrders(options?: {
  includeInactive?: boolean;
}): Promise<{
  mode: "live" | "demo";
  keyMode: "test" | "live" | null;
  orders: AdminOrderRow[];
  inactive: AdminOrderRow[];
}> {
  const includeInactive = options?.includeInactive === true;
  const local = listConfirmedOrders()
    .filter((o) => o.kind === "marketplace_order")
    .map(fromConfirmed);

  const byId = new Map<string, AdminOrderRow>();
  for (const row of local) byId.set(row.id, row);
  const inactiveById = new Map<string, AdminOrderRow>();

  function remember(sessionStatus: CheckoutListStatus, session: {
    id: string;
    metadata?: { kind?: string } | null;
    mode?: string | null;
    payment_status?: string | null;
    customer_details?: { email?: string | null } | null;
    customer_email?: string | null;
    amount_total?: number | null;
    currency?: string | null;
    created?: number | null;
  }) {
    if (
      !isAdminMarketplaceCheckout({
        kind: session.metadata?.kind,
        mode: session.mode,
      })
    ) {
      return;
    }
    const status = checkoutRowStatus({
      sessionStatus,
      paymentStatus: session.payment_status,
    });
    if (!status) return;
    const row = fromStripeSession(session, status);
    if (row.kind === "impact_member") return;
    const completed =
      sessionStatus === "complete" &&
      adminOrderStatusBucket(status) === "completed";
    if (completed) {
      if (!byId.has(row.id)) byId.set(row.id, row);
      return;
    }
    if (!includeInactive) return;
    if (byId.has(row.id) || inactiveById.has(row.id)) return;
    inactiveById.set(row.id, row);
  }

  async function ingest(sessionStatus: CheckoutListStatus) {
    const sessions = await listCheckoutSessions(sessionStatus);
    for (const session of sessions) remember(sessionStatus, session);
  }

  if (isStripeConfigured()) {
    try {
      await ingest("complete");
    } catch (err) {
      console.warn("[admin] Stripe checkout session list failed", err);
    }
    if (includeInactive) {
      for (const sessionStatus of ["open", "expired"] as const) {
        try {
          await ingest(sessionStatus);
        } catch (err) {
          console.warn(
            `[admin] Stripe ${sessionStatus} checkout list failed`,
            err
          );
        }
      }
    }
  }

  return {
    mode: isStripeConfigured() ? "live" : "demo",
    keyMode: getStripeKeyMode(),
    orders: [...byId.values()].sort(byNewest),
    inactive: [...inactiveById.values()].sort(byNewest),
  };
}
