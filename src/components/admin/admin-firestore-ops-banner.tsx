"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, X } from "lucide-react";

import { useAuth } from "@/contexts/auth-context";
import { isAdminUser } from "@/lib/admin";

type OpsDiagnostics = {
  opsAlert?: {
    show?: boolean;
    missingServiceAccount?: boolean;
    rulesLikelyStale?: boolean | null;
    deniedField?: string | null;
    deniedClause?: string | null;
    message?: string | null;
    remediation?: string | null;
  };
  adminSdk?: {
    envPresent?: boolean;
    initOk?: boolean;
  };
  listingsDryRun?: {
    allowed?: boolean | null;
    rulesLikelyStale?: boolean | null;
    deniedField?: string | null;
    deniedClause?: string | null;
  };
  rulesDeploy?: string;
};

/**
 * Admin-visible notice when listing saves will fail: missing
 * FIREBASE_SERVICE_ACCOUNT and/or stale Firestore rules (no listings clause).
 */
export function AdminFirestoreOpsBanner() {
  const { user } = useAuth();
  const [payload, setPayload] = useState<OpsDiagnostics | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!user || !isAdminUser(user.email)) return;
    let cancelled = false;
    (async () => {
      try {
        const idToken = await user.getIdToken();
        const res = await fetch("/api/shop-applications/diagnostics", {
          headers: { Authorization: `Bearer ${idToken}` },
          cache: "no-store",
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as OpsDiagnostics;
        if (!cancelled) setPayload(data);
      } catch {
        // Banner is best-effort — never block Admin.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (dismissed || !payload?.opsAlert?.show) return null;

  const message =
    payload.opsAlert.message ||
    "Seller listing saves may fail until Firestore rules are deployed or FIREBASE_SERVICE_ACCOUNT is set.";
  const denied =
    payload.opsAlert.deniedField || payload.listingsDryRun?.deniedField
      ? `Denied field: ${payload.opsAlert.deniedField || payload.listingsDryRun?.deniedField}.`
      : null;
  const clause =
    payload.opsAlert.deniedClause || payload.listingsDryRun?.deniedClause;
  const steps = [
    "Preferred: Vercel → Settings → Environment Variables → set FIREBASE_SERVICE_ACCOUNT to single-line service account JSON (Cloud Datastore User on rootrewards-76775), then redeploy.",
    `Or deploy rules: ${payload.rulesDeploy || "firebase login && firebase use rootrewards-76775 && npm run deploy:rules"}.`,
    "Confirm: signed-in GET /api/shop-applications/diagnostics → adminSdk.initOk true and/or listingsDryRun.allowed true.",
  ];

  return (
    <div
      role="alert"
      className="mb-6 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-800" />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="font-medium">Firestore listing writes need attention</p>
          <p>{message}</p>
          {denied ? <p className="text-amber-900/90">{denied}</p> : null}
          {clause ? (
            <p className="break-words font-mono text-xs text-amber-900/80">
              {clause}
            </p>
          ) : null}
          <ul className="list-disc space-y-1 pl-4 text-amber-950/90">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        </div>
        <button
          type="button"
          className="shrink-0 rounded-md p-1 text-amber-800/70 hover:bg-amber-100 hover:text-amber-950"
          aria-label="Dismiss Firestore ops notice"
          onClick={() => setDismissed(true)}
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}
