import { getAppUrlForEmail } from "@/lib/email/config";
import {
  listingKindNoun,
  productLiveSubject,
  SELLER_APPLICATION_SUBJECT,
  SELLER_APPROVED_SUBJECT,
  type LiveListingType,
} from "@/lib/email/kinds";
import {
  ctaButton,
  detailsTable,
  detailsText,
  emailLayout,
  escapeHtml,
  headerSafe,
  listHtml,
  paragraph,
  sectionHeading,
  supportLineHtml,
  supportLineText,
  textLink,
  textSignature,
  type EmailDetailRow,
} from "@/lib/email/layout";

export type RenderedEmail = { subject: string; html: string; text: string };

const SELLER_FOOTER =
  "Forest Buddies Seller Hub · Sustainable makers, services and hire, reviewed with care.";

export function sellerTypeLabel(type: string | null | undefined): string {
  return type === "individual"
    ? "Individual / self-employed"
    : "Business / company";
}

export function listingTypeLabel(type: LiveListingType | undefined): string {
  if (type === "service") return "Service";
  if (type === "rental") return "Hire";
  return "Product";
}

function formatPrice(price: number | null | undefined): string | null {
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) {
    return null;
  }
  return `£${price.toFixed(price % 1 === 0 ? 0 : 2)}`;
}

function formatDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London",
  });
}

/** Only remote https images are embedded; most clients block data: URLs. */
export function emailSafeImageUrl(url: string | null | undefined): string | null {
  const trimmed = String(url ?? "").trim();
  return /^https:\/\//i.test(trimmed) ? trimmed : null;
}

function greetingName(name: string | null | undefined): string {
  return headerSafe(name ?? "", 80) || "there";
}

/** Confirmation after Become a Seller submit — never the signup welcome email. */
export function sellerApplicationReceivedEmailHtml(opts: {
  name?: string | null;
  shopName: string;
  sellerType: "individual" | "business";
  servicesOffered?: string | null;
  appliedAt?: string | null;
}): RenderedEmail {
  const name = greetingName(opts.name);
  const shop = headerSafe(opts.shopName) || "your shop";
  const appUrl = getAppUrlForEmail();
  const sellerHubUrl = `${appUrl}/seller`;
  const offerings = opts.servicesOffered?.trim() || "";
  const subject = SELLER_APPLICATION_SUBJECT;

  const details: EmailDetailRow[] = [
    { label: "Shop name", value: shop },
    { label: "Seller type", value: sellerTypeLabel(opts.sellerType) },
    { label: "Offerings", value: offerings },
    { label: "Submitted", value: formatDate(opts.appliedAt ?? null) },
    { label: "Status", value: "Pending review" },
  ];

  const bodyHtml = `
    ${paragraph(`Hi ${escapeHtml(name)},`)}
    ${paragraph(
      `Thanks for applying to sell on Forest Buddies. We&#39;ve received your seller application for <strong>${escapeHtml(shop)}</strong> and it&#39;s now in our review queue.`
    )}
    ${detailsTable(details)}
    ${sectionHeading("What happens next")}
    ${listHtml(
      [
        "Our team reviews your application, usually within <strong>1–3 business days</strong>.",
        "You&#39;ll get an email as soon as a decision is made.",
        "Once approved, you can open the Seller Hub and add your first product, service or hire listing.",
        "Each listing gets a quick check before it goes live in the marketplace.",
      ],
      { ordered: true }
    )}
    ${paragraph(
      "There&#39;s nothing else you need to do right now — your shop isn&#39;t public yet, and you don&#39;t need to resubmit the form.",
      { muted: true }
    )}
    ${ctaButton(sellerHubUrl, "View application status")}
    <div style="height:20px;"></div>
    ${supportLineHtml(appUrl)}
  `;

  const text = `Hi ${name},

Thanks for applying to sell on Forest Buddies. We've received your seller application for ${shop} and it's now in our review queue.

${detailsText(details)}

