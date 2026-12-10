import { getAppUrlForEmail } from "@/lib/email/config";
import {
  PRODUCT_LIVE_SUBJECT,
  SELLER_APPLICATION_SUBJECT,
  SELLER_APPROVED_SUBJECT,
  SUPPORT_EMAIL,
  WELCOME_EMAIL_SUBJECT,
} from "@/lib/email/kinds";
import { ctaButton, emailLayout, escapeHtml } from "@/lib/email/layout";
import { LEA_VALLEY_HIRE_PICKUP_LINES } from "@/lib/lea-valley-guest";

export function welcomeEmailHtml(opts: {
  name?: string | null;
}): { subject: string; html: string; text: string } {
  const name = opts.name?.trim() || "friend";
  const appUrl = getAppUrlForEmail();
  const subject = WELCOME_EMAIL_SUBJECT;
  const bodyHtml = `
    <p style="margin:0 0 14px;">Hi ${escapeHtml(name)},</p>
    <p style="margin:0 0 14px;">
      Welcome to the grove. Forest Buddies is your home for sustainable goods,
      bookable eco services, and gear you can rent instead of buy.
    </p>
    <p style="margin:0 0 14px;">
      Every checkout can plant trees, fund ocean cleanups, or support climate
      education — impact you can track in your dashboard.
    </p>
    <ul style="margin:0 0 18px;padding-left:18px;color:#2d6a4f;">
      <li>Shop eco brands &amp; solo makers</li>
      <li>Book legal, repair, workshop &amp; wellness services</li>
      <li>Fund trees and causes at checkout (partner programmes)</li>
      <li>Impact Member · £5/mo supports partner programmes and the Forest Buddies platform</li>
    </ul>
    ${ctaButton(`${appUrl}/marketplace`, "Explore the marketplace")}
    <p style="margin:20px 0 0;font-size:14px;color:#5c7366;">
      Glad you’re here — the planet could use more shoppers like you.
    </p>
  `;
  const text = `Hi ${name},

Welcome to Forest Buddies. Shop sustainable goods, book eco services, and fund causes with every purchase.

Explore: ${appUrl}/marketplace

— Forest Buddies`;
  return {
    subject,
    html: emailLayout({
      preheader: "Your eco marketplace account is ready.",
      title: "Welcome to the grove",
      bodyHtml,
    }),
    text,
  };
}

