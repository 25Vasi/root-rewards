"use client";

import {
  Check,
  ChefHat,
  ChevronDown,
  HeartHandshake,
  LayoutDashboard,
  MapPin,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Store,
  Trees,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

type NavItem = {
  href: string;
  label: string;
  featured?: boolean;
  description?: string;
  icon?: LucideIcon;
};

/** Primary Leafy tools — homepage, desktop bar, and mobile menu */
export const LEAFY_NAV_ITEMS: NavItem[] = [
  {
    href: "/local",
    label: "Buy Local",
    featured: true,
    description: "Nearby stores & makers",
    icon: MapPin,
  },
  {
    href: "/kitchen",
    label: "Leafy Kitchen",
    featured: true,
    description: "Recipe → shopping list",
    icon: ChefHat,
  },
  {
    href: "/parts",
    label: "Leafy Parts",
    featured: true,
    description: "Car & bike parts finder",
    icon: Wrench,
  },
  {
    href: "/recommend",
    label: "Ask Leafy",
    featured: true,
    description: "Snap, search & shop smarter",
    icon: Sparkles,
  },
];

const primaryNavItems: NavItem[] = [
  {
    href: "/marketplace",
    label: "Marketplace",
    description: "Shop sustainable finds",
    icon: ShoppingBag,
  },
  {
    href: "/dashboard",
    label: "Dashboard",
    description: "Overview & account",
    icon: LayoutDashboard,
  },
  {
    href: "/cart",
    label: "Cart",
    description: "Your basket",
    icon: ShoppingCart,
  },
  {
    href: "/seller",
    label: "Sell",
    description: "List products & services",
    icon: Store,
  },
];

const accountNavItems: NavItem[] = [
  {
    href: "/membership",
    label: "Membership",
    description: "Impact Member benefits",
  },
  {
    href: "/dashboard/my-forest",
    label: "My Forest",
    description: "Saved recipes, parts & places",
    icon: Trees,
  },
  {
    href: "/dashboard/impact",
    label: "Your impact",
    description: "Trees, CO₂ & causes",
  },
  {
    href: "/dashboard/settings",
    label: "Account settings",
    description: "Profile & security",
  },
];

const exploreNavItems: NavItem[] = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About" },
  { href: "/affiliates", label: "Affiliates" },
  { href: "/feedback", label: "Feedback" },
];