What happens next:
1. Our team reviews your application, usually within 1–3 business days.
2. You'll get an email as soon as a decision is made.
3. Once approved, you can open the Seller Hub and add your first product, service or hire listing.
4. Each listing gets a quick check before it goes live in the marketplace.

There's nothing else you need to do right now — your shop isn't public yet, and you don't need to resubmit the form.

View application status: ${sellerHubUrl}

${supportLineText(appUrl)}

${textSignature(appUrl)}`;

  return {
    subject,
    html: emailLayout({
      preheader: `Application received for ${shop} — we usually review within 1–3 business days.`,
      title: "Application received",
      bodyHtml,
      footerBlurb: SELLER_FOOTER,
      receivingReason:
        "You’re receiving this because you applied to sell on Forest Buddies.",
    }),
    text,
  };
}

/** Sent only after admin approves a seller application — not the welcome email. */
export function sellerApprovedEmailHtml(opts: {
  name?: string | null;
  shopName: string;
}): RenderedEmail {
  const name = greetingName(opts.name);
  const shop = headerSafe(opts.shopName) || "your shop";
  const appUrl = getAppUrlForEmail();
  const sellerHubUrl = `${appUrl}/seller`;
  const addListingUrl = `${appUrl}/seller?add=product`;
  const subject = SELLER_APPROVED_SUBJECT;

  const bodyHtml = `
    ${paragraph(`Hi ${escapeHtml(name)},`)}
    ${paragraph(
      `Great news — your seller application for <strong>${escapeHtml(shop)}</strong> has been <strong>approved</strong>. You can now create your shop and list products. Welcome to the Forest Buddies seller community.`
    )}
    ${sectionHeading("Your next steps")}
    ${listHtml(
      [
        `Open the ${textLink(sellerHubUrl, "Seller Hub")} and check your shop profile (bio, location, story).`,
        `${textLink(addListingUrl, "Add your first listing")} — a product, a bookable service, or an item for hire. Clear photos and honest descriptions help it get approved quickly.`,
        "We review each new listing (usually within 1–2 business days) and email you the moment it&#39;s live.",
        "Once a listing is live, your shop appears in the marketplace for shoppers to find.",
      ],
      { ordered: true }
    )}
    ${ctaButton(sellerHubUrl, "Open Seller Hub")}
    ${paragraph(
      `<span style="display:inline-block;margin-top:14px;">Ready now? ${textLink(addListingUrl, "Add your first listing")}</span>`,
      { muted: true }
    )}
    ${supportLineHtml(appUrl)}
  `;

  const text = `Hi ${name},

Great news — your seller application for ${shop} has been approved. You can now create your shop and list products. Welcome to the Forest Buddies seller community.

Your next steps:
1. Open the Seller Hub and check your shop profile: ${sellerHubUrl}
2. Add your first listing (product, bookable service, or hire): ${addListingUrl}
3. We review each new listing (usually within 1–2 business days) and email you the moment it's live.
4. Once a listing is live, your shop appears in the marketplace.

${supportLineText(appUrl)}

