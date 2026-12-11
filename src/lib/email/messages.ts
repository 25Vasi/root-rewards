import "server-only";

import { buildLoginHref } from "@/lib/auth-redirect";
import {
  CAUSES,
  emptyCauseGifts,
  formatCauseUnits,
  giftTotal,
} from "@/lib/causes";
import { getAppUrlForEmail, type EmailSendResult } from "@/lib/email/config";
import {
  adminApplicationDedupeKey,
  adminListingDedupeKey,
  adminSellersReviewUrl,
  claimAdminNotification,
  releaseAdminNotification,
  resolveAdminNotificationRecipient,
} from "@/lib/email/admin-review";
import {
  ADMIN_APPLICATION_REVIEW_TEMPLATE,
  ADMIN_LISTING_REVIEW_TEMPLATE,
  assertSellerSubjectNotWelcome,
  type LiveListingType,
  PRODUCT_LIVE_TEMPLATE,
  SELLER_APPLICATION_TEMPLATE,
  SELLER_APPROVED_TEMPLATE,
  SUPPORT_EMAIL,
} from "@/lib/email/kinds";
import { sendTransactionalEmail } from "@/lib/email/send";
import { sendWelcomeEmail as sendWelcomeEmailCore } from "@/lib/email/sendWelcomeEmail";
import { leaValleyHirePricePounds } from "@/lib/lea-valley-guest";
import {
  abandonedCartEmailHtml,
  causeGiftEmailHtml,
  hireRequestDecisionEmailHtml,
  membershipSuccessEmailHtml,
  orderConfirmationEmailHtml,
} from "@/lib/email/templates";
import {
  adminListingReviewEmailHtml,
  adminSellerApplicationReviewEmailHtml,
  productLiveEmailHtml,
  sellerApplicationReceivedEmailHtml,
  sellerApprovedEmailHtml,
} from "@/lib/email/seller-templates";
import type { ConfirmedOrder } from "@/lib/stripe/orders";

/** Stripe cause line items use Support:/Impact: names — not physical SKUs. */
function isCauseGiftLineItemName(name: string): boolean {
  const n = name.trim().toLowerCase();
  return n.startsWith("support:") || n.startsWith("impact:");
}

function isHireLineItemName(name: string): boolean {
  const n = name.trim().toLowerCase();
  return (
    n.includes("hire") ||
    n.includes("rental") ||
    n.startsWith("hire ·") ||
    /\bhire\b/.test(n)
  );
}

/** True when the paid session funded causes only (no physical catalogue items). */
export function isCauseOnlyOrder(order: ConfirmedOrder): boolean {
  const hasUnits = CAUSES.some((c) => (order.causeSelection[c.id] || 0) > 0);
  const hasGifts = giftTotal(order.causeGifts ?? emptyCauseGifts()) >= 1;
  if (!hasUnits && !hasGifts) return false;
  const physical = order.lineItems.filter(
    (li) => !isCauseGiftLineItemName(li.name)
  );
  return physical.length === 0;
}

/** Hire-only or hire + cause gifts (no dropship goods lines). */
export function isHireFulfillmentOrder(order: ConfirmedOrder): boolean {
  // Lea Valley hire-pay sessions use the listing title as the line name
  // (not the word "hire") — metadata is the reliable signal.
  if (order.hireRequestId) return true;

  const nonCause = order.lineItems.filter(
    (li) => !isCauseGiftLineItemName(li.name)
  );
  if (nonCause.length === 0) return false;
  return nonCause.every((li) => isHireLineItemName(li.name));
}

function impactTrackUrlForOrder(order: ConfirmedOrder): string {
  const appUrl = getAppUrlForEmail();
  const impactPath = "/dashboard/impact";
  if (order.userId) {
    return `${appUrl}${impactPath}`;
  }
  return `${appUrl}${buildLoginHref(impactPath)}`;
}

/**
 * Cause email gift lines — £ amounts to partner programmes only.
 * Never “1 tree” / planted counts as a fact (illustrative note lives in the template body).
 */
