"use client";

import { useEffect } from "react";

import {
  readVisitorCookieValue,
  visitorDayKey,
} from "@/lib/visitor-counts";

let inflight = false;

/**
 * One best-effort count per browser per day. Mounted from the marketing shell
 * so home, shop, and other public pages are included. Dashboard and admin are not.
 */
export function VisitorTracker() {
  useEffect(() => {
    const today = visitorDayKey(new Date());
    if (readVisitorCookieValue(document.cookie) === today) return;
    if (inflight) return;
    inflight = true;
    void fetch("/api/visitors", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      keepalive: true,
    })
      .catch(() => {
        // The next public page load can try again.
      })
      .finally(() => {
        inflight = false;
      });
  }, []);

  return null;
}