export function orderConfirmationEmailHtml(opts: {
  orderNumber: string;
  customerName?: string | null;
  amountTotalCents: number;
  lineItems: Array<{ name: string; quantity: number; amountCents: number }>;
  causeLines?: string[];
  /** Hire-only or hire+causes — no dropship / 1–3 day dispatch copy */
  fulfillment?: "goods" | "hire";
}): { subject: string; html: string; text: string } {
  const appUrl = getAppUrlForEmail();
  const name = opts.customerName?.trim() || "there";
  const total = (opts.amountTotalCents / 100).toFixed(2);
  const subject = `Order confirmed — ${opts.orderNumber}`;
  const isHire = opts.fulfillment === "hire";
  const opening = isHire
    ? "Thank you — your hire request is confirmed. The partner will confirm dates. This is not a posted parcel."
    : "Thank you — your order is confirmed. Partners usually dispatch in 1–3 days; tracking arrives by email when they ship.";

  const rows = opts.lineItems
    .map(
      (item) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #e8f0ea;font-size:14px;">
          ${escapeHtml(item.name)}${item.quantity > 1 ? ` × ${item.quantity}` : ""}
        </td>
        <td style="padding:8px 0;border-bottom:1px solid #e8f0ea;font-size:14px;text-align:right;white-space:nowrap;">
          £${(item.amountCents / 100).toFixed(2)}
        </td>
      </tr>`
    )
    .join("");

  const impact =
    opts.causeLines && opts.causeLines.length > 0
      ? `<p style="margin:16px 0 8px;font-size:13px;font-weight:600;color:#1b4332;text-transform:uppercase;letter-spacing:0.06em;">Your impact</p>
         <ul style="margin:0 0 16px;padding-left:18px;color:#2d6a4f;">
           ${opts.causeLines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}
         </ul>
         <p style="margin:0 0 16px;font-size:13px;color:#5c7366;">
           Cause funding supports partner programmes — illustrative impact, not a GPS pin for a tree, and not product cashback.
         </p>`
      : "";

  const bodyHtml = `
    <p style="margin:0 0 14px;">Hi ${escapeHtml(name)},</p>
    <p style="margin:0 0 14px;">
      ${escapeHtml(opening)}
    </p>
    <p style="margin:0 0 6px;font-size:13px;color:#5c7366;">Order number</p>
    <p style="margin:0 0 16px;font-family:ui-monospace,monospace;font-weight:600;">${escapeHtml(opts.orderNumber)}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px;">
      ${rows || `<tr><td style="padding:8px 0;font-size:14px;">Your Forest Buddies order</td><td style="text-align:right;">£${total}</td></tr>`}
      <tr>
        <td style="padding:12px 0 0;font-weight:600;">Total</td>
        <td style="padding:12px 0 0;font-weight:600;text-align:right;">£${total}</td>
      </tr>
    </table>
    ${impact}
    ${ctaButton(`${appUrl}/dashboard`, "Track your impact")}
    <p style="margin:20px 0 0;font-size:14px;color:#5c7366;">
      Questions? Reply to this email or visit our returns guide anytime.
    </p>
  `;

  const text = `Hi ${name},

${opening}

Order number: ${opts.orderNumber}
Total: £${total}

${opts.lineItems.map((i) => `- ${i.name} × ${i.quantity}: £${(i.amountCents / 100).toFixed(2)}`).join("\n")}
${
  opts.causeLines && opts.causeLines.length > 0
    ? `\nImpact: ${opts.causeLines.join("; ")}\nCause funding supports partner programmes — illustrative impact, not product cashback.\n`
    : ""
}
Dashboard: ${appUrl}/dashboard

— Forest Buddies`;

  return {
    subject,
    html: emailLayout({
      preheader: `Order ${opts.orderNumber} confirmed — £${total}.`,
      title: "Order confirmed",
      bodyHtml,
    }),
    text,
  };
}

/** Cause-only gifts — never reuse shop order / shipping language. */
export function causeGiftEmailHtml(opts: {
  orderNumber: string;
  customerName?: string | null;
  amountTotalCents: number;
  /** Gift lines, e.g. "Trees · £5 to partner programmes" — never “1 tree planted”. */
  giftLines: string[];
  /** Dashboard Your impact (or login?next= that path) */
  impactTrackUrl: string;
  /** Demo / unpaid path — no Stripe charge */
  noCharge?: boolean;
}): { subject: string; html: string; text: string } {
  const appUrl = getAppUrlForEmail();
  const name = opts.customerName?.trim() || "there";
  const total = (opts.amountTotalCents / 100).toFixed(2);
  const impactUrl = opts.impactTrackUrl.trim() || `${appUrl}/dashboard/impact`;
  const subject = "Thank you — your Forest Buddies® cause gift";

  const giftRows =
    opts.giftLines.length > 0
      ? opts.giftLines
          .map(
            (line) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #e8f0ea;font-size:14px;">
          ${escapeHtml(line)}
        </td>
      </tr>`
          )
          .join("")
      : `<tr><td style="padding:8px 0;font-size:14px;">Cause gift to partner programmes</td></tr>`;

  const noChargeLine = opts.noCharge
    ? `<p style="margin:0 0 14px;font-weight:600;color:#1b4332;">No card was charged.</p>`
    : "";

  const receiptLine = opts.noCharge
    ? ""
    : `<p style="margin:0 0 16px;font-size:13px;color:#5c7366;">
         When payments are live, Stripe sends your card receipt separately.
       </p>`;

  const hasTreesGift = opts.giftLines.some((line) =>
    line.trim().toLowerCase().startsWith("trees")
  );
  const illustrativeTrees = hasTreesGift
    ? " For Trees, roughly £5 ≈ 1 tree unit toward partner programmes —"
    : " —";

  const bodyHtml = `
    ${noChargeLine}
    <p style="margin:0 0 14px;">Hi ${escapeHtml(name)},</p>
    <p style="margin:0 0 14px;">
      Thank you — your Forest Buddies® cause gift supports partner programmes.
    </p>
    <p style="margin:0 0 6px;font-size:13px;color:#5c7366;">Gift reference</p>
    <p style="margin:0 0 16px;font-family:ui-monospace,monospace;font-weight:600;">${escapeHtml(opts.orderNumber)}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px;">
      ${giftRows}
      <tr>
        <td style="padding:12px 0 0;font-weight:600;">Gift total · £${total}</td>
      </tr>
    </table>
    <p style="margin:16px 0 14px;font-size:14px;color:#2d6a4f;">
      Impact is illustrative.${illustrativeTrees} not a GPS pin for a planted tree,
      and not a live carbon audit.
    </p>
    ${receiptLine}
    ${ctaButton(impactUrl, "View your impact")}
    <p style="margin:16px 0 0;font-size:14px;">
      <a href="${appUrl}/donate" style="color:#1b4332;font-weight:600;">Support a cause</a>
      &nbsp;·&nbsp;
      <a href="${escapeHtml(impactUrl)}" style="color:#1b4332;font-weight:600;">Your impact</a>
    </p>
    <p style="margin:20px 0 0;font-size:14px;color:#5c7366;">
      Questions? Reply to this email anytime.
    </p>
  `;

  const text = `${opts.noCharge ? "No card was charged.\n\n" : ""}Hi ${name},

Thank you — your Forest Buddies® cause gift supports partner programmes.

Gift reference: ${opts.orderNumber}
Gift total: £${total}

${opts.giftLines.map((l) => `- ${l}`).join("\n") || "- Cause gift to partner programmes"}

Impact is illustrative.${hasTreesGift ? " For Trees, roughly £5 ≈ 1 tree unit toward partner programmes —" : " —"} not a GPS pin for a planted tree, and not a live carbon audit.
${opts.noCharge ? "" : "When payments are live, Stripe sends your card receipt separately.\n"}
View your impact: ${impactUrl}
Support a cause: ${appUrl}/donate

You’re receiving this because you made a Forest Buddies® cause gift.
Grown with care · Cause gifts fund partner programmes. Impact stays illustrative.

— Forest Buddies`;

  return {
    subject,
    html: emailLayout({
      preheader:
        "Your cause gift supports partner programmes — illustrative impact only.",
      title: "Thank you for your cause gift",
      bodyHtml,
      footerBlurb:
        "Grown with care · Cause gifts fund partner programmes. Impact stays illustrative.",
      receivingReason:
        "You’re receiving this because you made a Forest Buddies® cause gift.",
    }),
    text,
  };
}

