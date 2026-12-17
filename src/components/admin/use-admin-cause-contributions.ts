"use client";

import { useEffect, useMemo, useState } from "react";

import { useAuth } from "@/contexts/auth-context";
import {
  mergeAdminCauseContributions,
  parseAdminCauseContributionsPayload,
} from "@/lib/admin-cause-gifts";
import {
  loadAdminCauseContributions,
  subscribeAdminCauses,
  sumCauseAmountsInMonth,
  summarizeAdminCauseTotals,
  type AdminCauseContribution,
  type AdminCauseTotal,
} from "@/lib/admin-causes-ledger";

/**
 * Device ledger plus paid checkout/donation gifts.
 * A failed fetch leaves the ledger in place so demo gifts on this browser
 * still show.
 */
export function useAdminCauseContributions(): {
  rows: AdminCauseContribution[];
  totals: AdminCauseTotal[];
  monthTotal: number;
} {
  const { user } = useAuth();
  const [ledger, setLedger] = useState<AdminCauseContribution[]>(() =>
    loadAdminCauseContributions()
  );
  const [checkout, setCheckout] = useState<AdminCauseContribution[]>([]);

  useEffect(() => {
    const refresh = () => setLedger(loadAdminCauseContributions());
    refresh();
    return subscribeAdminCauses(refresh);
  }, []);

  useEffect(() => {
    const email = user?.email?.trim();
    if (!email) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/admin/causes", {
          headers: { "x-admin-email": email },
          cache: "no-store",
        });
        const data = await res.json().catch(() => null);
        if (cancelled || !res.ok) return;
        setCheckout(parseAdminCauseContributionsPayload(data));
      } catch {
        if (!cancelled) setCheckout([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.email]);

  const rows = useMemo(
    () => mergeAdminCauseContributions(ledger, checkout),
    [ledger, checkout]
  );
  const totals = useMemo(() => summarizeAdminCauseTotals(rows), [rows]);
  const monthTotal = useMemo(() => sumCauseAmountsInMonth(rows), [rows]);

  return { rows, totals, monthTotal };
}