function causeGiftLinesForEmail(order: ConfirmedOrder): string[] {
  const gifts = order.causeGifts ?? emptyCauseGifts();
  const fromGifts = CAUSES.filter((c) => (gifts[c.id] || 0) >= 1).map((c) => {
    const pounds = gifts[c.id];
    return `${c.name} · £${pounds.toFixed(pounds % 1 === 0 ? 0 : 2)} to partner programmes`;
  });
  if (fromGifts.length > 0) return fromGifts;

  // Legacy unit metadata without £ gifts — still avoid “1 tree planted” wording
  return CAUSES.filter((c) => (order.causeSelection[c.id] || 0) > 0).map(
    (c) => {
      const units = order.causeSelection[c.id];
      const pounds = units * c.unitPrice;
      return `${c.name} · £${pounds.toFixed(pounds % 1 === 0 ? 0 : 2)} to partner programmes`;
    }
  );
}

/**
 * Compatibility wrapper — signup / welcome route should import
 * `@/lib/email/sendWelcomeEmail` directly.
 */
export async function sendWelcomeEmail(opts: {
  to: string;
  name?: string | null;
  userId?: string;
}): Promise<EmailSendResult> {
  const result = await sendWelcomeEmailCore({
    to: opts.to,
    name: opts.name,
    userId: opts.userId?.trim() || "unknown",
    signupMethod: "debug",
  });
  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  if ("skipped" in result) {
    return { ok: false, error: result.reason };
  }
  return { ok: true, mode: result.mode, id: result.id };
}

export async function sendMembershipSuccessEmail(opts: {
  to: string;
  name?: string | null;
}): Promise<EmailSendResult> {
  const content = membershipSuccessEmailHtml({ name: opts.name });
  return sendTransactionalEmail({
    to: opts.to,
    subject: content.subject,
    html: content.html,
    text: content.text,
    kind: "membership_success",
  });
}

export async function sendOrderConfirmationEmail(
  order: ConfirmedOrder
): Promise<EmailSendResult> {
  if (!order.customerEmail) {
    return { ok: false, error: "Order has no customer email." };
  }

  const causeOnly = isCauseOnlyOrder(order);

  if (causeOnly) {
    const content = causeGiftEmailHtml({
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      amountTotalCents: order.amountTotalCents,
      giftLines: causeGiftLinesForEmail(order),
      impactTrackUrl: impactTrackUrlForOrder(order),
      noCharge: order.fulfilledBy === "demo",
    });
    return sendTransactionalEmail({
      to: order.customerEmail,
      subject: content.subject,
      html: content.html,
      text: content.text,
      kind: "cause_gift",
    });
  }

  const causeLines = CAUSES.filter(
    (c) => (order.causeSelection[c.id] || 0) > 0
  ).map(
    (c) =>
      `${c.name}: ≈ ${formatCauseUnits(c, order.causeSelection[c.id])} (illustrative)`
  );

  const content = orderConfirmationEmailHtml({
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    amountTotalCents: order.amountTotalCents,
    lineItems: order.lineItems,
    causeLines,
    fulfillment: isHireFulfillmentOrder(order) ? "hire" : "goods",
  });

  return sendTransactionalEmail({
    to: order.customerEmail,
    subject: content.subject,
    html: content.html,
    text: content.text,
    kind: "order_confirmation",
  });
}

export async function sendAbandonedCartEmail(opts: {
  to: string;
  previewNames: string[];
  itemCount: number;
  totalPrice: number;
}): Promise<EmailSendResult> {
  const content = abandonedCartEmailHtml(opts);
  return sendTransactionalEmail({
    to: opts.to,
    subject: content.subject,
    html: content.html,
    text: content.text,
    kind: "abandoned_cart",
  });
}