const supportNavItems: NavItem[] = [
  {
    href: "/donate",
    label: "Donate",
    description: "Support a cause",
    icon: HeartHandshake,
  },
  { href: "/returns", label: "Returns" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
];

/** Always visible in the top bar (never folded into More). */
const desktopCoreItems: NavItem[] = [
  { href: "/marketplace", label: "Marketplace" },
  LEAFY_NAV_ITEMS[0], // Buy Local
];

/** Fold into More below 1400px so Get started / avatar never clip. */
const desktopOverflowItems: NavItem[] = [
  LEAFY_NAV_ITEMS[1], // Kitchen
  LEAFY_NAV_ITEMS[2], // Parts
  LEAFY_NAV_ITEMS[3], // Ask
];

function isActivePath(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname.startsWith(href);
}

/** One current row in the sheet when several hrefs share a prefix. */
function mostSpecificActiveHref(pathname: string, hrefs: readonly string[]) {
  let best: string | null = null;
  for (const href of hrefs) {
    if (!isActivePath(pathname, href)) continue;
    if (best == null || href.length > best.length) best = href;
  }
  return best;
}

function isPlainLeftClick(event: ReactMouseEvent<HTMLAnchorElement>) {
  if (event.defaultPrevented || event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return false;
  }
  const target = event.currentTarget.getAttribute("target");
  return !target || target === "_self";
}

/**
 * Close the sheet first. `onNavigate` on Link cancels the immediate route
 * change so the drawer can finish sliding shut (including same-page taps).
 * Modified clicks keep the browser default (new tab) and do not close.
 */
export function mobileMenuLinkProps(
  href: string,
  onMenuNavigate?: (href: string) => void
) {
  return {
    onClick(event: ReactMouseEvent<HTMLAnchorElement>) {
      if (!isPlainLeftClick(event) || !onMenuNavigate) return;
      onMenuNavigate(href);
    },
    onNavigate(event: { preventDefault: () => void }) {
      if (!onMenuNavigate) return;
      event.preventDefault();
    },
  };
}

function NavLink({
  item,
  pathname,
  compactAsk,
}: {
  item: NavItem;
  pathname: string;
  compactAsk?: boolean;
}) {
  const active = isActivePath(pathname, item.href);
  const featured = Boolean(item.featured);
  const shortAsk = compactAsk && item.href === "/recommend";

  return (
    <Link
      href={item.href}
      title={item.description ?? item.label}
      className={cn(
        "shrink-0 rounded-lg px-1 py-2 text-sm font-medium whitespace-nowrap transition-[color,background-color,transform,box-shadow] duration-200 min-[1400px]:px-1.5 2xl:px-2.5",
        active
          ? "bg-primary/10 text-primary shadow-sm"
          : featured
            ? "text-emerald-900 hover:bg-emerald-50 hover:text-emerald-950 active:scale-[0.98]"
            : "text-foreground/80 hover:bg-muted hover:text-primary active:scale-[0.98]"
      )}
    >
      {shortAsk ? (
        <>
          <span className="2xl:hidden">Ask</span>
          <span className="hidden 2xl:inline">Ask Leafy</span>
        </>
      ) : (
        item.label
      )}
    </Link>
  );
}

function MoreNavMenu({
  items,
  pathname,
}: {
  items: NavItem[];
  pathname: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const anyActive = items.some((item) => isActivePath(pathname, item.href));

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative shrink-0 min-[1400px]:hidden" ref={rootRef}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex shrink-0 items-center gap-0.5 rounded-lg px-1.5 py-2 text-sm font-medium whitespace-nowrap transition-colors",
          anyActive || open
            ? "bg-primary/10 text-primary"
            : "text-emerald-900 hover:bg-emerald-50"
        )}
      >
        More
        <ChevronDown
          className={cn(
            "size-3.5 opacity-70 transition-transform",
            open && "rotate-180"
          )}
          aria-hidden
        />
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          className="absolute left-0 z-50 mt-1 min-w-[12rem] overflow-hidden rounded-xl border border-border/80 bg-cream py-1 shadow-lg"
        >
          {items.map((item) => {
            const active = isActivePath(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                role="menuitem"
                className={cn(
                  "flex min-h-11 items-center gap-2 px-3 py-2 text-sm whitespace-nowrap hover:bg-emerald-50",
                  active ? "font-medium text-primary" : "text-foreground/90"
                )}
                onClick={() => setOpen(false)}
              >
                {Icon ? (
                  <Icon className="size-3.5 shrink-0 text-emerald-800" />
                ) : null}
                {item.label}
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <h2 className="px-2 text-[0.7rem] font-semibold tracking-[0.16em] text-emerald-900/80 uppercase">
      {children}
    </h2>
  );
}

function NavGroup({
  label,
  children,
  tone = "default",
}: {
  label: string;
  children: ReactNode;
  tone?: "default" | "leafy";
}) {
  return (
    <section
      aria-label={label}
      className={cn(
        "rounded-2xl px-1.5 py-1",
        tone === "leafy"
          ? "bg-emerald-50/90 ring-1 ring-emerald-800/15"
          : "bg-white/80 ring-1 ring-emerald-950/10"
      )}
    >
      <SectionLabel>{label}</SectionLabel>
      <ul className="mt-1 flex flex-col gap-0.5">{children}</ul>
    </section>
  );
}

function CurrentPageMark() {
  return (
    <span className="shrink-0 rounded-full bg-cream px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-emerald-950 uppercase">
      Current
    </span>
  );
}

function SheetLink({
  item,
  active,
  onNavigate,
  emphasize = false,
  badge,
}: {
  item: NavItem;
  active: boolean;
  onNavigate?: (href: string) => void;
  emphasize?: boolean;
  badge?: string;
}) {
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      {...mobileMenuLinkProps(item.href, onNavigate)}
      className={cn(
        "flex min-h-12 w-full touch-manipulation items-center gap-2.5 rounded-xl border px-2.5 py-1.5 text-sm font-medium transition-colors active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "border-emerald-950/25 bg-emerald-800 text-cream shadow-sm"
          : emphasize
            ? "border-emerald-200/80 bg-white text-emerald-950 hover:border-emerald-300 hover:bg-emerald-50"
            : "border-transparent text-foreground/90 hover:bg-emerald-50/80 hover:text-emerald-950"
      )}
    >
      {Icon ? (
        <span
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-lg",
            active
              ? "bg-cream/15 text-cream"
              : emphasize
                ? "bg-emerald-800/90 text-cream"
                : "text-emerald-800"
          )}
        >
          <Icon className="size-4" aria-hidden />
        </span>
      ) : null}
      <span className="min-w-0 flex-1 text-left">
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className="leading-tight">{item.label}</span>
          {active ? <CurrentPageMark /> : null}
        </span>
        {item.description ? (
          <span
            className={cn(
              "mt-px block text-xs font-normal leading-tight",
              active ? "text-cream/85" : "text-emerald-900/65"
            )}
          >
            {item.description}
          </span>
        ) : null}
      </span>
      {badge ? (
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[11px] font-semibold",
            active
              ? "bg-cream/20 text-cream"
              : "bg-primary text-primary-foreground"
          )}
        >
          {badge}
        </span>
      ) : null}
    </Link>
  );
}

