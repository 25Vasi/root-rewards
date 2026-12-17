/**
 * Mobile / sheet nav structure regressions (source asserts).
 * Run: npx mocha tests/mobile-nav-menu.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const navSource = readFileSync(
  join(root, "src/components/layout/main-nav.tsx"),
  "utf8"
);
const headerSource = readFileSync(
  join(root, "src/components/layout/site-header.tsx"),
  "utf8"
);

describe("mobile main nav", () => {
  it("lists Marketplace first, then Dashboard, Cart, and Sell", () => {
    for (const href of ["/marketplace", "/dashboard", "/cart", "/seller"]) {
      assert.ok(
        navSource.includes(`href: "${href}"`),
        `expected primary href ${href}`
      );
    }
    const marketplaceIdx = navSource.indexOf('href: "/marketplace"');
    const dashboardIdx = navSource.indexOf('href: "/dashboard"');
    assert.ok(marketplaceIdx >= 0, "Marketplace primary link present");
    assert.ok(
      marketplaceIdx < dashboardIdx,
      "Marketplace should appear before Dashboard in primaryNavItems"
    );
    assert.match(navSource, /label="Primary"/);
    assert.match(navSource, /label="Account"/);
    assert.match(navSource, /label="Leafy tools"/);
    assert.match(navSource, /SectionLabel>Explore</);
    assert.match(navSource, /label="Support"/);
    assert.match(navSource, /min-h-12/);
    assert.match(navSource, /touch-manipulation/);
  });

  it("leaves the desktop primary bar in place", () => {
    assert.match(navSource, /variant === "primary"/);
    assert.match(navSource, /desktopCoreItems/);
    assert.match(navSource, /MoreNavMenu/);
    assert.match(navSource, /min-\[1400px\]:flex/);
    assert.match(headerSource, /className="ml-0\.5 hidden min-w-0 flex-1 lg:flex"/);
  });

  it("hides Dashboard in the primary list when signed out", () => {
    assert.match(
      navSource,
      /primaryNavItems\.filter\(\(item\) => item\.href !== "\/dashboard"\)/
    );
  });

  it("invokes onNavigate on sheet links (including same-route)", () => {
    assert.match(navSource, /mobileMenuLinkProps\(item\.href, onNavigate\)/);
    assert.match(navSource, /onMenuNavigate\(href\)/);
    assert.match(navSource, /event\.preventDefault\(\)/);
    assert.match(navSource, /aria-current=\{active \? "page" : undefined\}/);
    assert.match(navSource, /CurrentPageMark/);
    assert.match(navSource, /mostSpecificActiveHref/);
  });

  it("tightens vertical spacing in the longer sheet sections", () => {
    assert.match(navSource, /flex flex-col gap-0\.5/);
    assert.match(navSource, /flex flex-col gap-3/);
    assert.match(navSource, /min-h-12/);
  });
});

describe("site header sheet", () => {
  it("wires signed-in state, cart count, and close handlers", () => {
    assert.match(headerSource, /signedIn=\{Boolean\(user\)\}/);
    assert.match(headerSource, /cartCount=\{totalItems\}/);
    assert.match(headerSource, /onNavigate=\{closeMenu\}/);
    assert.match(headerSource, /mobileMenuLinkProps/);
    assert.match(headerSource, /onOpenChangeComplete=\{onMenuOpenChangeComplete\}/);
    assert.match(headerSource, /router\.push\(href\)/);
    assert.match(headerSource, /aria-expanded=\{menuOpen\}/);
    assert.match(headerSource, /setMenuOpen\(false\)/);
  });

  it("does not lock body overflow itself (the sheet does)", () => {
    assert.doesNotMatch(headerSource, /document\.body\.style\.overflow/);
    assert.match(headerSource, /dataset\.navDrawerOpen/);
  });
});
