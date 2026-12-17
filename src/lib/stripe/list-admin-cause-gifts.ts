import "server-only";

import {
  contributionsFromOrdersAndSessions,
  type CauseCheckoutSession,
  type CauseOrderRecord,
} from "@/lib/admin-cause-gifts";
import type { AdminCauseContribution } from "@/lib/admin-causes-ledger";
import { isStripeConfigured } from "@/lib/stripe/config";
import {
  listConfirmedOrders,
  type ConfirmedOrder,
} from "@/lib/stripe/orders";
import { getStripe } from "@/lib/stripe/server";

function orderRecord(order: ConfirmedOrder): CauseOrderRecord {
  return {
    id: order.id,
    sessionId: order.sessionId,
    kind: order.kind,
    currency: order.currency,
    fulfilledAt: order.fulfilledAt,
    fulfilledBy: order.fulfilledBy,
    customerEmail: order.customerEmail,
    causeGifts: order.causeGifts,
    causeSelection: order.causeSelection,
    lineItems: order.lineItems,
  };
}

/**
 * Paid Checkout Sessions, including cause donations.
 * Sales totals skip donations; cause cards must not.
 */
async function listPaidCauseSessions(): Promise<CauseCheckoutSession[]> {
  if (!isStripeConfigured()) return [];
  const stripe = getStripe();
  const sessions: CauseCheckoutSession[] = [];
  let startingAfter: string | undefined;

  for (let page = 0; page < 5; page += 1) {
    const result = await stripe.checkout.sessions.list({
      limit: 100,
      status: "complete",
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });

    for (const session of result.data) {
      sessions.push({
        id: session.id,
        mode: session.mode,
        currency: session.currency,
        created: session.created,
        payment_status: session.payment_status,
        customer_email: session.customer_email,
        customer_details: session.customer_details
          ? { email: session.customer_details.email }
          : null,
        metadata: session.metadata,
      });
    }

    if (!result.has_more || result.data.length === 0) break;
    startingAfter = result.data[result.data.length - 1]?.id;
  }

  return sessions;
}

/** Real donate + checkout cause gifts for the admin overview. */
export async function listAdminCauseContributions(): Promise<
  AdminCauseContribution[]
> {
  const orders = listConfirmedOrders().map(orderRecord);
  let sessions: CauseCheckoutSession[] = [];
  try {
    sessions = await listPaidCauseSessions();
  } catch (err) {
    console.warn("[admin] cause gift checkout list failed", err);
  }
  return contributionsFromOrdersAndSessions(orders, sessions);
}
