/**
 * Admin overview sales totals and shop / user search.
 * Run: npx mocha tests/admin-overview-sales-search.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));
const lib = await import("../src/lib/admin-overview-search.ts");

describe("Admin overview sales summary", () => {
  it("is zero pounds and zero orders when there are none", () => {
    assert.deepEqual(lib.summarizeAdminSales([]), {
      totalOrders: 0,
      totalSalesGbp: 0,
    });
    assert.deepEqual(lib.summarizeAdminSales(null), {
      totalOrders: 0,
      totalSalesGbp: 0,
    });
    assert.equal(lib.formatAdminGbp(0), "£0.00");
    assert.equal(lib.formatAdminGbp(Number.NaN), "£0.00");
  });

  it("sums GBP marketplace orders and skips other currencies", () => {
    assert.deepEqual(
      lib.summarizeAdminSales([
        { amountTotalCents: 1000, currency: "gbp" },
        { amountTotalCents: 250, currency: "GBP" },
        { amountTotalCents: 5000, currency: "usd" },
        { amountTotalCents: 50 },
        { amountTotalCents: -100, currency: "gbp" },
        null,
        "nope",
      ]),
      { totalOrders: 5, totalSalesGbp: 13 }
    );
    assert.equal(lib.formatAdminGbp(13), "£13.00");
    assert.equal(lib.formatAdminGbp(12.5), "£12.50");
  });
});

describe("Admin overview quick search", () => {
  const shops = [
    {
      uid: "bramble",
      shopName: "Bramble",
      tradingName: "Bramble Trading",
      companyName: "Bramble Ltd",
      email: "bramble@example.com",
      status: "pending",
    },
    {
      uid: "oak",
      shopName: "Oak Goods",
      email: "oak@example.com",
      status: "approved",
    },
  ];

  it("matches shops by name and users by email, and links them", () => {
    const users = lib.overviewUsersFromSources({
      shops,
      members: [
        {
          id: "m1",
          email: "member@example.com",
          displayName: "Member One",
        },
      ],
      directory: [{ id: "u2", email: "jake@green.io", name: "Jake Rivera" }],
    });

    assert.deepEqual(lib.searchAdminOverview("", shops, users), []);
    assert.deepEqual(lib.searchAdminOverview("b", shops, users), []);

    const byName = lib.searchAdminOverview("bramble ltd", shops, users);
    assert.equal(byName.length, 1);
    assert.equal(byName[0].kind, "shop");
    assert.equal(byName[0].title, "Bramble");
    assert.equal(
      lib.overviewSearchHitHref(byName[0]),
      "/admin?tab=sellers&view=shops&shop=bramble"
    );

    const byEmail = lib.searchAdminOverview(
      "BRAMBLE@example.com",
      shops,
      users
    );
    assert.equal(byEmail.length, 1);
    assert.equal(byEmail[0].kind, "user");
    assert.equal(byEmail[0].title, "bramble@example.com");
    assert.equal(byEmail[0].target, "sellers");
    assert.equal(
      lib.overviewSearchHitHref(byEmail[0]),
      "/admin?tab=sellers&view=shops&shop=bramble"
    );

    const member = lib.searchAdminOverview("member@example.com", shops, users);
    assert.equal(member[0].target, "members");
    assert.equal(lib.overviewSearchHitHref(member[0]), "/admin?tab=members");

    const directory = lib.searchAdminOverview("jake@green.io", shops, users);
    assert.equal(directory[0].kind, "user");
    assert.equal(directory[0].subtitle, "Jake Rivera");
    assert.equal(lib.overviewSearchHitHref(directory[0]), "/admin?tab=users");

    const hiddenEmail = lib.searchAdminOverview("oak@example.com", [
      { uid: "oak", shopName: "Oak Goods", email: "oak@example.com" },
    ], []);
    assert.equal(hiddenEmail.length, 0);
  });

  it("prefers a shop link when the same email is also a member", () => {
    const users = lib.overviewUsersFromSources({
      shops,
      members: [
        {
          id: "m1",
          email: "bramble@example.com",
          displayName: "Bramble Member",
        },
      ],
      directory: [
        { id: "d1", email: "bramble@example.com", name: "Directory Bramble" },
      ],
    });
    assert.equal(users.length, 2);
    const bramble = users.find((user) => user.email === "bramble@example.com");
    assert.equal(bramble.target, "sellers");
    assert.equal(bramble.shopUid, "bramble");
  });

  it("keeps the result list short and mixes shops with users", () => {
    const manyShops = ["Alpha Shop", "Beta Shop", "Cedar Shop"].map(
      (shopName, index) => ({
        uid: `s${index}`,
        shopName,
      })
    );
    const manyUsers = ["shopper-a@ex.com", "shopper-b@ex.com", "shopper-c@ex.com"].map(
      (email, index) => ({
        id: `u${index}`,
        email,
        name: null,
        target: "users",
      })
    );
    const hits = lib.searchAdminOverview("shop", manyShops, manyUsers, 3);
    assert.deepEqual(
      hits.map((hit) => hit.title),
      ["Alpha Shop", "shopper-a@ex.com", "Beta Shop"]
    );
  });

  it("reads account search payloads and filters stored emails", () => {
    assert.deepEqual(
      lib.parseAdminUserSearchResponse({
        users: [
          { id: "1", email: "A@B.co", displayName: "A" },
          { id: "", email: "x@y.co" },
          { id: "2", email: "not-an-email" },
          { id: "3" },
          null,
        ],
      }),
      [{ id: "1", email: "A@B.co", displayName: "A" }]
    );
    assert.deepEqual(lib.parseAdminUserSearchResponse(null), []);
    assert.deepEqual(
      lib.filterUsersByEmail(
        [{ id: "1", email: "Ada@Forest.co", displayName: "Ada" }],
        "a"
      ),
      []
    );
    assert.deepEqual(
      lib.filterUsersByEmail(
        [{ id: "1", email: "Ada@Forest.co", displayName: " Ada " }],
        "FOREST"
      ),
      [{ id: "1", email: "Ada@Forest.co", displayName: "Ada" }]
    );
  });

  it("keeps visitor numbers, recent activity, and the orders link in the overview", () => {
    const overview = readFileSync(
      join(root, "src/components/admin/admin-overview-panel.tsx"),
      "utf8"
    );
    assert.match(overview, /Today's visitors/);
    assert.match(overview, /Last 7 days visitors/);
    assert.match(overview, /Recent activity/);
    assert.match(overview, /buildAdminRecentActivity/);
    assert.match(overview, /Total orders/);
    assert.match(overview, /Total sales GBP/);
    assert.match(overview, /Quick search/);
    assert.match(overview, /ADMIN_ORDERS_HREF/);
    assert.match(overview, /\/api\/admin\/orders/);
    assert.match(overview, /\/api\/admin\/users/);

    const page = readFileSync(join(root, "src/app/admin/page.tsx"), "utf8");
    assert.match(page, /parseAdminSellersView\(params\.get\("view"\)\)/);
    assert.match(page, /tab === "orders"/);
    assert.match(page, /directoryUsers=\{\[\]\}/);
    assert.match(page, /tab === "orders" && <AdminOrdersPanel \/>/);

    const route = readFileSync(
      join(root, "src/app/api/admin/users/route.ts"),
      "utf8"
    );
    assert.match(route, /isAdminUser/);
    assert.match(route, /searchAdminUsersByEmail/);
    assert.match(route, /listAdminDirectoryUsers/);
    assert.equal(lib.ADMIN_ORDERS_HREF, "/admin?tab=orders");
  });
});
