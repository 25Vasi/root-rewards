"use client";

import {
  ArrowUp,
  List,
  MapPin,
  MessageSquareText,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

export type AskLeafySectionId = "ask" | "results" | "nearby";

const SECTION_META: Record<
  AskLeafySectionId,
  { href: string; label: string; icon: typeof Sparkles }
> = {
  ask: {
    href: "#ask-leafy-ask",
    label: "Question",
    icon: MessageSquareText,
  },
  results: {
    href: "#ask-leafy-results",
    label: "Results",
    icon: Sparkles,
  },
  nearby: {
    href: "#ask-leafy-nearest-store",
    label: "Nearby",
    icon: MapPin,
  },
};

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function scrollToId(id: string) {
  const el = document.getElementById(id.replace(/^#/, ""));
  if (!el) return;
  el.scrollIntoView({
    behavior: prefersReducedMotion() ? "auto" : "smooth",
    block: "start",
  });
}

function scrollToTop() {
  window.scrollTo({
    top: 0,
    behavior: prefersReducedMotion() ? "auto" : "smooth",
  });
}

/**
 * Compact floating section jump links for Ask Leafy.
 * Mobile: collapsed FAB (left, clears SupportChat + safe-area) that expands.
 * Desktop: right rail.
 *
 * Active highlighting uses IntersectionObserver against a thin band near the
 * top of the viewport, then picks the deepest matching section in document
 * order (so tall #ask-leafy-results nesting #ask-leafy-nearest-store still
 * highlights Nearby correctly).
 */
export function AskLeafySectionNav({
  showResults,
  showNearby,
}: {
  showResults: boolean;
  showNearby: boolean;
}) {
  const [active, setActive] = useState<AskLeafySectionId>("ask");
  const [showBackTop, setShowBackTop] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLElement>(null);

  const sections: AskLeafySectionId[] = [
    "ask",
    ...(showResults ? (["results"] as const) : []),
    ...(showNearby ? (["nearby"] as const) : []),
  ];

  useEffect(() => {
    const ids = sections
      .map((id) => SECTION_META[id].href.slice(1))
      .filter((id) => document.getElementById(id));

    if (ids.length === 0) return;

    const intersecting = new Set<string>();

    function pickActive() {
      let current: AskLeafySectionId = "ask";
      for (const id of sections) {
        const domId = SECTION_META[id].href.slice(1);
        if (intersecting.has(domId)) current = id;
      }
      setActive(current);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.id;
          if (!id) continue;
          if (entry.isIntersecting) intersecting.add(id);
          else intersecting.delete(id);
        }
        pickActive();
      },
      {
        // Thin horizontal band just under the sticky header
        rootMargin: "-14% 0px -78% 0px",
        threshold: 0,
      }
    );

    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sections derived from flags
  }, [showResults, showNearby, sections.join("|")]);

  useEffect(() => {
    function onScroll() {
      setShowBackTop(window.scrollY > 280);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileOpen(false);
    }
    function onPointer(e: MouseEvent | TouchEvent) {
      const root = rootRef.current;
      if (!root) return;
      const target = e.target as Node | null;
      if (target && !root.contains(target)) setMobileOpen(false);
    }

    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("touchstart", onPointer, { passive: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("touchstart", onPointer);
    };
  }, [mobileOpen]);

  // Collapse when section set shrinks (e.g. results cleared)
  useEffect(() => {
    if (!showResults && !showNearby) setMobileOpen(false);
  }, [showResults, showNearby]);

  function jump(href: string) {
    scrollToId(href);
    setMobileOpen(false);
  }

  const links = (
    <>
      {sections.map((id) => {
        const meta = SECTION_META[id];
        const Icon = meta.icon;
        const isActive = active === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => jump(meta.href)}
            aria-current={isActive ? "true" : undefined}
            className={`inline-flex min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg px-2 text-[11px] font-semibold transition-colors sm:min-h-10 sm:w-full sm:justify-start sm:rounded-xl sm:px-3 sm:text-xs motion-reduce:transition-none ${
              isActive
                ? "bg-emerald-800 text-cream"
                : "text-emerald-950 hover:bg-emerald-100/80"
            }`}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            <span>{meta.label}</span>
          </button>
        );
      })}
      {showBackTop ? (
        <button
          type="button"
          onClick={() => {
            scrollToTop();
            setMobileOpen(false);
          }}
          className="inline-flex min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg px-2 text-[11px] font-semibold text-emerald-950 transition-colors hover:bg-emerald-100/80 sm:min-h-10 sm:w-full sm:justify-start sm:rounded-xl sm:border-t sm:border-emerald-200/70 sm:px-3 sm:pt-2 sm:text-xs motion-reduce:transition-none"
          aria-label="Back to top"
        >
          <ArrowUp className="size-3.5 shrink-0" aria-hidden />
          <span>Top</span>
        </button>
      ) : null}
    </>
  );

  return (
    <nav
      ref={rootRef}
      aria-label="Ask Leafy sections"
      className="pointer-events-none fixed z-40 max-sm:bottom-[max(5.25rem,calc(env(safe-area-inset-bottom)+4.25rem))] max-sm:left-[max(0.5rem,env(safe-area-inset-left))] sm:inset-x-auto sm:right-[max(0.75rem,env(safe-area-inset-right))] sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2"
    >
      {/* Desktop rail */}
      <div className="pointer-events-auto hidden sm:flex sm:flex-col sm:gap-1.5 sm:rounded-2xl sm:border sm:border-emerald-200/90 sm:bg-cream/95 sm:p-1.5 sm:shadow-[0_8px_28px_rgba(27,67,50,0.12)] sm:backdrop-blur-md">
        {links}
      </div>

      {/* Mobile: compact FAB above toast/support band, expands upward, left of SupportChat */}
      <div className="pointer-events-auto flex flex-col items-start gap-1 sm:hidden">
        <div
          id={panelId}
          hidden={!mobileOpen}
          className={`flex flex-col gap-0.5 rounded-xl border border-emerald-200/90 bg-cream/95 p-1 shadow-[0_8px_28px_rgba(27,67,50,0.14)] backdrop-blur-md motion-safe:origin-bottom-left motion-safe:transition-[opacity,transform] motion-safe:duration-200 motion-reduce:transition-none ${
            mobileOpen
              ? "pointer-events-auto opacity-100 motion-safe:scale-100"
              : "pointer-events-none opacity-0 motion-safe:scale-95"
          }`}
        >
          {links}
        </div>
        <button
          type="button"
          aria-expanded={mobileOpen}
          aria-controls={panelId}
          aria-label={
            mobileOpen ? "Close section navigation" : "Open section navigation"
          }
          onClick={() => setMobileOpen((open) => !open)}
          className="inline-flex size-9 items-center justify-center rounded-full border border-emerald-200/90 bg-cream/95 text-emerald-950 shadow-[0_4px_14px_rgba(27,67,50,0.12)] backdrop-blur-md transition-colors hover:bg-emerald-100/80 motion-reduce:transition-none"
        >
          {mobileOpen ? (
            <X className="size-3.5" aria-hidden />
          ) : (
            <List className="size-3.5" aria-hidden />
          )}
        </button>
      </div>
    </nav>
  );
}
