/**
 * Amazon affiliate click-throughs.
 * The server stores a daily total only — no product, email, URL, or IP.
 */

export const AMAZON_CLICK_COUNTS_NOTE =
  "Affiliate click-throughs only. Last 7 days includes today.";

/** Best-effort ping. The local outbound ledger still records the click if this fails. */
export function reportAmazonAffiliateClick(
  platformId: string | null | undefined
): void {
  if (platformId !== "amazon") return;
  if (typeof window === "undefined" || typeof fetch !== "function") return;
  try {
    void fetch("/api/amazon-clicks", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      keepalive: true,
    }).catch(() => {
      // The next Amazon click can try again.
    });
  } catch {
    // A broken fetch must not block the outbound link.
  }
}
