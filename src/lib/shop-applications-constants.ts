/**
 * Single source of truth for seller / shop application Firestore identity.
 * Used by submit, resync, cancel, approve, Admin Sellers, emails, diagnostics.
 */

export const SHOP_APPLICATIONS_COLLECTION = "shopApplications" as const;

/** Firestore database id used by Admin SDK + REST. */
export const SHOP_APPLICATIONS_DATABASE = "(default)" as const;

/** Production Firebase project (also in .firebaserc). */
export const SHOP_APPLICATIONS_PROJECT_ID = "rootrewards-76775" as const;

/**
 * Normalize document ids for stable matching.
 * Firebase Auth UIDs are [A-Za-z0-9] (case folded) — preserve `_`/`-`,
 * lowercase for case-insensitive admin/client lookups.
 */
export function cleanShopApplicationId(id: string): string {
  return id
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 128);
}

export function shopApplicationDocPath(id: string): string {
  const clean = cleanShopApplicationId(id);
  return clean
    ? `${SHOP_APPLICATIONS_COLLECTION}/${clean}`
    : SHOP_APPLICATIONS_COLLECTION;
}

/** Demo marketplace shops — never treat as seller applications. */
export const DEMO_SHOP_APPLICATION_IDS = new Set([
  "demo-green-grove",
  "demo-tide-line",
  "demo-leaf-counsel",
  "demo-stitch-salvage",
  "demo-bloom-path",
  "demo-patch-garden",
  "demo-lea-valley-cycle-hire",
]);

/** Subdoc used by diagnostics dry-run (owner write + delete). */
export const SHOP_APPLICATION_DIAGNOSTICS_DOC = "ping" as const;

export type ShopApplicationCredentialPath =
  | "admin-sdk"
  | "rest+idToken"
  | "rest+apiKey"
  | "none";
