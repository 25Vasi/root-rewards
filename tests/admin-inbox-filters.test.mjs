/**
 * Admin Members, Reports, and Moderation filter helpers.
 * Run: npx mocha tests/admin-inbox-filters.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

describe("admin inbox filters", function () {
  let filters;

  before(async function () {
    filters = await import("../src/lib/admin-inbox-filters.ts");
  });

  const maya = {
    email: "Maya@Forest.test",
    name: "Maya Chen",
    customerId: "cus_maya",
    status: "active",
  };
  const noEmail = {
    email: null,
    name: null,
    customerId: "cus_missing",
    status: "cancelled",
  };

  it("filters members by All / Active / Trialing / Past due / Cancelled", function () {
    assert.equal(filters.matchesAdminMemberStatus("active", "all"), true);
    assert.equal(filters.matchesAdminMemberStatus("active", "active"), true);
    assert.equal(filters.matchesAdminMemberStatus("active", "cancelled"), false);
    assert.equal(filters.matchesAdminMemberStatus("trialing", "trialing"), true);
    assert.equal(filters.matchesAdminMemberStatus("past_due", "past_due"), true);
    assert.equal(filters.matchesAdminMemberStatus("cancelled", "cancelled"), true);
    assert.equal(filters.matchesAdminMemberStatus("cancelled", "active"), false);
  });

  it("searches members by email, name, or customer id", function () {
    assert.equal(filters.matchesAdminMemberSearch(maya, "maya@forest"), true);
    assert.equal(filters.matchesAdminMemberSearch(maya, "chen"), true);
    assert.equal(filters.matchesAdminMemberSearch(maya, "cus_maya"), true);
    assert.equal(filters.matchesAdminMemberSearch(maya, "jake"), false);
    assert.equal(filters.matchesAdminMemberSearch(maya, "  "), true);
    assert.equal(filters.matchesAdminMemberSearch(noEmail, "cus_missing"), true);
    assert.equal(filters.matchesAdminMemberSearch(noEmail, "maya"), false);
  });

  it("labels member badges", function () {
    assert.deepEqual(filters.adminMemberBadge("active"), {
      label: "Active",
      tone: "live",
    });
    assert.equal(filters.adminMemberBadge("trialing").label, "Trialing");
    assert.equal(filters.adminMemberBadge("past_due").label, "Past due");
    assert.equal(filters.adminMemberBadge("cancelled").label, "Cancelled");
  });

  const reports = [
    {
      id: "r1",
      productId: "p1",
      productName: "Bamboo Bottle",
      shopName: "Moss & Fern",
      reporterEmail: "ada@moss.test",
      reason: "spam",
      note: "Looks copied",
      status: "new",
      createdAt: "2026-05-02T10:00:00.000Z",
    },
    {
      id: "r2",
      productId: "p2",
      productName: "Linen Tote",
      shopName: "Harbor Goods",
      reporterEmail: null,
      reason: "other",
      note: "",
      status: "resolved",
      createdAt: "2026-05-01T10:00:00.000Z",
    },
  ];

  it("filters reports by status and searches product, shop, or reporter", function () {
    assert.equal(filters.matchesAdminReportStatus("new", "all"), true);
    assert.equal(filters.matchesAdminReportStatus("new", "new"), true);
    assert.equal(filters.matchesAdminReportStatus("reviewed", "new"), false);
    assert.equal(filters.matchesAdminReportStatus("resolved", "resolved"), true);
    assert.equal(filters.matchesAdminReportSearch(reports[0], "bamboo"), true);
    assert.equal(filters.matchesAdminReportSearch(reports[0], "ada@moss"), true);
    assert.equal(filters.matchesAdminReportSearch(reports[0], "moss"), true);
    assert.equal(filters.matchesAdminReportSearch(reports[0], "spam"), true);
    assert.equal(filters.matchesAdminReportSearch(reports[0], "tote"), false);
    assert.equal(filters.matchesAdminReportSearch(reports[1], "guest"), true);
    assert.equal(filters.adminReportBadge("new").label, "New");
    assert.equal(filters.adminReportBadge("reviewed").tone, "sky");
    assert.equal(filters.adminReportBadge("resolved").tone, "live");
  });

  it("sorts open flags with block and high before warnings, newest first", function () {
    const flags = [
      {
        severity: "info",
        createdAt: "2026-05-03T00:00:00.000Z",
        productName: "Info late",
        shopName: "A",
        message: "note",
        ruleId: "weak_title",
      },
      {
        severity: "warn",
        createdAt: "2026-05-01T00:00:00.000Z",
        productName: "Old warning",
        shopName: "B",
        message: "caps",
        ruleId: "spam_title",
      },
      {
        severity: "high",
        createdAt: "2026-04-01T00:00:00.000Z",
        productName: "High early",
        shopName: "C",
        message: "price",
        ruleId: "suspicious_price",
      },
      {
        severity: "block",
        createdAt: "2026-05-02T00:00:00.000Z",
        productName: "Blocked",
        shopName: "D",
        message: "eco",
        ruleId: "low_eco_score",
      },
      {
        severity: "warn",
        createdAt: "2026-05-04T00:00:00.000Z",
        productName: "New warning",
        shopName: "B",
        message: "caps",
        ruleId: "spam_title",
      },
    ];
    const ordered = [...flags].sort(filters.compareFlagsForReview);
    assert.deepEqual(
      ordered.map((flag) => flag.productName),
      ["Blocked", "High early", "New warning", "Old warning", "Info late"]
    );
    assert.equal(filters.matchesFlagSeverity("high", "all"), true);
    assert.equal(filters.matchesFlagSeverity("high", "high"), true);
    assert.equal(filters.matchesFlagSeverity("warn", "high"), false);
    assert.equal(filters.matchesFlagSearch(flags[2], "high early"), true);
    assert.equal(filters.matchesFlagSearch(flags[2], "suspicious"), true);
    assert.equal(filters.matchesFlagSearch(flags[2], "harbor"), false);
    assert.equal(filters.adminFlagBadge("block").label, "Block");
    assert.equal(filters.adminFlagBadge("warn").label, "Warning");
    assert.equal(filters.flagRuleLabel("low_eco_score"), "Low eco score");
    assert.equal(filters.flagSourceLabel("report"), "User report");
    assert.equal(filters.flagSourceLabel("rule"), "Rule");
  });
});
