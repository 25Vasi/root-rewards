/**
 * Render Admin Overview: visitor numbers, pending links, recent activity.
 * Run: npx mocha tests/admin-overview-panel.test.mjs --timeout 20000
 */

import assert from "node:assert/strict";
import { register } from "node:module";
import { createRequire } from "node:module";

register(new URL("./helpers/admin-overview-render-hooks.mjs", import.meta.url));

const require = createRequire(import.meta.url);
const { JSDOM } = require("jsdom");
const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});
const { window } = dom;
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Node = window.Node;
globalThis.DocumentFragment = window.DocumentFragment;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.localStorage = window.localStorage;
globalThis.getComputedStyle = window.getComputedStyle.bind(window);
globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
window.matchMedia =
  window.matchMedia ||
  function matchMedia() {
    return {
      matches: false,
      media: "",
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false;
      },
    };
  };

let visitorsMode = "ok";
let amazonMode = "ok";
let amazonPayload = { today: 0, last7Days: 0 };
let ordersOk = true;
let ordersPayload = { orders: [] };
let causesPayload = { contributions: [] };
let userSearchPayload = { users: [] };
globalThis.fetch = async (url) => {
  const path = String(url);
  if (path.includes("/api/admin/causes")) {
    return {
      ok: true,
      status: 200,
      json: async () => causesPayload,
    };
  }
  if (path.includes("/api/admin/orders")) {
    return {
      ok: ordersOk,
      status: ordersOk ? 200 : 502,
      json: async () =>
        ordersOk ? ordersPayload : { error: "Could not load orders." },
    };
  }
  if (path.includes("/api/admin/users")) {
    return {
      ok: true,
      status: 200,
      json: async () => userSearchPayload,
    };
  }
  if (path.includes("/api/admin/amazon-clicks")) {
    if (amazonMode === "fail") {
      return {
        ok: false,
        status: 503,
        json: async () => ({ error: "Could not load Amazon click counts." }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => amazonPayload,
    };
  }
  if (path.includes("/api/admin/visitors")) {
    if (visitorsMode === "fail") {
      return {
        ok: false,
        status: 503,
        json: async () => ({ error: "Could not load visitor counts." }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ today: 0, last7Days: 7 }),
    };
  }
  if (path.includes("/api/admin/signups")) {
    return {
      ok: true,
      status: 200,
      json: async () => ({
        signups: [
          {
            id: "u1",
            label: "Ada Forest",
            at: "2026-12-17T12:00:00.000Z",
          },
        ],
      }),
    };
  }
  return { ok: false, status: 404, json: async () => ({}) };
};

const React = require("react");
const { cleanup, fireEvent, render, screen, waitFor } = require(
  "@testing-library/react"
);
const { AdminOverviewPanel } = await import(
  "../src/components/admin/admin-overview-panel.tsx"
);

const shop = {
  uid: "bramble",
  shopName: "Bramble",
  email: "bramble@example.com",
  status: "pending",
  appliedAt: "2026-12-16T09:00:00.000Z",
  products: [
    {
      id: "soap",
      name: "Soap",
      status: "pending",
      createdAt: "2026-12-15T09:00:00.000Z",
    },
  ],
};

const pending = {
  ready: true,
  shops: [shop],
  shopCounts: { total: 1, pending: 1, approved: 0, paused: 0, demo: 0 },
  queue: {
    shops: [shop],
    products: [{ seller: shop, product: shop.products[0] }],
  },
  summary: {
    applications: 1,
    applicationsHeadline: "1 seller application waiting for approval",
    listings: {
      total: 1,
      products: 1,
      services: 0,
      headline: "1 listing waiting for approval",
      emptyHeadline: "All caught up — no listings waiting for approval",
    },
    total: 2,
    emptyHeadline:
      "All caught up — no seller applications or listings waiting for approval",
  },
};

function tileValue(root, label) {
  const labelNode = [...root.querySelectorAll("p")].find(
    (node) => node.textContent === label
  );
  assert.ok(labelNode, label);
  const value = [...labelNode.parentElement.querySelectorAll("p")].find((node) =>
    node.className.includes("text-2xl")
  );
  assert.ok(value, `${label} value`);
  return value.textContent;
}

async function renderOverview(extra = {}) {
  const calls = [];
  const view = render(
    React.createElement(AdminOverviewPanel, {
      pending,
      onNavigate: (...args) => {
        calls.push(args);
      },
      ...extra,
    })
  );
  await waitFor(() => {
    const root = document.querySelector(
      '[aria-labelledby="admin-overview-analytics"]'
    );
    assert.notEqual(tileValue(root, "Today's visitors"), "…");
  });
  return { calls, ...view };
}

describe("Admin overview panel", () => {
  afterEach(() => {
    cleanup();
    visitorsMode = "ok";
    amazonMode = "ok";
    amazonPayload = { today: 0, last7Days: 0 };
    ordersOk = true;
    ordersPayload = { orders: [] };
    causesPayload = { contributions: [] };
    userSearchPayload = { users: [] };
    localStorage.clear();
  });

  it("shows today and last 7 days, including zero, and not the coming soon card", async () => {
    await renderOverview();
    const visitors = () =>
      document.querySelector('[aria-labelledby="admin-overview-analytics"]');
    await waitFor(() => {
      assert.equal(tileValue(visitors(), "Last 7 days visitors"), "7");
    });
    assert.equal(tileValue(visitors(), "Today's visitors"), "0");
    assert.match(
      visitors().textContent,
      /Unique browsers per London day/
    );
    // Visitors must not use a placeholder; Amazon earnings may say Coming soon.
    assert.doesNotMatch(visitors().textContent, /coming soon/i);
    assert.doesNotMatch(visitors().textContent, /Could not load/);
  });

  it("links pending seller applications and pending products, including a zero-free count", async () => {
    await renderOverview();
    const applications = screen.getByRole("link", {
      name: /Seller applications/i,
    });
    const products = screen.getByRole("link", {
      name: /Products awaiting approval/i,
    });
    const reports = screen.getByRole("link", {
      name: /Listing reports/i,
    });
    assert.equal(applications.getAttribute("href"), "/admin?tab=sellers&view=shops");
    assert.equal(
      products.getAttribute("href"),
      "/admin?tab=sellers&view=listings"
    );
    assert.equal(reports.getAttribute("href"), "/admin?tab=reports");
    assert.match(applications.textContent, /1/);
    assert.match(products.textContent, /1/);
    assert.ok(screen.getByRole("heading", { name: "Needs attention" }));
  });

  it("opens the sellers tab in the admin shell when a pending count is clicked", async () => {
    const { calls } = await renderOverview();
    fireEvent.click(
      screen.getByRole("link", { name: /Products awaiting approval/i })
    );
    assert.deepEqual(calls[0], ["sellers", null, "listings"]);
  });

  it("lists the latest sign-up, application, and product", async () => {
    const { calls } = await renderOverview();
    await waitFor(() => {
      assert.ok(screen.getByText("New sign-up · Ada Forest"));
    });
    assert.ok(screen.getByRole("link", { name: /Seller application · Bramble/ }));
    fireEvent.click(screen.getByRole("link", { name: /New product · Soap/ }));
    assert.deepEqual(calls.at(-1), ["sellers", "bramble", "listings"]);
  });

  it("shows 0 when the visitor request fails instead of a placeholder", async () => {
    visitorsMode = "fail";
    await renderOverview();
    const visitors = () =>
      document.querySelector('[aria-labelledby="admin-overview-analytics"]');
    await waitFor(() => {
      assert.match(visitors().textContent, /Could not load/);
      assert.equal(tileValue(visitors(), "Today's visitors"), "0");
      assert.equal(tileValue(visitors(), "Last 7 days visitors"), "0");
    });
    assert.doesNotMatch(visitors().textContent, /coming soon/i);
  });

  it("shows order totals in GBP and links to the Orders tab", async () => {
    ordersPayload = {
      orders: [
        { amountTotalCents: 1000, currency: "gbp" },
        { amountTotalCents: 250, currency: "gbp" },
        { amountTotalCents: 5000, currency: "usd" },
      ],
    };
    const { calls } = await renderOverview();
    const sales = () =>
      document.querySelector('[aria-labelledby="admin-overview-sales"]');
    await waitFor(() => {
      assert.equal(tileValue(sales(), "Total orders"), "3");
      assert.equal(tileValue(sales(), "Total sales GBP"), "£12.50");
    });
    assert.match(sales().textContent, /GBP/);
    assert.doesNotMatch(sales().textContent, /Could not load/);
    const orders = screen.getByRole("link", { name: /^Orders$/ });
    assert.equal(orders.getAttribute("href"), "/admin?tab=orders");
    fireEvent.click(orders);
    assert.deepEqual(calls.at(-1), ["orders"]);
    assert.ok(screen.getByRole("heading", { name: "Visitors" }));
    assert.ok(screen.getByRole("heading", { name: "Recent activity" }));
  });

  it("shows 0 orders and £0.00 when there are no sales", async () => {
    await renderOverview();
    const sales = () =>
      document.querySelector('[aria-labelledby="admin-overview-sales"]');
    await waitFor(() => {
      assert.equal(tileValue(sales(), "Total orders"), "0");
      assert.equal(tileValue(sales(), "Total sales GBP"), "£0.00");
    });
  });

  it("shows £0.00 when orders fail to load", async () => {
    ordersOk = false;
    await renderOverview();
    const sales = () =>
      document.querySelector('[aria-labelledby="admin-overview-sales"]');
    await waitFor(() => {
      assert.equal(tileValue(sales(), "Total orders"), "0");
      assert.equal(tileValue(sales(), "Total sales GBP"), "£0.00");
      assert.match(sales().textContent, /Could not load/);
    });
  });

  it("searches shops by name and users by email, with links", async () => {
    localStorage.setItem(
      "forest-buddies-admin-members",
      JSON.stringify([
        {
          id: "m1",
          email: "member@example.com",
          displayName: "Member One",
          startedAt: "2026-12-01T00:00:00.000Z",
        },
      ])
    );
    userSearchPayload = {
      users: [
        { id: "uid-ada", email: "ada@forest.co", displayName: "Ada Forest" },
      ],
    };
    const { calls } = await renderOverview({
      directoryUsers: [
        { id: "u2", email: "jake@green.io", name: "Jake Rivera" },
      ],
    });
    const box = screen.getByRole("searchbox", {
      name: /search shops by name or users by email/i,
    });

    fireEvent.change(box, { target: { value: "b" } });
    assert.ok(screen.getByText("Type at least 2 characters."));
    assert.equal(document.getElementById("admin-overview-search-results"), null);

    fireEvent.change(box, { target: { value: "bram" } });
    await waitFor(() => {
      assert.ok(document.getElementById("admin-overview-search-results"));
    });
    const shopLink = [...document.querySelectorAll("#admin-overview-search-results a")].find(
      (node) => node.textContent.includes("Bramble") && node.textContent.includes("Shop")
    );
    assert.ok(shopLink);
    assert.equal(
      shopLink.getAttribute("href"),
      "/admin?tab=sellers&view=shops&shop=bramble"
    );
    fireEvent.click(shopLink);
    assert.deepEqual(calls.at(-1), ["sellers", "bramble", "shops"]);

    fireEvent.change(box, { target: { value: "member@example.com" } });
    await waitFor(() => {
      assert.ok(
        [...document.querySelectorAll("#admin-overview-search-results a")].some(
          (node) => node.textContent.includes("member@example.com")
        )
      );
    });
    const memberLink = [
      ...document.querySelectorAll("#admin-overview-search-results a"),
    ].find((node) => node.textContent.includes("member@example.com"));
    assert.equal(memberLink.getAttribute("href"), "/admin?tab=members");
    fireEvent.click(memberLink);
    assert.deepEqual(calls.at(-1), ["members"]);

    fireEvent.change(box, { target: { value: "jake@green.io" } });
    await waitFor(() => {
      assert.ok(
        [...document.querySelectorAll("#admin-overview-search-results a")].some(
          (node) => node.textContent.includes("jake@green.io")
        )
      );
    });
    const userLink = [
      ...document.querySelectorAll("#admin-overview-search-results a"),
    ].find((node) => node.textContent.includes("jake@green.io"));
    assert.equal(userLink.getAttribute("href"), "/admin?tab=users");
    fireEvent.click(userLink);
    assert.deepEqual(calls.at(-1), ["users"]);

    fireEvent.change(box, { target: { value: "ada@forest" } });
    await waitFor(() => {
      assert.ok(
        [...document.querySelectorAll("#admin-overview-search-results a")].some(
          (node) => node.textContent.includes("ada@forest.co")
        )
      );
    });
    assert.ok(screen.getByText("New sign-up · Ada Forest"));
    assert.ok(screen.getByRole("heading", { name: "Visitors" }));

    fireEvent.change(box, { target: { value: "zzzz-none" } });
    await waitFor(() => {
      assert.match(document.body.textContent, /No matching shops or users/);
    });
  });

  it("shows today's and last 7 days Amazon clicks, including zero", async () => {
    amazonPayload = { today: 4, last7Days: 11 };
    await renderOverview({
      amazonListedCount: 3,
      amazonFullCount: 2,
      amazonPartialCount: 1,
    });
    const amazon = () =>
      document.querySelector('[aria-labelledby="admin-overview-amazon"]');
    await waitFor(() => {
      assert.equal(tileValue(amazon(), "Today's Amazon clicks"), "4");
      assert.equal(tileValue(amazon(), "Last 7 days Amazon clicks"), "11");
      assert.equal(tileValue(amazon(), "Amazon products listed"), "3");
      assert.equal(tileValue(amazon(), "Full details"), "2");
      assert.equal(tileValue(amazon(), "Partial or fallback"), "1");
    });
    assert.match(amazon().textContent, /Amazon affiliate earnings/);
    assert.match(amazon().textContent, /£0\.00/);
    assert.match(amazon().textContent, /Coming soon/);
    assert.match(amazon().textContent, /Affiliate click-throughs only/);
    assert.doesNotMatch(amazon().textContent, /Could not load/);
    assert.ok(screen.getByRole("heading", { name: "Amazon" }));
    assert.ok(screen.getByRole("heading", { name: "Platform finances" }));
    assert.ok(screen.getByRole("heading", { name: "Visitors" }));
    assert.ok(screen.getByRole("heading", { name: "Sales" }));
    assert.ok(screen.getByRole("heading", { name: "Quick search" }));
    assert.ok(screen.getByRole("heading", { name: "Recent activity" }));
  });

  it("shows 0 Amazon clicks when the request fails", async () => {
    amazonMode = "fail";
    await renderOverview();
    const amazon = () =>
      document.querySelector('[aria-labelledby="admin-overview-amazon"]');
    await waitFor(() => {
      assert.match(amazon().textContent, /Could not load/);
      assert.equal(tileValue(amazon(), "Today's Amazon clicks"), "0");
      assert.equal(tileValue(amazon(), "Last 7 days Amazon clicks"), "0");
    });
  });

  it("shows platform fee, fixed-cost placeholders, and a cost schedule", async () => {
    await renderOverview();
    const finances = () =>
      document.querySelector(
        '[aria-labelledby="admin-overview-platform-finances"]'
      );
    assert.ok(finances());
    assert.equal(tileValue(finances(), "Platform fee"), "10%");
    assert.equal(tileValue(finances(), "Fixed costs / subscriptions"), "TBD");
    assert.match(finances().textContent, /Hosting \(Vercel\)/);
    assert.match(finances().textContent, /Firebase \/ Firestore/);
    assert.match(finances().textContent, /Domain & email/);
    assert.match(finances().textContent, /Next payment: TBD/);
    assert.match(finances().textContent, /Cost schedule/);
  });

  it("shows trees funded and each cause gift, and keeps this month's total", async () => {
    const now = new Date().toISOString();
    localStorage.setItem(
      "forest-buddies-admin-causes",
      JSON.stringify([
        {
          id: "old-trees",
          causeId: "trees",
          causeName: "Trees",
          units: 10,
          amount: 50,
          createdAt: "2020-01-01T00:00:00.000Z",
          source: "donate",
          status: "recorded",
          batchId: "old",
        },
        {
          id: "new-trees",
          causeId: "trees",
          causeName: "Trees",
          units: 2,
          amount: 10,
          createdAt: now,
          source: "checkout",
          status: "recorded",
          batchId: "new",
        },
        {
          id: "ocean",
          causeId: "ocean",
          causeName: "Ocean",
          units: 4,
          amount: 16,
          createdAt: now,
          source: "donate",
          status: "recorded",
          batchId: "new",
        },
      ])
    );
    const { calls } = await renderOverview();
    const causes = () =>
      document.querySelector('[aria-labelledby="admin-overview-causes"]');
    await waitFor(() => {
      assert.equal(tileValue(causes(), "Trees funded"), "12");
      assert.equal(tileValue(causes(), "Ocean"), "£16.00");
    });
    assert.match(causes().textContent, /12 trees · £60\.00/);
    assert.match(causes().textContent, /4 cleanup kits/);
    assert.equal(tileValue(causes(), "Animals"), "£0.00");
    assert.equal(tileValue(causes(), "Education"), "£0.00");
    assert.equal(tileValue(causes(), "Climate"), "£0.00");
    assert.match(causes().textContent, /0 habitat days/);
    assert.match(causes().textContent, /Causes this month £26\.00/);
    assert.equal(tileValue(document.body, "Causes this month"), "£26.00");
    const link = screen.getByRole("link", { name: /^Causes$/ });
    assert.equal(link.getAttribute("href"), "/admin?tab=causes");
    fireEvent.click(link);
    assert.deepEqual(calls.at(-1), ["causes"]);
    assert.ok(screen.getByRole("link", { name: /^Orders$/ }));
    assert.ok(
      screen.getByRole("searchbox", {
        name: /search shops by name or users by email/i,
      })
    );
  });

  it("shows 0 for every cause when checkout and the ledger are empty", async () => {
    await renderOverview();
    const causes = () =>
      document.querySelector('[aria-labelledby="admin-overview-causes"]');
    await waitFor(() => {
      assert.equal(tileValue(causes(), "Trees funded"), "0");
    });
    assert.equal(tileValue(causes(), "Ocean"), "£0.00");
    assert.equal(tileValue(causes(), "Animals"), "£0.00");
    assert.equal(tileValue(causes(), "Education"), "£0.00");
    assert.equal(tileValue(causes(), "Climate"), "£0.00");
    assert.match(causes().textContent, /0 cleanup kits/);
    assert.match(causes().textContent, /0 habitat days/);
    assert.match(causes().textContent, /0 lesson packs/);
    assert.match(causes().textContent, /0 kWh funded/);
    assert.equal(tileValue(document.body, "Causes this month"), "£0.00");
    assert.ok(screen.getByRole("heading", { name: "Sales" }));
    assert.ok(screen.getByRole("heading", { name: "Visitors" }));
    assert.ok(screen.getByRole("heading", { name: "Recent activity" }));
    assert.ok(screen.getByRole("heading", { name: "Quick search" }));
  });

  it("loads checkout gifts when this browser's ledger is empty, including older gifts", async () => {
    const now = new Date().toISOString();
    causesPayload = {
      contributions: [
        {
          id: "cs_old:trees",
          causeId: "trees",
          causeName: "Trees",
          units: 4,
          amount: 20,
          createdAt: "2020-01-01T00:00:00.000Z",
          source: "checkout",
          status: "recorded",
          batchId: "cs_old",
        },
        {
          id: "cs_now:ocean",
          causeId: "ocean",
          causeName: "Ocean",
          units: 2,
          amount: 10,
          createdAt: now,
          source: "checkout",
          status: "recorded",
          batchId: "cs_now",
        },
        {
          id: "cs_now:animals",
          causeId: "animals",
          causeName: "Animals",
          units: 1,
          amount: 5,
          createdAt: now,
          source: "donate",
          status: "recorded",
          batchId: "cs_now",
        },
        {
          id: "cs_now:education",
          causeId: "education",
          causeName: "Education",
          units: 1,
          amount: 3,
          createdAt: now,
          source: "donate",
          status: "recorded",
          batchId: "cs_now",
        },
        {
          id: "cs_now:climate",
          causeId: "climate",
          causeName: "Climate",
          units: 3,
          amount: 9,
          createdAt: now,
          source: "checkout",
          status: "recorded",
          batchId: "cs_now",
        },
      ],
    };
    await renderOverview();
    const causes = () =>
      document.querySelector('[aria-labelledby="admin-overview-causes"]');
    await waitFor(() => {
      assert.equal(tileValue(causes(), "Trees funded"), "4");
      assert.equal(tileValue(causes(), "Ocean"), "£10.00");
    });
    assert.match(causes().textContent, /4 trees · £20\.00/);
    assert.match(causes().textContent, /2 cleanup kits/);
    assert.equal(tileValue(causes(), "Animals"), "£5.00");
    assert.match(causes().textContent, /1 habitat day/);
    assert.equal(tileValue(causes(), "Education"), "£3.00");
    assert.match(causes().textContent, /1 lesson pack/);
    assert.equal(tileValue(causes(), "Climate"), "£9.00");
    assert.match(causes().textContent, /3 kWh funded/);
    assert.equal(tileValue(document.body, "Causes this month"), "£27.00");
    assert.ok(screen.getByRole("heading", { name: "Sales" }));
    assert.ok(screen.getByRole("heading", { name: "Pending at a glance" }));
    assert.ok(screen.getByRole("heading", { name: "Needs attention" }));
  });

  it("does not double-count a gift stored in both checkout and the ledger", async () => {
    const now = new Date().toISOString();
    localStorage.setItem(
      "forest-buddies-admin-causes",
      JSON.stringify([
        {
          id: "local-trees",
          causeId: "trees",
          causeName: "Trees",
          units: 2,
          amount: 10,
          createdAt: now,
          source: "checkout",
          status: "recorded",
          batchId: "local",
          userEmail: "ada@forest.co",
        },
      ])
    );
    causesPayload = {
      contributions: [
        {
          id: "cs_1:trees",
          causeId: "trees",
          causeName: "Trees",
          units: 2,
          amount: 10,
          createdAt: now,
          source: "checkout",
          status: "recorded",
          batchId: "cs_1",
          userEmail: "ada@forest.co",
        },
        {
          id: "cs_1:ocean",
          causeId: "ocean",
          causeName: "Ocean",
          units: 1,
          amount: 4,
          createdAt: now,
          source: "checkout",
          status: "recorded",
          batchId: "cs_1",
          userEmail: "ada@forest.co",
        },
      ],
    };
    await renderOverview();
    const causes = () =>
      document.querySelector('[aria-labelledby="admin-overview-causes"]');
    await waitFor(() => {
      assert.equal(tileValue(causes(), "Ocean"), "£4.00");
    });
    assert.equal(tileValue(causes(), "Trees funded"), "2");
    assert.match(causes().textContent, /2 trees · £10\.00/);
    assert.match(causes().textContent, /1 cleanup kit/);
    assert.equal(tileValue(document.body, "Causes this month"), "£14.00");
  });
});
