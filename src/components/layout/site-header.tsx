"use client";

import { Leaf, Menu, MessageCircle, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { BrandMark } from "@/components/brand/brand-mark";
import { AccountMenu } from "@/components/layout/account-menu";
import { MainNav, mobileMenuLinkProps } from "@/components/layout/main-nav";
import { DashboardSignOut } from "@/components/dashboard/sign-out-button";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { useAuth } from "@/contexts/auth-context";
import { useCart } from "@/contexts/cart-context";
import {
  formatLanguageOptionLabel,
  SUPPORTED_LANGUAGES,
  useI18n,
  type Language,
} from "@/contexts/i18n-context";
import { buildLoginHref, buildRegisterHref } from "@/lib/auth-redirect";
import { cn } from "@/lib/utils";
import { openSupportChat } from "@/lib/support-agent";
import { VoiceNavControl } from "@/components/voice/voice-nav-control";

const TAP = "min-h-11 min-w-11";
/** If the sheet never reports its close animation, still route. */
const MENU_NAV_FALLBACK_MS = 500;

function LanguageSelect({
  id,
  className,
  /** Short codes only (EN) — use on desktop header below ~1400px width budget */
  codesOnly = false,
}: {
  id: string;
  className?: string;
  codesOnly?: boolean;
}) {
  const { lang, setLang, isLangReady } = useI18n();
  const selected = SUPPORTED_LANGUAGES.find((l) => l.code === lang);

  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <select
        id={id}
        value={lang}
        onChange={(e) => setLang(e.target.value as Language)}
        className={cn(
          "h-11 rounded-lg border border-border bg-background text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring",
          codesOnly
            ? "h-10 w-[3.25rem] shrink-0 px-1.5 text-xs"
            : "w-full px-2.5 lg:h-10 lg:w-[8.75rem] lg:shrink-0 lg:px-2 lg:text-xs"
        )}
        aria-label="Select language"
        title={selected ? formatLanguageOptionLabel(selected) : "Language"}
      >
        {SUPPORTED_LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {codesOnly ? l.short : formatLanguageOptionLabel(l)}
          </option>
        ))}
      </select>
      {!isLangReady && selected && id.includes("menu") ? (
        <p className="text-[11px] leading-snug text-amber-800/90">
          {selected.label} coming soon — English for now.
        </p>
      ) : null}
    </div>
  );
}

function CartButton({ className }: { className?: string }) {
  const { totalItems } = useCart();

  return (
    <Button
      nativeButton={false}
      render={<Link href="/cart" />}
      variant="ghost"
      size="sm"
      className={cn("relative shrink-0 p-0", TAP, className)}
      aria-label={totalItems > 0 ? `Cart, ${totalItems} items` : "Cart"}
    >
      <ShoppingCart className="size-4" />
      {totalItems > 0 && (
        <span className="absolute -top-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-medium text-primary-foreground">
          {totalItems > 9 ? "9+" : totalItems}
        </span>
      )}
    </Button>
  );
}

/**
 * Header layout (V2-clear pattern):
 * - < md (768): brand · mic · cart · Account? · menu
 *   Sign in / Get started / language / chat stay in the drawer — no icon overlap
 * - md–lg: brand · mic · cart · Sign in/Account · menu (Get started still in drawer)
 * - lg+: brand · primary nav · language · mic · chat · cart · auth
 */