/** Applicant confirmation after Become a Seller submit — never welcome. */
export async function sendSellerApplicationReceivedEmail(opts: {
  to: string;
  name?: string | null;
  shopName: string;
  sellerType: "individual" | "business";
  servicesOffered?: string | null;
  appliedAt?: string | null;
}): Promise<EmailSendResult> {
  const content = sellerApplicationReceivedEmailHtml({
    name: opts.name,
    shopName: opts.shopName,
    sellerType: opts.sellerType,
    servicesOffered: opts.servicesOffered,
    appliedAt: opts.appliedAt,
  });
  const subjectGuard = assertSellerSubjectNotWelcome(
    "seller_application",
    content.subject
  );
  if (subjectGuard) {
    console.error("[email] seller-application refused welcome subject", {
      to: opts.to,
      template: SELLER_APPLICATION_TEMPLATE,
      error: subjectGuard,
    });
    return { ok: false, error: subjectGuard };
  }
  return sendTransactionalEmail({
    to: opts.to,
    subject: content.subject,
    html: content.html,
    text: content.text,
    kind: "seller_application",
    template: SELLER_APPLICATION_TEMPLATE,
    replyTo: SUPPORT_EMAIL,
  });
}

/** Dedicated approval email after admin approve — never the welcome email. */
export async function sendSellerApprovedEmail(opts: {
  to: string;
  name?: string | null;
  shopName: string;
}): Promise<EmailSendResult> {
  const content = sellerApprovedEmailHtml({
    name: opts.name,
    shopName: opts.shopName,
  });
  const subjectGuard = assertSellerSubjectNotWelcome(
    "seller_approved",
    content.subject
  );
  if (subjectGuard) {
    console.error("[email] seller-approved refused welcome subject", {
      to: opts.to,
      template: SELLER_APPROVED_TEMPLATE,
      error: subjectGuard,
    });
    return { ok: false, error: subjectGuard };
  }
  return sendTransactionalEmail({
    to: opts.to,
    subject: content.subject,
    html: content.html,
    text: content.text,
    kind: "seller_approved",
    template: SELLER_APPROVED_TEMPLATE,
    replyTo: SUPPORT_EMAIL,
  });
}

/** After Admin approves a listing — never welcome / application / shop-approved. */
export async function sendProductLiveEmail(opts: {
  to: string;
  name?: string | null;
  productName: string;
  shopName: string;
  productUrl: string;
  sellerHubUrl: string;
  listingType?: LiveListingType;
  price?: number | null;
  imageUrl?: string | null;
}): Promise<EmailSendResult> {
  const content = productLiveEmailHtml({
    name: opts.name,
    productName: opts.productName,
    shopName: opts.shopName,
    productUrl: opts.productUrl,
    sellerHubUrl: opts.sellerHubUrl,
    listingType: opts.listingType,
    price: opts.price,
    imageUrl: opts.imageUrl,
  });
  const subjectGuard = assertSellerSubjectNotWelcome(
    "product_live",
    content.subject
  );
  if (subjectGuard) {
    console.error("[email] product-live refused welcome subject", {
      to: opts.to,
      template: PRODUCT_LIVE_TEMPLATE,
      error: subjectGuard,
    });
    return { ok: false, error: subjectGuard };
  }
  return sendTransactionalEmail({
    to: opts.to,
    subject: content.subject,
    html: content.html,
    text: content.text,
    kind: "product_live",
    template: PRODUCT_LIVE_TEMPLATE,
    replyTo: SUPPORT_EMAIL,
  });
}

export type AdminNotificationResult =
  | EmailSendResult
  | { ok: true; skipped: true; reason: string };

function validReplyTo(email: string | null | undefined): string | undefined {
  const value = (email ?? "").trim().toLowerCase();
  return value.includes("@") && !/[\r\n]/.test(value) ? value : undefined;
}

