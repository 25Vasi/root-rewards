/**
 * Admin Overview finance placeholders and Amazon listing counts.
 * Wire real Amazon Associates / subscription invoices here later.
 */

import { isAffiliateProduct } from "@/lib/commerce-type";
import { PLATFORM_FEE_PERCENT } from "@/lib/platform-fee";
import type { Product } from "@/types";

export type AmazonAffiliateEarningsPlaceholder = {
  /** Display amount until Associates reports are connected. */
  amountGbp: number;
  /** Short status for the card hint. */
  statusLabel: string;
  /** Where to plug in real earnings later. */
  connectNote: string;
};

/** Placeholder until Amazon Associates earnings are ingested. */
export const AMAZON_AFFILIATE_EARNINGS_PLACEHOLDER: AmazonAffiliateEarningsPlaceholder =
  {
    amountGbp: 0,
    statusLabel: "Coming soon",
    connectNote:
      "Connect Amazon Associates earnings reports here when available.",
  };

export type PlatformCostLine = {
  id: string;
  label: string;
  /** Null means amount not configured yet. */
  amountGbp: number | null;
  cadence: "monthly" | "yearly";
  /** Next payment / renewal note for the schedule area. */
  nextPaymentNote: string;
};

/**
 * Fixed running costs for the platform. Amounts stay null until invoices
 * are wired; labels and cadence are ready for real data.
 */
export const PLATFORM_FIXED_COSTS: PlatformCostLine[] = [
  {
    id: "hosting",
    label: "Hosting (Vercel)",
    amountGbp: null,
    cadence: "monthly",
    nextPaymentNote: "Next payment: TBD",
  },
  {
    id: "firebase",
    label: "Firebase / Firestore",
    amountGbp: null,
    cadence: "monthly",
    nextPaymentNote: "Next payment: TBD",
  },
  {
    id: "domain",
    label: "Domain & email",
    amountGbp: null,
    cadence: "yearly",
    nextPaymentNote: "Next renewal: TBD",
  },
];

export const PLATFORM_FEE_OVERVIEW = {
  percent: PLATFORM_FEE_PERCENT,
  label: "Forest Buddies fee",
  hint: `${PLATFORM_FEE_PERCENT}% of first-party (Stripe) sales`,
} as const;

/** Count Amazon affiliate products currently in the admin catalog. */
export function countAmazonAffiliateListings(
  products: ReadonlyArray<
    Pick<Product, "commerceType" | "amazonAffiliateUrl">
  >
): number {
  return products.reduce(
    (n, product) => n + (isAffiliateProduct(product) ? 1 : 0),
    0
  );
}

/** Sum known fixed costs; null when every line is still TBD. */
export function sumKnownPlatformCostsGbp(
  lines: ReadonlyArray<PlatformCostLine> = PLATFORM_FIXED_COSTS
): number | null {
  let total = 0;
  let any = false;
  for (const line of lines) {
    if (line.amountGbp == null) continue;
    any = true;
    total += line.amountGbp;
  }
  return any ? Math.round(total * 100) / 100 : null;
}
