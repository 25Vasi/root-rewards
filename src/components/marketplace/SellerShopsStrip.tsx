"use client";

import { Store } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useForegroundRefresh } from "@/hooks/use-foreground-refresh";
import {
  isForestBuddiesStudio,
  loadApprovedStudioShop,
} from "@/lib/admin-seller-shops";
import {
  fetchPublicMarketplace,
  publicShopToSellerProfile,
  type PublicMarketplaceShop,
} from "@/lib/public-marketplace";
import { mergeLocalAndDurableShops } from "@/lib/shop-dedupe";
import {
  SELLERS_STORAGE_KEY,
  ensureDemoShops,
  listPublicShops,
} from "@/lib/seller-storage";
import type { SellerProfile } from "@/types";

function shopLabel(shop: SellerProfile): string {
  return shop.tradingName?.trim() || shop.shopName;
}

function sortShops(shops: SellerProfile[]): SellerProfile[] {
  return [...shops].sort((a, b) => shopLabel(a).localeCompare(shopLabel(b)));
}

/** All approved shops (same six Admin Sellers shows) — hide paused/rejected. */
export function SellerShopsStrip({
  initialShops = [],
}: {
  initialShops?: PublicMarketplaceShop[];
}) {
  const [shops, setShops] = useState<SellerProfile[]>(() =>
    sortShops(initialShops.map(publicShopToSellerProfile))
  );
  const initialRef = useRef(initialShops);
  initialRef.current = initialShops;
  const loadSeq = useRef(0);

  const refresh = useCallback(() => {
    const seq = ++loadSeq.current;
    const stale = () => seq !== loadSeq.current;
    ensureDemoShops();
    const local = listPublicShops();
    const seeded = initialRef.current.map(publicShopToSellerProfile);
    if (!stale()) {
      setShops(sortShops(mergeLocalAndDurableShops(local, seeded)));
    }
    void Promise.all([
      loadApprovedStudioShop().catch((err) => {
        console.warn("[marketplace] Studio shop was not listed", err);
        return null;
      }),
      fetchPublicMarketplace(),
    ]).then(([studio, durable]) => {
      if (stale()) return;
      // A failed fetch must not wipe the server snapshot or this device's shops.
      const durableShops = durable.ok
        ? durable.shops.map(publicShopToSellerProfile)
        : seeded;
      let next = mergeLocalAndDurableShops(local, durableShops);
      if (
        studio &&
        (studio.products?.length ?? 0) > 0 &&
        !next.some((shop) => isForestBuddiesStudio(shop))
      ) {
        next = mergeLocalAndDurableShops([...next, studio], []);
      }
      setShops(sortShops(next));
    });
  }, []);

  useEffect(() => {
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (e.key === SELLERS_STORAGE_KEY || e.key === null) refresh();
    };
    const onCustom = () => refresh();
    window.addEventListener("storage", onStorage);
    window.addEventListener("forest-buddies-sellers-updated", onCustom);
    return () => {
      loadSeq.current += 1;
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("forest-buddies-sellers-updated", onCustom);
    };
  }, [refresh]);

  useForegroundRefresh(refresh);

  if (shops.length === 0) return null;

  return (
    <div className="mb-6 rounded-2xl border border-emerald-200 bg-gradient-to-r from-emerald-50/80 via-cream to-background p-4 sm:mb-8 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-emerald-900">
            <Store className="size-4 shrink-0" />
            <h2 className="font-heading text-lg font-semibold">Eco brand shops</h2>
          </div>
          <p className="mt-1 text-sm text-emerald-800/80">
            Approved shops with at least one listing — goods, services, and hire.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          nativeButton={false}
          render={<Link href="/shop" />}
        >
          All shops
        </Button>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {shops.map((shop) => (
          <Link
            key={shop.uid}
            href={`/shop/${shop.slug}`}
            className="inline-flex min-h-11 items-center rounded-full border border-emerald-200 bg-white px-4 py-2 text-sm font-medium text-emerald-950 hover:bg-emerald-100"
          >
            {shopLabel(shop)}
          </Link>
        ))}
      </div>
    </div>
  );
}