export function abandonedCartEmailHtml(opts: {
  previewNames: string[];
  itemCount: number;
  totalPrice: number;
}): { subject: string; html: string; text: string } {
  const appUrl = getAppUrlForEmail();
  const names = opts.previewNames.slice(0, 3);
  const subject = "Your cart is waiting";
  const list = names
    .map((n) => `<li style="margin:0 0 6px;">${escapeHtml(n)}</li>`)
    .join("");

  const bodyHtml = `
    <p style="margin:0 0 14px;">Hi there,</p>
    <p style="margin:0 0 14px;">
      You left <strong>${opts.itemCount} item${opts.itemCount === 1 ? "" : "s"}</strong>
      (<strong>£${opts.totalPrice.toFixed(2)}</strong>) in your Forest Buddies cart.
      No rush — they’re still saved for you.
    </p>
    ${
      list
        ? `<ul style="margin:0 0 18px;padding-left:18px;color:#2d6a4f;">${list}</ul>`
        : ""
    }
    <p style="margin:0 0 14px;font-size:14px;color:#5c7366;">
      Finish checkout when you’re ready — and add a cause donation if you’d like
      this order to plant trees or fund ocean cleanups.
    </p>
    ${ctaButton(`${appUrl}/checkout`, "Resume checkout")}
    <p style="margin:16px 0 0;">
      <a href="${appUrl}/cart" style="color:#1b4332;font-weight:600;">View cart</a>
    </p>
  `;

  const text = `Your cart is waiting.

${opts.itemCount} item(s) · £${opts.totalPrice.toFixed(2)}
${names.map((n) => `- ${n}`).join("\n")}

Resume checkout: ${appUrl}/checkout

— Forest Buddies`;

  return {
    subject,
    html: emailLayout({
      preheader: "Your cart is still here when you’re ready.",
      title: "Your cart is waiting",
      bodyHtml,
    }),
    text,
  };
}

