import { ADMIN_EMAIL } from "@/lib/admin";

/**
 * Admin review notifications (new seller application / new seller listing).
 * Recipient is always the admin inbox — never the applicant or seller.
 */
export function resolveAdminNotificationRecipient(): string {
  const override = process.env.ADMIN_NOTIFICATION_EMAIL?.trim().toLowerCase();
  if (override && override.includes("@")) return override;
  return ADMIN_EMAIL.toLowerCase();
}

/** Admin → Sellers deep link (admin page reads ?tab=sellers&shop=). */
export function adminSellersReviewUrl(appUrl: string, shopId?: string | null): string {
  const origin = appUrl.trim().replace(/\/$/, "");
  const params = new URLSearchParams({ tab: "sellers" });
  const shop = shopId?.trim();
  if (shop) params.set("shop", shop);
  return `${origin}/admin?${params.toString()}`;
}

/**
 * Notify admin only when the application doc was freshly created (or reopened
 * after a cancel). Resubmits / resaves return `existed: true` and are skipped.
 */
export function shouldNotifyAdminOfApplication(opts: {
  existed: boolean | undefined;
  status: string | undefined;
}): boolean {
  return opts.existed !== true && opts.status === "pending";
}

/**
 * Notify admin only the first time a listing id lands on the shop doc as
 * Pending. Edits of an existing row (pending, approved or rejected) are skipped.
 */
export function shouldNotifyAdminOfListing(opts: {
  priorExists: boolean;
  status: string | undefined;
}): boolean {
  return !opts.priorExists && opts.status === "pending";
}

export function adminApplicationDedupeKey(
  applicationId: string,
  appliedAt?: string | null
): string {
  return `application:${applicationId.trim().toLowerCase()}:${(appliedAt ?? "").trim()}`;
}

export function adminListingDedupeKey(
  applicationId: string,
  listingId: string
): string {
  return `listing:${applicationId.trim().toLowerCase()}:${listingId.trim()}`;
}

const claimed = new Set<string>();

/**
 * Warm-instance guard against double-submits racing the durable checks.
 * Returns false when the key was already claimed in this process.
 */
export function claimAdminNotification(key: string): boolean {
  if (claimed.has(key)) return false;
  claimed.add(key);
  return true;
}

/** Release a claim after a failed send so a later genuine trigger can retry. */
export function releaseAdminNotification(key: string): void {
  claimed.delete(key);
}
