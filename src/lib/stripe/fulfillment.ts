import "server-only";

import type Stripe from "stripe";

import {
  sendMembershipSuccessEmail,
  sendOrderConfirmationEmail,
} from "@/lib/email/messages";
import {
  getOrderBySessionId,
  makeOrderNumber,
  parseCauseGiftsFromMetadata,
  parseCauseSelectionFromMetadata,
  saveConfirmedOrder,
  updateConfirmedOrder,
  type ConfirmedOrder,
  type OrderKind,
} from "@/lib/stripe/orders";
import { getStripe } from "@/lib/stripe/server";
import { getSubscriptionPeriodEnd } from "@/lib/stripe/subscription";

function customerIdOf(
  session: Stripe.Checkout.Session
): string | null {
  if (typeof session.customer === "string") return session.customer;
  return session.customer?.id ?? null;
}

function subscriptionIdOf(
  session: Stripe.Checkout.Session
): string | null {
  if (typeof session.subscription === "string") return session.subscription;
  return session.subscription?.id ?? null;
}

function parseHirePounds(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

function kindOf(session: Stripe.Checkout.Session): OrderKind {
  if (session.mode === "subscription" || session.metadata?.kind === "impact_member") {
    return "impact_member";
  }
  return "marketplace_order";
}

function confirmationEmailAlreadySent(order: ConfirmedOrder): boolean {
  return (
    Boolean(order.confirmationEmailId) ||
    order.confirmationEmailMode === "live" ||
    order.confirmationEmailMode === "demo"
  );
}

async function loadLineItems(
  session: Stripe.Checkout.Session
): Promise<ConfirmedOrder["lineItems"]> {
  if (session.line_items?.data?.length) {
    return session.line_items.data.map((li) => ({
      name: li.description ?? li.price?.nickname ?? "Item",
      quantity: li.quantity ?? 1,
      amountCents: li.amount_total ?? 0,
    }));
  }

  try {
    const stripe = getStripe();
    const items = await stripe.checkout.sessions.listLineItems(session.id, {
      limit: 50,
    });
    return items.data.map((li) => ({
      name: li.description ?? "Item",
      quantity: li.quantity ?? 1,
      amountCents: li.amount_total ?? 0,
    }));
  } catch {
    return [];
  }
}

/**
 * Send Resend confirmation when missing. Retries after prior "skipped"/errors.
 * Idempotent once live/demo id is stored.
 */
async function ensureConfirmationEmail(
  order: ConfirmedOrder
): Promise<ConfirmedOrder> {
  if (!order.customerEmail) {
    console.warn("[email] confirmation skipped — no customer email", {
      sessionId: order.sessionId,
      kind: order.kind,
    });
    return order;
  }

  if (confirmationEmailAlreadySent(order)) {
    return order;
  }

  try {
    if (order.kind === "marketplace_order") {
      const mail = await sendOrderConfirmationEmail(order);
      if (!mail.ok) {
        console.warn("[email] order confirmation send failed", {
          sessionId: order.sessionId,
          hireRequestId: order.hireRequestId ?? null,
          error: mail.error,
        });
      }
      return (
        updateConfirmedOrder(order.sessionId, {
          confirmationEmailId: mail.ok ? mail.id : null,
          confirmationEmailMode: mail.ok ? mail.mode : "skipped",
        }) ?? order
      );
    }

    if (order.kind === "impact_member") {
      const mail = await sendMembershipSuccessEmail({
        to: order.customerEmail,
        name: order.customerName,
      });
      if (!mail.ok) {
        console.warn("[email] membership success send failed", mail.error);
      }
      return (
        updateConfirmedOrder(order.sessionId, {
          confirmationEmailId: mail.ok ? mail.id : null,
          confirmationEmailMode: mail.ok ? mail.mode : "skipped",
        }) ?? order
      );
    }
  } catch (err) {
    console.warn("[email] confirmation mail error", err);
    return (
      updateConfirmedOrder(order.sessionId, {
        confirmationEmailMode: "skipped",
      }) ?? order
    );
  }

  return order;
}

/**
 * Idempotent order confirmation from a paid Checkout Session.
 * Safe to call from webhook and success page (whichever arrives first wins).
 */
export async function fulfillCheckoutSession(
  session: Stripe.Checkout.Session,
  fulfilledBy: ConfirmedOrder["fulfilledBy"]
): Promise<ConfirmedOrder | null> {
  const paid =
    session.payment_status === "paid" ||
    session.payment_status === "no_payment_required";
  if (!paid && session.status !== "complete") {
    return null;
  }

  const existing = getOrderBySessionId(session.id);
  if (existing) {
    // Prior save may have skipped Resend (hire pay bug, missing EMAIL_FROM, etc.).
    return ensureConfirmationEmail(existing);
  }

  const meta = session.metadata ?? {};
  const lineItems = await loadLineItems(session);
  const memberCreditCents = Math.max(
    0,
    Math.floor(Number(meta.memberCreditCents) || 0)
  );
  const hirePaidTotal =
    session.amount_total != null
      ? Math.round(session.amount_total) / 100
      : parseHirePounds(meta.paidTotalPounds);
  const hireSellerShare = parseHirePounds(meta.sellerSharePounds);
  const cardDeposit = parseHirePounds(meta.cardDepositPounds) ?? 0;
  const hirePartnerPot =
    hirePaidTotal != null && hireSellerShare != null
      ? Math.max(
          0,
          Math.round((hirePaidTotal - hireSellerShare - cardDeposit) * 100) / 100
        )
      : parseHirePounds(meta.partnerPotPounds);

  const order: ConfirmedOrder = {
    id: session.id,
    orderNumber: makeOrderNumber(session.id),
    kind: kindOf(session),
    sessionId: session.id,
    paymentStatus: session.payment_status,
    amountTotalCents: session.amount_total ?? 0,
    currency: session.currency ?? "gbp",
    customerEmail:
      session.customer_details?.email ?? session.customer_email ?? null,
    customerId: customerIdOf(session),
    subscriptionId: subscriptionIdOf(session),
    userId: meta.userId || session.client_reference_id || null,
    customerName: meta.customerName ?? session.customer_details?.name ?? null,
    shipping: {
      address: meta.shippingAddress ?? null,
      city: meta.shippingCity ?? null,
      zip: meta.shippingZip ?? null,
    },
    causeSelection: parseCauseSelectionFromMetadata(meta.causeSelection),
    causeGifts: parseCauseGiftsFromMetadata(meta.causeGifts),
    memberCreditCents,
    lineItems,
    hasHire: meta.hasHire === "1" || meta.hasHire === "true",
    hireRequestId: meta.hireRequestId?.trim() || null,
    hireSellerSharePounds: hireSellerShare,
    hirePartnerPotPounds: hirePartnerPot,
    hirePaidTotalPounds: hirePaidTotal,
    fulfilledAt: new Date().toISOString(),
    fulfilledBy,
    status: "fulfilled",
    confirmationEmailId: null,
    confirmationEmailMode: null,
  };

  const saved = saveConfirmedOrder(order);
  return ensureConfirmationEmail(saved);
}

export async function retrieveAndFulfillSession(
  sessionId: string,
  fulfilledBy: ConfirmedOrder["fulfilledBy"]
): Promise<ConfirmedOrder | null> {
  const existing = getOrderBySessionId(sessionId);
  if (existing) {
    return ensureConfirmationEmail(existing);
  }

  const stripe = getStripe();
  const session = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["line_items", "subscription", "customer"],
  });
  return fulfillCheckoutSession(session, fulfilledBy);
}

export type MembershipSyncPayload = {
  customerId: string | null;
  subscriptionId: string | null;
  periodEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
  status: string;
};

export function membershipPayloadFromSubscription(
  sub: Stripe.Subscription
): MembershipSyncPayload {
  return {
    customerId:
      typeof sub.customer === "string" ? sub.customer : sub.customer?.id ?? null,
    subscriptionId: sub.id,
    periodEndsAt: getSubscriptionPeriodEnd(sub),
    cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
    status: sub.status,
  };
}
