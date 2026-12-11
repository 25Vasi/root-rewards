"use client";

import { useEffect, useMemo, useState } from "react";

import { useAuth } from "@/contexts/auth-context";
import { useSeller } from "@/contexts/seller-context";
import {
  buildShopsForAdmin,
  pendingOnAdminShops,
  summarizeAdminPendingQueue,
  summarizeAdminShopCounts,
  watchShopApplications,
  type AdminShopApplication,
} from "@/lib/admin-seller-shops";

/**
 * Shops, shop counts and pending seller applications + listings from the
 * same sources as Admin → Sellers (`buildShopsForAdmin`). Refreshes via `watchShopApplications` (poll, focus,
 * visibility, manual refresh) and seller-context updates.
 */
export function useAdminPendingQueue(enabled = true) {
  const { user } = useAuth();
  const { allSellers } = useSeller();
  const [shopApplications, setShopApplications] = useState<
    AdminShopApplication[]
  >([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    return watchShopApplications({
      onRows: (rows) => {
        setShopApplications(rows);
        setReady(true);
      },
      getAccessToken: async () => {
        if (!user) return null;
        try {
          return await user.getIdToken();
        } catch {
          return null;
        }
      },
    });
  }, [user, enabled]);

  const shops = useMemo(
    () =>
      buildShopsForAdmin(allSellers, shopApplications, {
        studioFallback: ready,
      }).shops,
    [allSellers, shopApplications, ready]
  );

  const queue = useMemo(() => pendingOnAdminShops(shops), [shops]);
  const summary = useMemo(() => summarizeAdminPendingQueue(queue), [queue]);
  const shopCounts = useMemo(() => summarizeAdminShopCounts(shops), [shops]);

  return { ready, shops, shopCounts, queue, summary };
}

export type AdminPendingQueueState = ReturnType<typeof useAdminPendingQueue>;
