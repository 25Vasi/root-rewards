import "server-only";

import {
  publicProductsFromShops,
  publicShopsFromApplications,
  type PublicMarketplaceProduct,
  type PublicMarketplaceShop,
} from "@/lib/public-marketplace";
import { listStoredShopApplicationsDetailed } from "@/lib/shop-applications-server";

/** Fresh approved shops for SSR. Not the browser HTTP cache. */
export async function loadPublicMarketplaceSnapshot(): Promise<{
  shops: PublicMarketplaceShop[];
  products: PublicMarketplaceProduct[];
}> {
  try {
    const result = await listStoredShopApplicationsDetailed(null);
    const shops = publicShopsFromApplications(result.applications);
    return { shops, products: publicProductsFromShops(shops) };
  } catch (err) {
    console.warn("[marketplace] server snapshot failed", err);
    return { shops: [], products: [] };
  }
}
