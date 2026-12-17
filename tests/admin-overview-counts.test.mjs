/**
 * Admin Overview store + known-account counts share Admin → Sellers sources.
 * Run: npx mocha tests/admin-overview-counts.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const localShop = (uid, overrides = {}) => ({
  uid,
  shopName: uid,
  slug: uid,
  email: `${uid}@example.com`,
  status: "approved",
  products: [],
  ...overrides,
});

const application = (id, overrides = {}) => ({
  id,
  shopName: id,
  sellerType: "business",
  companyName: id,
  servicesOffered: "",
  email: `${id}@example.com`,
  status: "pending",
  appliedAt: "2026-12-01T10:00:00.000Z",
  listings: [],
  ...overrides,
});

describe("Admin Overview counts (real module)", () => {
  let lib;
  before(async () => {
    register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));
    lib = await import("../src/lib/admin-seller-shops.ts");
  });

  it("store total equals the Sellers shop list, incl. Firestore-only applications", () => {
    const local = [
      localShop("demo-green-grove"),
      localShop("moss"),
      localShop("fern", { status: "paused" }),
    ];
    const applications = [
      application("bramble"),
      application("oakuid1234567890abcdef", {
        slug: "oak",
        status: "approved",
      }),
    ];
    const { shops } = lib.buildShopsForAdmin(local, applications, {
      studioFallback: false,
    });
    const counts = lib.summarizeAdminShopCounts(shops);
    // Raw localStorage (the old Overview source) only had 3.
    assert.equal(local.length, 3);
    assert.equal(counts.total, shops.length);
    assert.equal(counts.total, 5);
    assert.equal(counts.pending, 1);
    assert.equal(counts.approved, 3);
    assert.equal(counts.paused, 1);
    assert.equal(counts.demo, 1);
  });

  it("collapses uid-keyed + legacy slug-keyed twins the same way Sellers does", () => {
    const local = [
      localShop("uidwillow1234567890abc", {
        slug: "willow",
        email: "willow@example.com",
      }),
      localShop("willow", { slug: "willow", email: "willow@example.com" }),
    ];
    const { shops } = lib.buildShopsForAdmin(local, [], {
      studioFallback: false,
    });
    assert.equal(lib.summarizeAdminShopCounts(shops).total, 1);
  });

  it("known accounts dedupe by email across sellers + members and skip demo shops", () => {
    const shops = [
      localShop("demo-green-grove", { email: "hello@greengrove.eco" }),
      localShop("moss", { email: "Moss@Example.com " }),
      localShop("fern"),
      localShop("noemailuid", { email: "" }),
    ];
    const members = [
      { email: "moss@example.com", stripeCustomerId: "cus_1" },
      { email: "member@example.com", stripeCustomerId: null },
      { email: null, stripeCustomerId: "cus_2" },
      { email: null, stripeCustomerId: "cus_2" },
      { email: null, stripeCustomerId: null },
    ];
    // moss (seller+member), fern, noemailuid, member@, cus_2
    assert.equal(lib.countKnownAccounts(shops, members), 5);
    assert.equal(lib.countKnownAccounts([], []), 0);
  });

  it("does not double count a seller whose uid also appears on an emailed row", () => {
    const shops = [
      { uid: "uid-a", email: "a@example.com" },
      { uid: "uid-a", email: "" },
    ];
    assert.equal(lib.countKnownAccounts(shops, []), 1);
  });

  it("source: Overview + Sellers share shop counts; visitor counts; All caught up kept", () => {
    const hook = readFileSync(
      join(root, "src/components/admin/use-admin-pending-queue.ts"),
      "utf8"
    );
    assert.match(hook, /summarizeAdminShopCounts\(shops\)/);
    assert.match(hook, /return \{ ready, shops, shopCounts, queue, summary \}/);

    const overview = readFileSync(
      join(root, "src/components/admin/admin-overview-panel.tsx"),
      "utf8"
    );
    assert.doesNotMatch(overview, /loadAllSellers/);
    assert.match(overview, /countKnownAccounts\(shops, members\)/);
    assert.match(overview, /shopCounts\.total/);
    assert.match(overview, /Today's visitors/);
    assert.match(overview, /Last 7 days visitors/);
    assert.match(overview, /VISITOR_COUNTS_NOTE/);
    assert.match(overview, /visitorTileValue/);
    assert.match(overview, /\/api\/admin\/visitors/);
    assert.doesNotMatch(overview, /Visitor numbers — coming soon/);
    assert.doesNotMatch(overview, /Visitor analytics coming soon/);
    assert.doesNotMatch(overview, /"—"/);
    assert.match(overview, /Seller applications/);
    assert.match(overview, /Products awaiting approval/);
    assert.match(overview, /Listing reports/);
    assert.match(overview, /Needs attention/);
    assert.match(overview, /view: "shops"/);
    assert.match(overview, /view: "listings"/);
    assert.match(overview, /Recent activity/);
    assert.match(overview, /buildAdminRecentActivity/);
    assert.match(
      overview,
      /no seller applications, listings, or reports/
    );

    const sellers = readFileSync(
      join(root, "src/components/admin/admin-sellers-panel.tsx"),
      "utf8"
    );
    assert.match(sellers, /summarizeAdminShopCounts\(shopsForAdmin\)/);
  });
});
