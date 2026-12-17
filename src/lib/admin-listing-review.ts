import { isForestBuddiesStudio } from "@/lib/admin-seller-shops";
import { loadAllSellers, saveAllSellers } from "@/lib/seller-storage";
import { STUDIO_TEE_ID, isStudioTeeName } from "@/lib/studio-listing";
import type {
  ProductApprovalStatus,
  SellerProduct,
  SellerProfile,
} from "@/types";

type ReviewApplication = {
  id: string;
  slug?: string;
  email: string;
  shopName: string;
  appliedAt?: string;
};

/**
 * Ensure the seller + listing exist in local storage before approval sync.
 * Marketplace sync reads full product fields from this device; a Firestore-only
 * submit (other device) otherwise has nothing to copy onto the catalog.
 */
export function ensureLocalSellerListingForReview(args: {
  sellerUid: string;
  productId: string;
  product?: SellerProduct;
  status: ProductApprovalStatus;
  shopApplications: ReviewApplication[];
  sellers: SellerProfile[];
}): void {
  const { sellerUid, productId, product, status, shopApplications, sellers } =
    args;
  if (!product) return;

  const all = loadAllSellers();
  const shop = all[sellerUid];
  if (shop && !shop.products.some((row) => row.id === productId)) {
    all[sellerUid] = {
      ...shop,
      products: [{ ...product, status }, ...shop.products],
    };
    saveAllSellers(all);
    return;
  }
  if (shop) return;

  const uidKey = sellerUid.trim().toLowerCase();
  const app = shopApplications.find(
    (row) =>
      row.id.trim().toLowerCase() === uidKey ||
      (row.slug || "").trim().toLowerCase() === uidKey
  );
  const fromLocal = sellers.find((row) => row.uid === sellerUid);
  const base =
    fromLocal ??
    (app
      ? ({
          uid: app.id,
          email: app.email,
          shopName: app.shopName,
          slug: app.slug || app.id,
          status: "approved",
          products: [] as SellerProduct[],
          earnings: {
            total: 0,
            pending: 0,
            available: 0,
            thisMonth: 0,
            orders: 0,
          },
          analytics: {
            views: 0,
            viewsThisMonth: 0,
            sales: 0,
            salesThisMonth: 0,
            conversionRate: 0,
          },
          payouts: [],
          appliedAt: app.appliedAt,
          bio: "",
        } as SellerProfile)
      : null);
  if (!base) return;

  all[sellerUid] = {
    ...base,
    products: [{ ...product, status }],
  };
  saveAllSellers(all);
}

/** Forest Buddies studio tee uses its own application id, not the listing id. */
export async function approveStudioTeeListing(opts: {
  idToken?: string;
  adminEmail: string;
}): Promise<boolean> {
  const res = await fetch("/api/shop-applications", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      "x-admin-email": opts.adminEmail,
      ...(opts.idToken ? { Authorization: `Bearer ${opts.idToken}` } : {}),
    },
    body: JSON.stringify({ id: STUDIO_TEE_ID, adminEmail: opts.adminEmail }),
  });
  if (!res.ok) return false;

  const all = loadAllSellers();
  let changed = false;
  for (const key of Object.keys(all)) {
    if (key.startsWith("demo-")) continue;
    const shop = all[key];
    if (!shop || !isForestBuddiesStudio(shop)) continue;
    if (
      !shop.products?.some(
        (product) =>
          isStudioTeeName(product.name) && product.status !== "approved"
      )
    ) {
      continue;
    }
    all[key] = {
      ...shop,
      products: shop.products.map((product) =>
        isStudioTeeName(product.name)
          ? {
              ...product,
              status: "approved" as const,
              autoApproved: false,
              reviewedAt: new Date().toISOString(),
            }
          : product
      ),
    };
    changed = true;
  }
  if (changed) saveAllSellers(all);
  return true;
}