${textSignature(appUrl)}`;

  return {
    subject,
    html: emailLayout({
      preheader: `${shop} is approved — open the Seller Hub and add your first listing.`,
      title: "You’re approved to sell",
      bodyHtml,
      footerBlurb: SELLER_FOOTER,
      receivingReason:
        "You’re receiving this because your Forest Buddies seller application was approved.",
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
  listingType?: LiveListingType;
  price?: number | null;
  imageUrl?: string | null;
}): RenderedEmail {
  const name = greetingName(opts.name);
  const product = headerSafe(opts.productName) || "your listing";
  const shop = headerSafe(opts.shopName) || "your shop";
  const productUrl = opts.productUrl.trim();
  const sellerHubUrl = opts.sellerHubUrl.trim();
  const appUrl = getAppUrlForEmail();
  const type = opts.listingType ?? "product";
  const noun = listingKindNoun(type);
  const subject = productLiveSubject(type);
  const image = emailSafeImageUrl(opts.imageUrl);

  const audienceLine =
    type === "service"
      ? "Customers can now find it in the marketplace and send you booking requests."
      : type === "rental"
        ? "Customers can now find it in the marketplace and send you hire requests for their dates."
        : "Shoppers can now find it in the marketplace and buy it from your shop page.";
  const tipLine =
    type === "service"
      ? "Keep your availability and delivery details up to date so booking requests match what you can offer."
      : type === "rental"
        ? "Keep hire periods, deposit and pickup details current — you confirm each request before payment."
        : "Keep stock levels and photos up to date so shoppers always see what’s available.";

  const details: EmailDetailRow[] = [
    { label: "Listing", value: product },
    { label: "Type", value: listingTypeLabel(type) },
    { label: "Price", value: formatPrice(opts.price) },
    { label: "Shop", value: shop },
  ];

  const imageHtml = image
    ? `<a href="${escapeHtml(productUrl)}" style="display:block;margin:0 0 18px;"><img src="${escapeHtml(image)}" alt="${escapeHtml(product)}" width="504" style="display:block;width:100%;max-width:504px;height:auto;border-radius:14px;border:1px solid #d8e8dc;" /></a>`
    : "";

  const bodyHtml = `
    ${paragraph(`Hi ${escapeHtml(name)},`)}
    ${paragraph(
      `Good news — your ${escapeHtml(noun)} <strong>${escapeHtml(product)}</strong> has been approved and is now live on Forest Buddies. ${escapeHtml(audienceLine)}`
    )}
    ${imageHtml}
    ${detailsTable(details)}
    ${ctaButton(productUrl, "View your live listing")}
    <div style="height:18px;"></div>
    ${paragraph(escapeHtml(tipLine), { muted: true })}
    ${paragraph(
      `Edit this listing or add more anytime in the ${textLink(sellerHubUrl, "Seller Hub")}.`,
      { muted: true }
    )}
    ${supportLineHtml(appUrl)}
  `;

  const text = `Hi ${name},

Good news — your ${noun} "${product}" has been approved and is now live on Forest Buddies. ${audienceLine}

${detailsText(details)}

View your live listing: ${productUrl}

${tipLine}
Seller Hub: ${sellerHubUrl}

${supportLineText(appUrl)}

${textSignature(appUrl)}`;

  const titleNoun = noun.charAt(0).toUpperCase() + noun.slice(1);
  return {
    subject,
    html: emailLayout({
      preheader: `${product} is live on Forest Buddies.`,
      title: `${titleNoun} live`,
      bodyHtml,
      footerBlurb: SELLER_FOOTER,
      receivingReason:
        "You’re receiving this because an admin approved one of your Forest Buddies listings.",
    }),
    text,
  };
}

export type AdminApplicationReviewInput = {
  applicationId: string;
  shopName: string;
  applicantName?: string | null;
  applicantEmail?: string | null;
  sellerType?: string | null;
  companyName?: string | null;
  servicesOffered?: string | null;
  appliedAt?: string | null;
  reviewUrl: string;
};

/** Admin alert: a new seller application is waiting in Admin → Sellers. */
export function adminSellerApplicationReviewEmailHtml(
  opts: AdminApplicationReviewInput
): RenderedEmail {
  const appUrl = getAppUrlForEmail();
  const shop = headerSafe(opts.shopName) || "Unnamed shop";
  const subject = `New seller application: ${shop} — Forest Buddies admin`;
  const company = opts.companyName?.trim();
  const details: EmailDetailRow[] = [
    { label: "Shop name", value: shop },
    { label: "Applicant", value: opts.applicantName?.trim() || null },
    { label: "Email", value: opts.applicantEmail?.trim() || null },
    { label: "Seller type", value: sellerTypeLabel(opts.sellerType) },
    {
      label: "Company",
      value: company && company !== opts.shopName.trim() ? company : null,
    },
    { label: "Offerings", value: opts.servicesOffered?.trim() || null },
    { label: "Submitted", value: formatDate(opts.appliedAt ?? null) },
    { label: "Application ID", value: opts.applicationId },
  ];

  const bodyHtml = `
    ${paragraph(
      `A new seller application for <strong>${escapeHtml(shop)}</strong> is waiting for review.`
    )}
    ${detailsTable(details)}
    ${ctaButton(opts.reviewUrl, "Review in Admin → Sellers")}
    <div style="height:18px;"></div>
    ${paragraph(
      "The applicant has been sent a confirmation and told to expect a decision within 1–3 business days. Approving sends them the Seller Hub next-steps email automatically.",
      { muted: true }
    )}
  `;

  const text = `A new seller application for ${shop} is waiting for review.

