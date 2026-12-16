import { loadPublicMarketplaceSnapshot } from "@/lib/public-marketplace-server";

import { ShopsIndexClient } from "./shops-index-client";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export default async function ShopsIndexPage() {
  const { shops } = await loadPublicMarketplaceSnapshot();
  return <ShopsIndexClient initialShops={shops} />;
}