export function membershipSuccessEmailHtml(opts: {
  name?: string | null;
}): { subject: string; html: string; text: string } {
  const name = opts.name?.trim() || "there";
  const appUrl = getAppUrlForEmail();
  const subject = "You’re an Impact Member — welcome to the grove";

  const bodyHtml = `
    <p style="margin:0 0 14px;">Hi ${escapeHtml(name)},</p>
    <p style="margin:0 0 14px;">
      Your Impact Member subscription is active.
      <strong>Impact Member · £5/mo supports partner programmes and the Forest Buddies platform.</strong>
    </p>
    <ul style="margin:0 0 18px;padding-left:18px;color:#2d6a4f;">
      <li>
        <strong>£5/mo</strong> supports partner programmes and the Forest Buddies
        platform — not product cashback or a shopping balance.
      </li>
      <li>Impact Member badge on your profile</li>
      <li>Cancel anytime — benefits last until the end of the billing period</li>
    </ul>
    ${ctaButton(`${appUrl}/dashboard`, "Go to your dashboard")}
    <p style="margin:16px 0 0;">
      <a href="${appUrl}/marketplace" style="color:#1b4332;font-weight:600;">Continue to marketplace</a>
      &nbsp;·&nbsp;
      <a href="${appUrl}/donate" style="color:#1b4332;font-weight:600;">Support a cause</a>
    </p>
    <p style="margin:20px 0 0;font-size:14px;color:#5c7366;">
      Manage or cancel anytime from Membership — you keep benefits until the end
      of the billing period.
    </p>
  `;

  const text = `Hi ${name},

You're an Impact Member.
Impact Member · £5/mo supports partner programmes and the Forest Buddies platform.

- £5/mo supports partner programmes and the Forest Buddies platform — not product cashback or a shopping balance.
- Impact Member badge on your profile
- Cancel anytime — benefits last until the end of the billing period

Dashboard: ${appUrl}/dashboard
Marketplace: ${appUrl}/marketplace
Donate: ${appUrl}/donate

— Forest Buddies`;

  return {
    subject,
    html: emailLayout({
      preheader:
        "Impact Member · £5/mo supports partner programmes and the Forest Buddies platform.",
      title: "You’re an Impact Member",
      bodyHtml,
    }),
    text,
  };
}

export function hireRequestDecisionEmailHtml(opts: {
  listingTitle: string;
  dates: string;
  decision: "Confirmed" | "Declined";
  payUrl?: string;
  pricePounds?: number;
}): { subject: string; html: string; text: string } {
  const listing = opts.listingTitle.trim();
  const dates = opts.dates.trim();
  if (opts.decision === "Declined") {
    const subject = "Hire request declined";
    const line = "This request was declined.";
    return {
      subject,
      html: emailLayout({
        preheader: line,
        title: subject,
        bodyHtml: `<p style="margin:0;">${escapeHtml(line)}</p>`,
        footerBlurb: "Lea Valley Cycle Hire · Forest Buddies Seller Hub",
        receivingReason: "You’re receiving this because you asked to rent a bike.",
      }),
      text: line,
    };
  }

  const confirmLine =
    "Confirmed by the seller. Collect at the lock. This is not a card charge.";
  const price =
    typeof opts.pricePounds === "number" && opts.pricePounds > 0
      ? opts.pricePounds
      : null;
  const payUrl = opts.payUrl?.trim() ?? "";
  const payLabel = price ? `Pay £${price}` : "Pay";
  const subject = `Hire request confirmed — ${listing}`;
  const pickupHtml = LEA_VALLEY_HIRE_PICKUP_LINES.map(
    (line) =>
      `<li style="margin:0 0 6px;">${escapeHtml(line)}</li>`
  ).join("");
  const pickupText = LEA_VALLEY_HIRE_PICKUP_LINES.map(
    (line) => `· ${line}`
  ).join("\n");
  const bodyHtml = `
    <p style="margin:0 0 8px;font-weight:600;">${escapeHtml(listing)}</p>
    <p style="margin:0 0 10px;color:#5c7366;">Dates · ${escapeHtml(dates)}</p>
    <ul style="margin:0 0 16px;padding-left:18px;">
      ${pickupHtml}
    </ul>
    <p style="margin:0 0 16px;">${escapeHtml(confirmLine)}</p>
    ${payUrl ? ctaButton(payUrl, payLabel) : ""}
  `;
  const text = `${listing}\nDates · ${dates}\n${pickupText}\n\n${confirmLine}${
    payUrl ? `\n\n${payLabel}: ${payUrl}` : ""
  }`;
  return {
    subject,
    html: emailLayout({
      preheader: confirmLine,
      title: "Hire request confirmed",
      bodyHtml,
      footerBlurb: "Lea Valley Cycle Hire · Forest Buddies Seller Hub",
      receivingReason: "You’re receiving this because you asked to rent a bike.",
    }),
    text,
  };
}