${detailsText(details)}

Review in Admin → Sellers: ${opts.reviewUrl}

The applicant has been sent a confirmation and told to expect a decision within 1–3 business days. Approving sends them the Seller Hub next-steps email automatically.

${textSignature(appUrl)}`;

  return {
    subject,
    html: emailLayout({
      preheader: `${shop} applied to sell — review in Admin → Sellers.`,
      title: "New seller application",
      bodyHtml,
      footerBlurb: "Forest Buddies admin notification",
      receivingReason:
        "You’re receiving this because you’re a Forest Buddies admin.",
    }),
    text,
  };
}

export type AdminListingReviewInput = {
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
  reviewUrl: string;
};

/** Admin alert: a seller submitted a new listing that needs approval. */
export function adminListingReviewEmailHtml(
  opts: AdminListingReviewInput
): RenderedEmail {
  const appUrl = getAppUrlForEmail();
  const shop = headerSafe(opts.shopName) || "Unnamed shop";
  const listing = headerSafe(opts.listingName) || "Untitled listing";
  const type = opts.listingType ?? "product";
  const noun = listingKindNoun(type);
  const subject = `New ${noun} to review: ${listing} (${shop}) — Forest Buddies admin`;
  const description = (opts.description ?? "").trim();
  const shortDescription =
    description.length > 280 ? `${description.slice(0, 277)}…` : description;
  const image = emailSafeImageUrl(opts.imageUrl);
  const details: EmailDetailRow[] = [
    { label: "Listing", value: listing },
    { label: "Type", value: listingTypeLabel(type) },
    { label: "Category", value: opts.category?.trim() || null },
    { label: "Price", value: formatPrice(opts.price) },
    { label: "Shop", value: shop },
    { label: "Seller email", value: opts.sellerEmail?.trim() || null },
    { label: "Photo", value: opts.imageUrl?.trim() ? "Attached" : "Missing" },
    { label: "Listing ID", value: opts.listingId },
  ];

  const imageHtml = image
    ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(listing)}" width="504" style="display:block;width:100%;max-width:504px;height:auto;margin:0 0 18px;border-radius:14px;border:1px solid #d8e8dc;" />`
    : "";

  const bodyHtml = `
    ${paragraph(
      `<strong>${escapeHtml(shop)}</strong> submitted a new ${escapeHtml(noun)} that needs approval before it goes live.`
    )}
    ${imageHtml}
    ${detailsTable(details)}
    ${shortDescription ? `${paragraph(`<em>${escapeHtml(shortDescription)}</em>`, { muted: true })}` : ""}
    ${ctaButton(opts.reviewUrl, "Review in Admin → Sellers")}
    <div style="height:18px;"></div>
    ${paragraph(
      "Approving the listing publishes it and emails the seller a link to the live page.",
      { muted: true }
    )}
  `;

  const text = `${shop} submitted a new ${noun} that needs approval before it goes live.

${detailsText(details)}
${shortDescription ? `\n"${shortDescription}"\n` : ""}
Review in Admin → Sellers: ${opts.reviewUrl}

Approving the listing publishes it and emails the seller a link to the live page.

${textSignature(appUrl)}`;

  return {
    subject,
    html: emailLayout({
      preheader: `${listing} from ${shop} is waiting for review.`,
      title: `New ${noun} to review`,
      bodyHtml,
      footerBlurb: "Forest Buddies admin notification",
      receivingReason:
        "You’re receiving this because you’re a Forest Buddies admin.",
    }),
    text,
  };
}
