/**
 * Stable email template ids + subjects.
 * Seller flows must never reuse the welcome template or subject.
 */

export const WELCOME_TEMPLATE = "welcome" as const;
export const SELLER_APPLICATION_TEMPLATE =
  "seller_application_received" as const;
export const SELLER_APPROVED_TEMPLATE = "seller_approved" as const;
export const PRODUCT_LIVE_TEMPLATE = "product_live" as const;

export const WELCOME_EMAIL_SUBJECT =
  "Welcome to Forest Buddies — let’s grow something good";

export const SELLER_APPLICATION_SUBJECT =
  "We've received your seller application — Forest Buddies";

export const SELLER_APPROVED_SUBJECT =
  "Your seller application has been approved — Forest Buddies";

export const PRODUCT_LIVE_SUBJECT =
  "Your product is now live — Forest Buddies";

export const SUPPORT_EMAIL = "support@forestbuddies.com";

export type SellerEmailKind =
  | "seller_application"
  | "seller_approved"
  | "product_live";

/** True when a subject belongs to the signup welcome mail. */
export function isWelcomeEmailSubject(subject: string): boolean {
  const normalized = subject.trim().toLowerCase();
  return (
    normalized === WELCOME_EMAIL_SUBJECT.toLowerCase() ||
    normalized.startsWith("welcome to forest buddies")
  );
}

/** Guard: seller transactional sends must never use the welcome subject. */
export function assertSellerSubjectNotWelcome(
  kind: SellerEmailKind,
  subject: string
): string | null {
  if (isWelcomeEmailSubject(subject)) {
    return `Refusing ${kind} send — subject collides with welcome email.`;
  }
  return null;
}
