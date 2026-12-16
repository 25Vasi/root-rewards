"use client";

import { useEffect, useRef } from "react";

/**
 * Mobile Safari restores pages from the back-forward cache without
 * re-running effects. Refetch when that happens, and when the tab is
 * focused again, so a shop approved while the page was backgrounded shows up.
 */
export function useForegroundRefresh(
  onRefresh: () => void,
  minIntervalMs = 1500
) {
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;

  useEffect(() => {
    let last = Date.now();
    const run = () => {
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      if (now - last < minIntervalMs) return;
      last = now;
      refreshRef.current();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      last = 0;
      refreshRef.current();
      last = Date.now();
    };
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", run);
    document.addEventListener("visibilitychange", run);
    return () => {
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", run);
      document.removeEventListener("visibilitychange", run);
    };
  }, [minIntervalMs]);
}
