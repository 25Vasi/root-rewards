"use client";

import { Store } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  isForestBuddiesStudio,
  loadApprovedStudioShop,
} from "@/lib/admin-seller-shops";
import {
  SELLERS_STORAGE_KEY,
  ensureDemoShops,
  listPublicShops,
} from "@/lib/seller-storage";
import type { SellerProfile } from "@/types";

function shopLabel(shop: SellerProfile): string {
  return shop.tradingName?.trim() || shop.shopName;
}

/** All approved shops (same six Admin Sellers shows) — hide paused/rejected. */
export function SellerShopsStrip() {
  const [shops, setShops] = useState<SellerProfile[]>([]);

  useEffect(() => {
    function refresh() {
      ensureDemoShops();
      const local = listPublicShops().sort((a, b) =>
        shopLabel(a).localeCompare(shopLabel(b))
      );
      setShops(local);
      void loadApprovedStudioShop()
        .then((studio) => {
          if (
            !studio ||
            (studio.products?.length ?? 0) === 0 ||
            local.some((shop) => isForestBuddiesStudio(shop))
          ) {
            return;
          }
          setShops(
            [...local, studio].sort((a, b) =>
              shopLabel(a).localeCompare(shopLabel(b))
            )
          );
        })
        .catch((err) => {
          console.warn("[marketplace] Studio shop was not listed", err);
        });
    }
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (e.key === SELLERS_STORAGE_KEY || e.key === null) refresh();
    };
    const onCustom = () => refresh();
    window.addEventListener("storage", onStorage);
    window.addEventListener("forest-buddies-sellers-updated", onCustom);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("forest-buddies-sellers-updated", onCustom);
    };
  }, []);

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
            className="inline-flex min-h-10 items-center rounded-full border border-emerald-200 bg-white px-4 py-2 text-sm font-medium text-emerald-950 hover:bg-emerald-100"
          >
            {shopLabel(shop)}
          </Link>
        ))}
      </div>
    </div>
  );
}