/** Confirmation after Become a Seller submit — never the signup welcome email. */
export function sellerApplicationReceivedEmailHtml(opts: {
  name?: string | null;
  shopName: string;
  sellerType: "individual" | "business";
  servicesOffered?: string | null;
}): { subject: string; html: string; text: string } {
  const name = opts.name?.trim() || "there";
  const shop = opts.shopName.trim() || "your shop";
  const appUrl = getAppUrlForEmail();
  const sellerHubUrl = `${appUrl}/seller`;
  const supportUrl = `${appUrl}/support`;
  const typeLabel =
    opts.sellerType === "individual"
      ? "Individual / Self-Employed"
      : "Business / Company";
  const offerings = opts.servicesOffered?.trim() || "";
  const subject = SELLER_APPLICATION_SUBJECT;

  const bodyHtml = `
    <p style="margin:0 0 14px;">Hi ${escapeHtml(name)},</p>
    <p style="margin:0 0 14px;">
      We&apos;ve received your seller application for
      <strong>${escapeHtml(shop)}</strong> (${escapeHtml(typeLabel)}).
      This is a confirmation only — <strong>not</strong> an approval, and
      <strong>not</strong> your Forest Buddies account welcome email.
    </p>
    <p style="margin:0 0 14px;">
      Your shop is <strong>not live</strong> on the marketplace yet. Our team
      usually reviews applications within <strong>1–3 business days</strong>.
      When you&apos;re approved, you&apos;ll get a separate email with Seller Hub
      next steps.
    </p>
    ${
      offerings
        ? `<p style="margin:0 0 6px;font-size:13px;color:#5c7366;">Offerings on your application</p>
           <p style="margin:0 0 16px;">${escapeHtml(offerings)}</p>`
        : ""
    }
    <p style="margin:0 0 6px;font-size:13px;font-weight:600;color:#1b4332;text-transform:uppercase;letter-spacing:0.06em;">What happens next</p>
    <ul style="margin:0 0 18px;padding-left:18px;color:#2d6a4f;">
      <li>We review your application in Admin → Sellers</li>
      <li>You get an approval email if accepted</li>
      <li>Then open the Seller Hub and add your first product</li>
      <li>Your shop appears in the marketplace once you&apos;re approved and have a product</li>
    </ul>
    <p style="margin:0 0 18px;font-size:14px;color:#5c7366;">
      You do <strong>not</strong> need to add products, reopen the form, or email
      us to “activate” the shop while you wait — sit tight for the review email.
    </p>
    ${ctaButton(sellerHubUrl, "Open Seller Hub")}
    <p style="margin:20px 0 0;font-size:14px;color:#5c7366;">
      Questions? Email
      <a href="mailto:${SUPPORT_EMAIL}" style="color:#1b4332;font-weight:600;">${SUPPORT_EMAIL}</a>
      or visit
      <a href="${supportUrl}" style="color:#1b4332;font-weight:600;">Support</a>.
    </p>
  `;

  const text = `Hi ${name},

We've received your seller application for ${shop} (${typeLabel}).
This is a confirmation only — not an approval, and not your account welcome email.

Your shop is not live on the marketplace yet. We usually review within 1–3 business days. You'll get a separate approval email if accepted.

What happens next:
- We review your application
- You get an approval email if accepted
- Then open the Seller Hub and add your first product
- Your shop appears in the marketplace once you're approved and have a product

You do not need to add products, reopen the form, or email us to activate the shop while you wait.

${offerings ? `Offerings: ${offerings}\n\n` : ""}Seller Hub: ${sellerHubUrl}
Support: ${SUPPORT_EMAIL} · ${supportUrl}

— Forest Buddies`;

  return {
    subject,
    html: emailLayout({
      preheader:
        "We've received your seller application — confirmation only, not approval. Review in 1–3 business days.",
      title: "We've received your seller application",
      bodyHtml,
      receivingReason:
        "You’re receiving this because you submitted a seller application.",
    }),
    text,
  };
}

