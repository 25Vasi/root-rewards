/**
 * Post-auth redirect sanitisation + defaults.
 * Imports the real src/lib/auth-redirect.ts (Node ≥ 22.18 type stripping).
 *
 * Run: npx mocha tests/auth-redirect.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const headerSource = readFileSync(
  join(root, "src/components/layout/site-header.tsx"),
  "utf8"
);
const authFormSource = readFileSync(
  join(root, "src/components/auth/auth-form.tsx"),
  "utf8"
);

const {
  DEFAULT_AUTH_REDIRECT,
  isSafeInternalPath,
  getSafeAuthRedirect,
  readAuthReturnParam,
  buildLoginHref,
  buildRegisterHref,
  defaultAuthRedirectForRole,
} = await import("../src/lib/auth-redirect.ts");

describe("auth-redirect defaults", () => {
  it("defaults everyone to marketplace, never membership or dashboard", () => {
    assert.equal(DEFAULT_AUTH_REDIRECT, "/marketplace");
    assert.notEqual(DEFAULT_AUTH_REDIRECT, "/membership");
    assert.notEqual(DEFAULT_AUTH_REDIRECT, "/dashboard");
  });

  it("keeps marketplace for sellers and admins (no staff special-case)", () => {
    assert.equal(defaultAuthRedirectForRole("seller"), "/marketplace");
    assert.equal(defaultAuthRedirectForRole("admin"), "/marketplace");
    assert.equal(defaultAuthRedirectForRole("customer", true), "/marketplace");
    assert.equal(defaultAuthRedirectForRole("customer"), "/marketplace");
    assert.equal(defaultAuthRedirectForRole("affiliate"), "/marketplace");
  });
});

describe("isSafeInternalPath", () => {
  it("allows same-origin relative paths", () => {
    assert.equal(isSafeInternalPath("/checkout"), true);
    assert.equal(isSafeInternalPath("/cart"), true);
    assert.equal(isSafeInternalPath("/seller"), true);
    assert.equal(isSafeInternalPath("/marketplace?q=tea"), true);
    assert.equal(isSafeInternalPath("/membership"), true);
    assert.equal(isSafeInternalPath("/dashboard"), true);
    assert.equal(isSafeInternalPath("/"), true);
  });

  it("rejects open redirects and auth loops", () => {
    assert.equal(isSafeInternalPath("https://evil.test"), false);
    assert.equal(isSafeInternalPath("//evil.test"), false);
    assert.equal(isSafeInternalPath("/\\evil"), false);
    assert.equal(isSafeInternalPath("/login"), false);
    assert.equal(isSafeInternalPath("/register"), false);
    assert.equal(isSafeInternalPath(""), false);
    assert.equal(isSafeInternalPath(null), false);
  });
});

describe("getSafeAuthRedirect", () => {
  it("preserves explicit safe return paths including checkout and dashboard", () => {
    assert.equal(getSafeAuthRedirect("/checkout"), "/checkout");
    assert.equal(getSafeAuthRedirect("/cart"), "/cart");
    assert.equal(getSafeAuthRedirect("/dashboard/settings"), "/dashboard/settings");
    assert.equal(getSafeAuthRedirect("/dashboard"), "/dashboard");
    assert.equal(getSafeAuthRedirect("/membership"), "/membership");
  });

  it("falls back when missing or unsafe — never to membership or dashboard", () => {
    assert.equal(getSafeAuthRedirect(null), "/marketplace");
    assert.equal(getSafeAuthRedirect("//evil.test"), "/marketplace");
    assert.equal(getSafeAuthRedirect("/login"), "/marketplace");
    assert.equal(getSafeAuthRedirect(null, "/membership"), "/marketplace");
    assert.equal(getSafeAuthRedirect(null, "/dashboard"), "/marketplace");
  });

  it("readAuthReturnParam prefers next then return", () => {
    const params = new URLSearchParams("next=/checkout&return=/cart");
    assert.equal(readAuthReturnParam(params), "/checkout");
    const onlyReturn = new URLSearchParams("return=/seller");
    assert.equal(readAuthReturnParam(onlyReturn), "/seller");
    const empty = new URLSearchParams("");
    assert.equal(readAuthReturnParam(empty), "/marketplace");
  });
});

describe("buildAuthHref", () => {
  it("omits next when return path is unsafe", () => {
    assert.equal(buildLoginHref(null), "/login");
    assert.equal(buildLoginHref("//x"), "/login");
    assert.equal(buildRegisterHref("/login"), "/register");
  });

  it("encodes safe return paths", () => {
    assert.equal(buildLoginHref("/checkout"), "/login?next=%2Fcheckout");
    assert.equal(
      buildRegisterHref("/marketplace"),
      "/register?next=%2Fmarketplace"
    );
  });
});

describe("header / auth wiring (source)", () => {
  it("does not hardcode Get started → membership", () => {
    assert.doesNotMatch(
      headerSource,
      /buildRegisterHref\(\s*["']\/membership["']\s*\)/
    );
    assert.match(headerSource, /buildRegisterHref\(pathname\)/);
  });

  it("closes the mobile menu via onNavigate", () => {
    assert.match(headerSource, /onNavigate=\{closeMenu\}/);
    assert.match(headerSource, /overflow\s*=\s*["']hidden["']/);
  });

  it("auth form uses marketplace default, not role-aware staff dashboard", () => {
    assert.match(authFormSource, /DEFAULT_AUTH_REDIRECT/);
    assert.doesNotMatch(authFormSource, /defaultAuthRedirectForRole/);
    assert.doesNotMatch(authFormSource, /isAdminUser/);
    assert.doesNotMatch(authFormSource, /DEFAULT_STAFF_AUTH_REDIRECT/);
  });
});