async function sendAdminNotification(opts: {
  dedupeKey: string;
  template: string;
  content: { subject: string; html: string; text: string };
  replyTo?: string;
  meta: Record<string, unknown>;
}): Promise<AdminNotificationResult> {
  const to = resolveAdminNotificationRecipient();
  if (!claimAdminNotification(opts.dedupeKey)) {
    console.info("[email] admin-review skipped", {
      template: opts.template,
      reason: "already_claimed",
      ...opts.meta,
    });
    return { ok: true, skipped: true, reason: "already_claimed" };
  }
  console.info("[email] admin-review attempt", {
    template: opts.template,
    to,
    ...opts.meta,
  });
  const result = await sendTransactionalEmail({
    to,
    subject: opts.content.subject,
    html: opts.content.html,
    text: opts.content.text,
    kind: "admin_review",
    template: opts.template,
    replyTo: opts.replyTo,
  });
  if (!result.ok) {
    releaseAdminNotification(opts.dedupeKey);
    console.warn("[email] admin-review failed", {
      template: opts.template,
      to,
      error: result.error,
      ...opts.meta,
    });
  } else {
    console.info("[email] admin-review succeeded", {
      template: opts.template,
      to,
      mode: result.mode,
      id: result.id,
      ...opts.meta,
    });
  }
  return result;
}

/** Admin inbox alert for a brand-new seller application. Never sent to the applicant. */
export async function sendAdminSellerApplicationNotification(opts: {
  applicationId: string;
  shopName: string;
  applicantName?: string | null;
  applicantEmail?: string | null;
  sellerType?: string | null;
  companyName?: string | null;
  servicesOffered?: string | null;
  appliedAt?: string | null;
}): Promise<AdminNotificationResult> {
  const reviewUrl = adminSellersReviewUrl(getAppUrlForEmail(), opts.applicationId);
  const content = adminSellerApplicationReviewEmailHtml({ ...opts, reviewUrl });
  return sendAdminNotification({
    dedupeKey: adminApplicationDedupeKey(opts.applicationId, opts.appliedAt),
    template: ADMIN_APPLICATION_REVIEW_TEMPLATE,
    content,
    replyTo: validReplyTo(opts.applicantEmail),
    meta: { applicationId: opts.applicationId },
  });
}

/** Admin inbox alert for a seller's brand-new listing awaiting approval. */
export async function sendAdminListingReviewNotification(opts: {
  applicationId: string;
  shopName: string;
  sellerEmail?: string | null;
  listingId: string;
  listingName: string;
  listingType?: LiveListingType;
  category?: string | null;
  price?: number | null;
  description?: string | null;
  imageUrl?: string | null;
}): Promise<AdminNotificationResult> {
  const reviewUrl = adminSellersReviewUrl(getAppUrlForEmail(), opts.applicationId);
  const content = adminListingReviewEmailHtml({ ...opts, reviewUrl });
  return sendAdminNotification({
    dedupeKey: adminListingDedupeKey(opts.applicationId, opts.listingId),
    template: ADMIN_LISTING_REVIEW_TEMPLATE,
    content,
    replyTo: validReplyTo(opts.sellerEmail),
    meta: { applicationId: opts.applicationId, listingId: opts.listingId },
  });
}

/** Seller Confirm / Decline — same Resend path as cause emails. */
export async function sendHireRequestDecisionEmail(opts: {
  to: string;
  listingTitle: string;
  dates: string;
  decision: "Confirmed" | "Declined";
  requestId?: string;
  listingId?: string;
}): Promise<EmailSendResult> {
  const pricePounds =
    opts.decision === "Confirmed"
      ? leaValleyHirePricePounds({
          id: opts.listingId,
          name: opts.listingTitle,
        }) ?? undefined
      : undefined;
  const payUrl =
    opts.decision === "Confirmed" && opts.requestId
      ? `${getAppUrlForEmail()}/hire/pay/${encodeURIComponent(opts.requestId)}`
      : undefined;
  const content = hireRequestDecisionEmailHtml({
    listingTitle: opts.listingTitle,
    dates: opts.dates,
    decision: opts.decision,
    payUrl,
    pricePounds,
  });
  return sendTransactionalEmail({
    to: opts.to,
    subject: content.subject,
    html: content.html,
    text: content.text,
    kind:
      opts.decision === "Confirmed" ? "hire_confirmed" : "hire_declined",
  });
}
