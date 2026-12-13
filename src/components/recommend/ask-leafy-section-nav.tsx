"use client";

import { ArrowUp, MapPin, MessageSquareText, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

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
 * Mobile: bottom bar (clears safe-area + SupportChat). Desktop: right rail.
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

  return (
    <nav
      aria-label="Ask Leafy sections"
      className="pointer-events-none fixed inset-x-0 z-40 flex justify-center px-3 max-sm:bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:pb-0 sm:inset-x-auto sm:right-[max(0.75rem,env(safe-area-inset-right))] sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:justify-end sm:px-0"
    >
      <div className="pointer-events-auto flex max-w-[calc(100vw-5.5rem)] items-center gap-1 rounded-2xl border border-emerald-200/90 bg-cream/95 p-1 shadow-[0_8px_28px_rgba(27,67,50,0.12)] backdrop-blur-md sm:max-w-none sm:flex-col sm:gap-1.5 sm:p-1.5 max-sm:mr-[4.25rem]">
        {sections.map((id) => {
          const meta = SECTION_META[id];
          const Icon = meta.icon;
          const isActive = active === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => scrollToId(meta.href)}
              aria-current={isActive ? "true" : undefined}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors sm:min-h-10 sm:w-full sm:justify-start sm:px-3 motion-reduce:transition-none ${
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
            onClick={scrollToTop}
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold text-emerald-950 transition-colors hover:bg-emerald-100/80 sm:min-h-10 sm:w-full sm:justify-start sm:border-t sm:border-emerald-200/70 sm:px-3 sm:pt-2 motion-reduce:transition-none"
            aria-label="Back to top"
          >
            <ArrowUp className="size-3.5 shrink-0" aria-hidden />
            <span>Top</span>
          </button>
        ) : null}
      </div>
    </nav>
  );
}
