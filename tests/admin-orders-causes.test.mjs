/**
 * Admin Orders and Causes filters.
 * Run: npx mocha tests/admin-orders-causes.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("admin order filters", function () {
  let orders;

  before(async function () {
    orders = await import("../src/lib/admin-order-filters.ts");
  });

  it("groups paid and fulfilled as completed, and open or expired as pending or cancelled", function () {
    assert.equal(orders.adminOrderStatusBucket("paid"), "completed");
    assert.equal(orders.adminOrderStatusBucket("fulfilled"), "completed");
    assert.equal(
      orders.adminOrderStatusBucket("no_payment_required"),
      "completed"
    );
    assert.equal(orders.adminOrderStatusBucket("pending"), "pending");
    assert.equal(orders.adminOrderStatusBucket("open"), "pending");
    assert.equal(orders.adminOrderStatusBucket("unpaid"), "pending");
    assert.equal(orders.adminOrderStatusBucket("cancelled"), "cancelled");
    assert.equal(orders.adminOrderStatusBucket("canceled"), "cancelled");
    assert.equal(orders.adminOrderStatusBucket("expired"), "cancelled");
    assert.equal(orders.adminOrderStatusBucket("mystery"), "other");
    assert.equal(orders.matchesAdminOrderStatus("paid", "all"), true);
    assert.equal(orders.matchesAdminOrderStatus("paid", "completed"), true);
    assert.equal(orders.matchesAdminOrderStatus("paid", "pending"), false);
    assert.equal(orders.matchesAdminOrderStatus("expired", "cancelled"), true);
  });

  it("labels paid and fulfilled badges separately", function () {
    assert.deepEqual(orders.adminOrderBadge("fulfilled"), {
      label: "Fulfilled",
      tone: "approved",
    });
    assert.deepEqual(orders.adminOrderBadge("paid"), {
      label: "Paid",
      tone: "live",
    });
    assert.equal(orders.adminOrderBadge("pending").label, "Pending");
    assert.equal(orders.adminOrderBadge("cancelled").label, "Cancelled");
    assert.equal(orders.adminOrderBadge("canceled").tone, "neutral");
  });

  it("searches order number, session id, and email", function () {
    const row = {
      id: "cs_test_abc123",
      orderNumber: "FB-ABC123",
      customerEmail: "Maya@Eco.co",
      status: "paid",
    };
    assert.equal(orders.matchesAdminOrderSearch(row, "fb-abc"), true);
    assert.equal(orders.matchesAdminOrderSearch(row, "CS_TEST"), true);
    assert.equal(orders.matchesAdminOrderSearch(row, "maya@eco.co"), true);
    assert.equal(orders.matchesAdminOrderSearch(row, "jake"), false);
    assert.equal(orders.matchesAdminOrderSearch(row, "  "), true);
  });

  it("keeps marketplace checkouts and maps Stripe session status", function () {
    assert.equal(
      orders.isAdminMarketplaceCheckout({
        kind: "marketplace_order",
        mode: "payment",
      }),
      true
    );
    assert.equal(
      orders.isAdminMarketplaceCheckout({ kind: "", mode: "payment" }),
      true
    );
    assert.equal(
      orders.isAdminMarketplaceCheckout({
        kind: "impact_member",
        mode: "subscription",
      }),
      false
    );
    assert.equal(
      orders.isAdminMarketplaceCheckout({
        kind: "cause_donation",
        mode: "payment",
      }),
      false
    );
    assert.equal(
      orders.isAdminMarketplaceCheckout({ kind: "other", mode: "payment" }),
      false
    );
    assert.equal(
      orders.isAdminMarketplaceCheckout({ kind: "", mode: "subscription" }),
      false
    );

    assert.equal(
      orders.checkoutRowStatus({
        sessionStatus: "complete",
        paymentStatus: "paid",
      }),
      "paid"
    );
    assert.equal(
      orders.checkoutRowStatus({
        sessionStatus: "complete",
        paymentStatus: "no_payment_required",
      }),
      "no_payment_required"
    );
    assert.equal(
      orders.checkoutRowStatus({
        sessionStatus: "complete",
        paymentStatus: "unpaid",
      }),
      "pending"
    );
    assert.equal(
      orders.checkoutRowStatus({
        sessionStatus: "open",
        paymentStatus: "unpaid",
      }),
      "pending"
    );
    assert.equal(
      orders.checkoutRowStatus({
        sessionStatus: "expired",
        paymentStatus: "unpaid",
      }),
      "cancelled"
    );
    assert.equal(
      orders.checkoutRowStatus({ sessionStatus: "setup", paymentStatus: "" }),
      null
    );
  });

  it("lets a paid row replace an inactive session with the same id", function () {
    const merged = orders.mergeAdminOrderRows(
      [
        {
          id: "cs_1",
          fulfilledAt: "2026-12-17T12:00:00.000Z",
          status: "paid",
        },
      ],
      [
        {
          id: "cs_1",
          fulfilledAt: "2026-12-17T11:00:00.000Z",
          status: "pending",
        },
        {
          id: "cs_2",
          fulfilledAt: "2026-12-18T09:00:00.000Z",
          status: "cancelled",
        },
      ]
    );
    assert.deepEqual(
      merged.map((row) => [row.id, row.status]),
      [
        ["cs_2", "cancelled"],
        ["cs_1", "paid"],
      ]
    );
  });

  it("keeps overview sales on the paid orders list", function () {
    const overview = readFileSync(
      join(root, "src/components/admin/admin-overview-panel.tsx"),
      "utf8"
    );
    assert.match(overview, /fetch\("\/api\/admin\/orders"/);
    assert.doesNotMatch(overview, /scope=all/);
    assert.match(overview, /summarizeAdminSales/);

    const route = readFileSync(
      join(root, "src/app/api/admin/orders/route.ts"),
      "utf8"
    );
    assert.match(route, /scope"\) === "all"/);
    assert.match(route, /orders: result\.orders/);
    assert.match(route, /inactive: result\.inactive/);

    const list = readFileSync(
      join(root, "src/lib/stripe/list-admin-orders.ts"),
      "utf8"
    );
    assert.match(list, /includeInactive/);
    assert.match(list, /checkoutRowStatus/);
    assert.match(list, /isAdminMarketplaceCheckout/);

    const panel = readFileSync(
      join(root, "src/components/admin/admin-orders-panel.tsx"),
      "utf8"
    );
    assert.match(panel, /scope=all/);
    assert.match(panel, /Search by order ID or email/);
    assert.match(panel, /label: "All"/);
    assert.match(panel, /label: "Pending"/);
    assert.match(panel, /label: "Completed"/);
    assert.match(panel, /label: "Cancelled"/);
    assert.match(panel, /AdminStatusBadge/);
    assert.match(panel, /AdminFilterChips/);
    assert.match(panel, /lg:hidden/);
    assert.match(panel, />User</);
    assert.match(panel, />Amount</);
    assert.match(panel, />Date</);

    const page = readFileSync(join(root, "src/app/admin/page.tsx"), "utf8");
    assert.match(page, /tab === "orders" && <AdminOrdersPanel \/>/);
    assert.match(page, /tab === "causes" && <AdminCausesPanel \/>/);
  });
});

describe("admin cause gift filters", function () {
  let view;

  before(async function () {
    view = await import("../src/lib/admin-cause-view.ts");
  });

  const row = (id, causeId, status, createdAt = "2026-12-17T10:00:00.000Z") => ({
    id,
    causeId,
    causeName: causeId,
    units: 1,
    amount: 5,
    createdAt,
    source: "donate",
    status,
    batchId: "batch",
  });

  it("filters gifts by cause and status and splits the newest ones", function () {
    const rows = [
      row("1", "trees", "recorded", "2026-12-17T12:00:00.000Z"),
      row("2", "ocean", "pending", "2026-12-17T11:00:00.000Z"),
      row("3", "animals", "recorded", "2026-12-17T10:00:00.000Z"),
      row("4", "education", "recorded", "2026-12-16T10:00:00.000Z"),
      row("5", "climate", "pending", "2026-12-15T10:00:00.000Z"),
      row("6", "trees", "recorded", "2026-12-14T10:00:00.000Z"),
    ];
    assert.deepEqual(
      view.filterAdminCauseGifts(rows, "trees", "all").map((gift) => gift.id),
      ["1", "6"]
    );
    assert.deepEqual(
      view
        .filterAdminCauseGifts(rows, "all", "pending")
        .map((gift) => gift.id),
      ["2", "5"]
    );
    assert.deepEqual(
      view.filterAdminCauseGifts(rows, "ocean", "recorded"),
      []
    );
    const split = view.splitRecentGifts(rows, 2);
    assert.deepEqual(
      split.recent.map((gift) => gift.id),
      ["1", "2"]
    );
    assert.equal(split.earlier.length, 4);
    assert.equal(view.countAdminCauseFilters(rows, "pending").ocean, 1);
    assert.equal(view.countAdminCauseFilters(rows, "pending").trees, 0);
    assert.equal(view.countAdminCauseStatuses(rows, "trees").recorded, 2);
    assert.equal(view.countAdminCauseStatuses(rows, "trees").pending, 0);
  });

  it("keeps the causes page totals, filters, export, and donate toggles", function () {
    const panel = readFileSync(
      join(root, "src/components/admin/admin-causes-panel.tsx"),
      "utf8"
    );
    assert.match(panel, /Cause totals/);
    assert.match(panel, /Trees/);
    assert.match(panel, /Ocean/);
    assert.match(panel, /Animals/);
    assert.match(panel, /Education/);
    assert.match(panel, /Climate/);
    assert.match(panel, /Recent gifts/);
    assert.match(panel, /Export CSV/);
    assert.match(panel, /exportCausesCsv\(rows\)/);
    assert.match(panel, /setCauseActiveOnDonate/);
    assert.match(panel, /label: "Recorded"/);
    assert.match(panel, /label: "Pending"/);
    assert.match(panel, /lg:hidden/);
    assert.match(panel, /useAdminCauseContributions/);
  });
});