export function MainNav({
  className,
  variant = "full",
  signedIn = false,
  cartCount = 0,
  onNavigate,
}: {
  className?: string;
  /** `primary` = short desktop bar; `full` = sheet / complete list */
  variant?: "full" | "primary";
  signedIn?: boolean;
  cartCount?: number;
  /** Close the mobile sheet, then route after the close transition. */
  onNavigate?: (href: string) => void;
}) {
  const pathname = usePathname();

  if (variant === "primary") {
    return (
      <nav
        className={cn("flex min-w-0 items-center gap-0.5", className)}
        aria-label="Primary"
      >
        {desktopCoreItems.map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} />
        ))}
        {/* Full Leafy labels only when there is room (≥1400px) */}
        <div className="hidden items-center gap-0.5 min-[1400px]:flex">
          {desktopOverflowItems.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              pathname={pathname}
              compactAsk
            />
          ))}
        </div>
        <MoreNavMenu items={desktopOverflowItems} pathname={pathname} />
      </nav>
    );
  }

  const primaryItems = signedIn
    ? primaryNavItems
    : primaryNavItems.filter((item) => item.href !== "/dashboard");

  const currentHref = mostSpecificActiveHref(
    pathname,
    [
      ...primaryItems,
      ...(signedIn ? accountNavItems : []),
      ...LEAFY_NAV_ITEMS,
      ...exploreNavItems,
      ...supportNavItems,
    ].map((item) => item.href)
  );

  return (
    <nav
      className={cn("flex flex-col gap-3", className)}
      aria-label="Main menu"
    >
      <NavGroup label="Primary">
        {primaryItems.map((item) => (
          <li key={item.href}>
            <SheetLink
              item={item}
              active={item.href === currentHref}
              onNavigate={onNavigate}
              emphasize
              badge={
                item.href === "/cart" && cartCount > 0
                  ? cartCount > 9
                    ? "9+"
                    : String(cartCount)
                  : undefined
              }
            />
          </li>
        ))}
      </NavGroup>

      {signedIn ? (
        <NavGroup label="Account">
          {accountNavItems.map((item) => (
            <li key={item.href}>
              <SheetLink
                item={item}
                active={item.href === currentHref}
                onNavigate={onNavigate}
              />
            </li>
          ))}
        </NavGroup>
      ) : null}

      <NavGroup label="Leafy tools" tone="leafy">
        {LEAFY_NAV_ITEMS.map((item) => (
          <li key={item.href}>
            <SheetLink
              item={item}
              active={item.href === currentHref}
              onNavigate={onNavigate}
              emphasize
            />
          </li>
        ))}
      </NavGroup>

      <section
        aria-label="Explore"
        className="rounded-2xl bg-white/80 p-2 ring-1 ring-emerald-950/10"
      >
        <SectionLabel>Explore</SectionLabel>
        <ul className="mt-1.5 grid grid-cols-2 gap-1.5">
          {exploreNavItems.map((item) => {
            const active = item.href === currentHref;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  {...mobileMenuLinkProps(item.href, onNavigate)}
                  className={cn(
                    "flex min-h-12 touch-manipulation items-center justify-between gap-1 rounded-xl px-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-emerald-800 text-cream"
                      : "text-emerald-950 hover:bg-emerald-50"
                  )}
                >
                  <span className="min-w-0">{item.label}</span>
                  {active ? (
                    <Check className="size-3 shrink-0 text-cream" aria-hidden />
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <NavGroup label="Support">
        {supportNavItems.map((item) => (
          <li key={item.href}>
            <SheetLink
              item={item}
              active={item.href === currentHref}
              onNavigate={onNavigate}
            />
          </li>
        ))}
      </NavGroup>
    </nav>
  );
}
