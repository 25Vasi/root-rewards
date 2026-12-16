import type { Metadata } from "next";

import { loadPublicMarketplaceSnapshot } from "@/lib/public-marketplace-server";

import MarketplaceClient from "./MarketplaceClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export const metadata: Metadata = {
  title: "Forest Buddies® Marketplace",
};

export default async function MarketplacePage() {
  const initialPublic = await loadPublicMarketplaceSnapshot();
  return <MarketplaceClient initialPublic={initialPublic} />;
}
