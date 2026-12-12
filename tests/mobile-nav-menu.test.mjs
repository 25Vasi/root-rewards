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
    assert.match(navSource, /SectionLabel>Primary</);
    assert.match(navSource, /SectionLabel>Account</);
    assert.match(navSource, /SectionLabel>Explore</);
    assert.match(navSource, /SectionLabel>Support</);
  });

  it("hides Dashboard in the primary list when signed out", () => {
    assert.match(
      navSource,
      /primaryNavItems\.filter\(\(item\) => item\.href !== "\/dashboard"\)/
    );
  });

  it("invokes onNavigate on sheet links (including same-route)", () => {
    assert.match(navSource, /onClick=\{\(\) => onNavigate\?\.\(\)\}/);
    assert.match(navSource, /aria-current=\{active \? "page" : undefined\}/);
  });
});

describe("site header sheet", () => {
  it("wires signed-in state, cart count, and close handlers", () => {
    assert.match(headerSource, /signedIn=\{Boolean\(user\)\}/);
    assert.match(headerSource, /cartCount=\{totalItems\}/);
    assert.match(headerSource, /onNavigate=\{closeMenu\}/);
    assert.match(headerSource, /aria-expanded=\{menuOpen\}/);
    assert.match(headerSource, /setMenuOpen\(false\)/);
  });

  it("locks and restores body scroll while the drawer is open", () => {
    assert.match(headerSource, /document\.body\.style\.overflow = "hidden"/);
    assert.match(
      headerSource,
      /document\.body\.style\.overflow = previousOverflow/
    );
  });
});