export function SiteHeader() {
  const { user } = useAuth();
  const { totalItems } = useCart();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const pendingHref = useRef<string | null>(null);
  const navFallback = useRef<number | null>(null);
  const menuTitleId = useId();
  const menuDescId = useId();
  const loginHref = buildLoginHref(pathname);
  // Post-auth default is marketplace (see auth-redirect); only pass an explicit
  // return path when the user is already on a destination worth restoring.
  const registerHref = buildRegisterHref(pathname);

  const clearNavFallback = useCallback(() => {
    if (navFallback.current == null) return;
    window.clearTimeout(navFallback.current);
    navFallback.current = null;
  }, []);

  useEffect(() => clearNavFallback, [clearNavFallback]);

  const closeMenu = useCallback(
    (href?: string) => {
      if (typeof href !== "string") {
        pendingHref.current = null;
        clearNavFallback();
        setMenuOpen(false);
        return;
      }

      const path = href.split(/[?#]/)[0] || "/";
      if (path === pathname) {
        pendingHref.current = null;
        clearNavFallback();
        setMenuOpen(false);
        return;
      }

      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        pendingHref.current = null;
        clearNavFallback();
        setMenuOpen(false);
        router.push(href);
        return;
      }

      pendingHref.current = href;
      clearNavFallback();
      navFallback.current = window.setTimeout(() => {
        navFallback.current = null;
        const next = pendingHref.current;
        if (!next) return;
        pendingHref.current = null;
        router.push(next);
      }, MENU_NAV_FALLBACK_MS);
      setMenuOpen(false);
    },
    [clearNavFallback, pathname, router]
  );

  const onMenuOpenChange = useCallback(
    (open: boolean) => {
      setMenuOpen(open);
      if (open) {
        pendingHref.current = null;
        clearNavFallback();
      }
    },
    [clearNavFallback]
  );

  const onMenuOpenChangeComplete = useCallback(
    (open: boolean) => {
      if (open) return;
      const href = pendingHref.current;
      if (!href) return;
      pendingHref.current = null;
      clearNavFallback();
      router.push(href);
    },
    [clearNavFallback, router]
  );

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    // The sheet already locks scroll. Setting overflow here makes Base UI
    // snapshot `hidden` and restore it after the menu closes, which freezes
    // the page. Only the flag is ours — it hides the support chat button.
    if (!menuOpen) {
      delete document.body.dataset.navDrawerOpen;
      return;
    }
    document.body.dataset.navDrawerOpen = "1";
    return () => {
      delete document.body.dataset.navDrawerOpen;
    };
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-50 box-border w-full max-w-[100dvw] overflow-x-clip border-b border-border bg-cream shadow-[0_1px_0_0_rgba(27,67,50,0.06)]">
      <div
        className={cn(
          // Full canvas width (not 100vw) so scrollbar isn’t counted; CTA stays inside
          "box-border mx-auto flex h-14 w-full max-w-full min-w-0 items-center gap-1 sm:h-16 sm:gap-1.5 md:gap-2",
          "pl-2.5 sm:pl-4 lg:pl-5",
          // Keep last control inside the canvas (scrollbar / safe-area)
          "pr-[max(0.75rem,env(safe-area-inset-right,0px))] sm:pr-[max(1.5rem,env(safe-area-inset-right,0px))]"
        )}
      >
        {/* Left: logo + nav — shrinks first */}
        <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-1.5">
          <Link
            href="/"
            className="group flex min-w-0 shrink items-center gap-1.5 font-heading font-semibold text-primary transition-opacity hover:opacity-90 sm:gap-2"
            aria-label="Forest Buddies® home"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-transform duration-200 group-hover:scale-105 sm:size-9">
              <Leaf className="size-4 sm:size-5" aria-hidden />
            </span>
            <BrandMark
              compactOnNarrow
              className="min-w-0 whitespace-nowrap text-[0.8125rem] leading-none tracking-tight sm:text-base"
            />
          </Link>

          <MainNav
            variant="primary"
            className="ml-0.5 hidden min-w-0 flex-1 lg:flex"
          />
        </div>

        {/* Right cluster — never shrink; CTA/avatar stay fully visible */}
        <div className="ml-auto hidden shrink-0 items-center gap-0.5 lg:flex">
          <div className="min-[1400px]:hidden">
            <LanguageSelect id="lang-switcher-desktop" codesOnly />
          </div>
          <div className="hidden shrink-0 min-[1400px]:block">
            <LanguageSelect id="lang-switcher-desktop-wide" />
          </div>
          <VoiceNavControl variant="icon" />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn("shrink-0 p-0", TAP)}
            aria-label="Open support chat"
            onClick={() => openSupportChat()}
          >
            <MessageCircle className="size-4" />
          </Button>
          <CartButton />
          {user ? (
            <>
              <Button
                nativeButton={false}
                render={<Link href="/dashboard" />}
                size="sm"
                variant="outline"
                className={cn(
                  "shrink-0 overflow-visible whitespace-nowrap px-2.5",
                  TAP
                )}
              >
                Dashboard
              </Button>
              <AccountMenu />
            </>
          ) : (
            <div className="flex shrink-0 items-center gap-1">
              <Button
                nativeButton={false}
                render={<Link href={loginHref} />}
                variant="outline"
                size="sm"
                className={cn(
                  "shrink-0 overflow-visible whitespace-nowrap px-2.5",
                  TAP
                )}
              >
                Sign in
              </Button>
              <Button
                nativeButton={false}
                render={<Link href={registerHref} />}
                size="sm"
                className={cn(
                  "shrink-0 overflow-visible whitespace-nowrap px-2.5",
                  TAP
                )}
              >
                Get started
              </Button>
            </div>
          )}
        </div>

        {/*
          < md: brand · mic · cart · Account? · menu — auth CTAs only in drawer
          md–lg: + Sign in (Get started stays in drawer so mic/cart never collide)
        */}
        <div className="ml-auto flex shrink-0 items-center gap-1.5 md:gap-2 lg:hidden">
          <VoiceNavControl variant="icon" />
          <CartButton />
          {user ? (
            <AccountMenu />
          ) : (
            <Button
              nativeButton={false}
              render={<Link href={loginHref} />}
              size="sm"
              variant="outline"
              className={cn(
                "hidden shrink-0 items-center overflow-visible px-2.5 text-xs whitespace-nowrap md:inline-flex md:text-sm",
                TAP
              )}
            >
              Sign in
            </Button>
          )}

          <Sheet
            open={menuOpen}
            onOpenChange={onMenuOpenChange}
            onOpenChangeComplete={onMenuOpenChangeComplete}
          >
            <SheetTrigger
              className={cn(
                "inline-flex shrink-0 items-center justify-center rounded-xl border border-border bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                TAP
              )}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              aria-controls="site-mobile-menu"
            >
              <Menu className="size-5" aria-hidden />
            </SheetTrigger>
            <SheetContent
              id="site-mobile-menu"
              side="right"
              aria-labelledby={menuTitleId}
              aria-describedby={menuDescId}
              closeButtonClassName="size-11 min-h-11 min-w-11"
              className="flex h-dvh max-h-dvh w-[min(100%,22.5rem)] max-w-full flex-col gap-0 overflow-hidden bg-cream p-0"
            >
              <SheetHeader className="shrink-0 space-y-1 border-b border-border/70 bg-cream px-4 py-3.5 pr-14 text-left sm:px-5">
                <SheetTitle
                  id={menuTitleId}
                  className="font-heading text-lg text-primary"
                >
                  Forest Buddies®
                </SheetTitle>
                <SheetDescription
                  id={menuDescId}
                  className="text-xs leading-relaxed text-muted-foreground"
                >
                  Shop, fund causes, and grow the wild together.
                </SheetDescription>
              </SheetHeader>

              <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-3.5 pt-4 [-webkit-overflow-scrolling:touch] pb-[max(2.5rem,calc(env(safe-area-inset-bottom)+1.5rem))] sm:px-4">
                {!user ? (
                  <div className="mb-3 grid grid-cols-2 gap-2">
                    <Button
                      nativeButton={false}
                      render={
                        <Link
                          href={loginHref}
                          {...mobileMenuLinkProps(loginHref, closeMenu)}
                        />
                      }
                      variant="outline"
                      className="min-h-11 w-full overflow-visible whitespace-nowrap"
                    >
                      Sign in
                    </Button>
                    <Button
                      nativeButton={false}
                      render={
                        <Link
                          href={registerHref}
                          {...mobileMenuLinkProps(registerHref, closeMenu)}
                        />
                      }
                      className="min-h-11 w-full overflow-visible whitespace-nowrap"
                    >
                      Get started
                    </Button>
                  </div>
                ) : null}

                <div>
                  <VoiceNavControl
                    variant="menu"
                    onAfterNavigate={closeMenu}
                  />
                </div>

                <MainNav
                  variant="full"
                  signedIn={Boolean(user)}
                  cartCount={totalItems}
                  onNavigate={closeMenu}
                />

                <div className="mt-6 flex flex-col gap-2.5 border-t border-border pt-4">
                  <label
                    className="text-xs font-medium text-muted-foreground"
                    htmlFor="lang-switcher-menu"
                  >
                    Language
                  </label>
                  <LanguageSelect id="lang-switcher-menu" />
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 w-full justify-start gap-2"
                    onClick={() => {
                      closeMenu();
                      openSupportChat();
                    }}
                  >
                    <MessageCircle className="size-4" aria-hidden />
                    Chat with Sprout
                  </Button>
                  {user ? (
                    <div className="grid grid-cols-1 gap-2 pt-1">
                      <Button
                        nativeButton={false}
                        render={
                          <Link
                            href="/dashboard/settings"
                            {...mobileMenuLinkProps(
                              "/dashboard/settings",
                              closeMenu
                            )}
                          />
                        }
                        variant="outline"
                        className="min-h-11 w-full"
                      >
                        Account settings
                      </Button>
                      <DashboardSignOut
                        className="min-h-11 w-full justify-center"
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