/** Sent once when Admin approves a listing — not welcome / application emails. */
export function productLiveEmailHtml(opts: {
  name?: string | null;
  productName: string;
  shopName: string;
  productUrl: string;
  sellerHubUrl: string;
}): { subject: string; html: string; text: string } {
  const name = opts.name?.trim() || "there";
  const product = opts.productName.trim() || "your product";
  const shop = opts.shopName.trim() || "your shop";
  const productUrl = opts.productUrl.trim();
  const sellerHubUrl = opts.sellerHubUrl.trim();
  const subject = PRODUCT_LIVE_SUBJECT;

  const bodyHtml = `
    <p style="margin:0 0 14px;">Hi ${escapeHtml(name)},</p>
    <p style="margin:0 0 14px;">
      Good news — <strong>${escapeHtml(product)}</strong> from
      <strong>${escapeHtml(shop)}</strong> is now live on Forest Buddies.
      Shoppers can find it on your public shop page.
    </p>
    ${ctaButton(productUrl, "View your live listing")}
    <p style="margin:16px 0 0;font-size:14px;color:#5c7366;">
      Manage listings anytime in the
      <a href="${escapeHtml(sellerHubUrl)}" style="color:#1b4332;font-weight:600;">Seller Hub</a>.
    </p>
    <p style="margin:20px 0 0;font-size:14px;color:#5c7366;">
      Glad you’re growing with us — keep the good stuff coming.
    </p>
  `;

  const text = `Hi ${name},

Good news — ${product} from ${shop} is now live on Forest Buddies.
Shoppers can find it on your public shop page.

View your live listing: ${productUrl}
Seller Hub: ${sellerHubUrl}

— Forest Buddies`;

  return {
    subject,
    html: emailLayout({
      preheader: `${product} is live on Forest Buddies.`,
      title: "Your product is now live",
      bodyHtml,
      receivingReason:
        "You’re receiving this because an admin approved your Forest Buddies product listing.",
    }),
    text,
  };
}

/** Sent only after admin approves a seller application — not the welcome email. */
export function sellerApprovedEmailHtml(opts: {
  name?: string | null;
  shopName: string;
}): { subject: string; html: string; text: string } {
  const name = opts.name?.trim() || "there";
  const shop = opts.shopName.trim() || "your shop";
  const appUrl = getAppUrlForEmail();
  const sellerHubUrl = `${appUrl}/seller`;
  const addProductUrl = `${appUrl}/seller?add=product`;
  const supportUrl = `${appUrl}/support`;
  const subject = SELLER_APPROVED_SUBJECT;

  const bodyHtml = `
    <p style="margin:0 0 14px;">Hi ${escapeHtml(name)},</p>
    <p style="margin:0 0 14px;">
      Your seller application for
      <strong>${escapeHtml(shop)}</strong> has been
      <strong>approved</strong>. You can now add products in the Seller Hub.
    </p>
    <p style="margin:0 0 6px;font-size:13px;font-weight:600;color:#1b4332;text-transform:uppercase;letter-spacing:0.06em;">What to do next</p>
    <ul style="margin:0 0 18px;padding-left:18px;color:#2d6a4f;">
      <li>Open the Seller Hub</li>
      <li>Add your first product (or hire / service listing)</li>
      <li>Once you have a product, your shop can appear in the marketplace</li>
    </ul>
    ${ctaButton(addProductUrl, "Add your first product")}
    <p style="margin:16px 0 0;font-size:14px;color:#5c7366;">
      Or open the
      <a href="${sellerHubUrl}" style="color:#1b4332;font-weight:600;">Seller Hub</a>
      anytime.
    </p>
    <p style="margin:20px 0 0;font-size:14px;color:#5c7366;">
      Listings still go through a quick review before they go live. Need a hand?
      Email
      <a href="mailto:${SUPPORT_EMAIL}" style="color:#1b4332;font-weight:600;">${SUPPORT_EMAIL}</a>
      or visit
      <a href="${supportUrl}" style="color:#1b4332;font-weight:600;">Support</a>.
    </p>
  `;

  const text = `Hi ${name},

Your seller application for ${shop} has been approved.
You can now add products in the Seller Hub.

What to do next:
1. Open the Seller Hub: ${sellerHubUrl}
2. Add your first product: ${addProductUrl}
3. Once you have a product, your shop can appear in the marketplace

Listings still go through a quick review before they go live.
Support: ${SUPPORT_EMAIL} · ${supportUrl}

— Forest Buddies`;

  return {
    subject,
    html: emailLayout({
      preheader:
        "Your seller application has been approved — open the Seller Hub and add your first product.",
      title: "Your seller application has been approved",
      bodyHtml,
      receivingReason:
        "You’re receiving this because your Forest Buddies seller application was approved.",
    }),
    text,
  };
}
