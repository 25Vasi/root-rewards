/**
 * Cause cards read paid checkout and donation gifts, not demo shop impact.
 * Run: npx mocha tests/admin-cause-gifts.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));
const gifts = await import("../src/lib/admin-cause-gifts.ts");
const ledger = await import("../src/lib/admin-causes-ledger.ts");

const zeros = {
  trees: 0,
  ocean: 0,
  animals: 0,
  education: 0,
  climate: 0,
};

function order(partial) {
  return {
    sessionId: partial.sessionId ?? "cs_order",
    kind: partial.kind ?? "marketplace_order",
    currency: partial.currency ?? "gbp",
    fulfilledAt: partial.fulfilledAt ?? "2026-12-17T12:00:00.000Z",
    fulfilledBy: partial.fulfilledBy ?? "webhook",
    customerEmail: partial.customerEmail ?? "ada@forest.co",
    causeGifts: partial.causeGifts ?? zeros,
    causeSelection: partial.causeSelection ?? zeros,
    lineItems: partial.lineItems ?? [],
  };
}

describe("Admin cause gifts from checkout and donations", () => {
  it("uses exact gift pounds, including a £5 animals gift that is not £6", () => {
    const rows = gifts.contributionsFromOrdersAndSessions(
      [
        order({
          sessionId: "cs_animals",
          causeGifts: { ...zeros, animals: 5 },
          causeSelection: { ...zeros, animals: 1 },
          lineItems: [
            { name: "Soap", amountCents: 1200 },
            { name: "Impact: Animals", amountCents: 500 },
          ],
        }),
      ],
      []
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].causeId, "animals");
    assert.equal(rows[0].amount, 5);
    assert.equal(rows[0].units, 1);
    const totals = ledger.summarizeAdminCauseTotals(rows);
    assert.equal(totals.find((cause) => cause.id === "animals").amount, 5);
    assert.equal(totals.find((cause) => cause.id === "animals").units, 1);
  });

  it("counts cause donations and does not drop them the way sales totals do", () => {
    const created = Math.floor(Date.parse("2026-12-17T12:00:00.000Z") / 1000);
    const rows = gifts.contributionsFromOrdersAndSessions(
      [],
      [
        {
          id: "cs_donate",
          mode: "payment",
          currency: "gbp",
          created,
          payment_status: "paid",
          customer_email: "ada@forest.co",
          metadata: {
            kind: "cause_donation",
            causeGifts: JSON.stringify({ ...zeros, ocean: 10 }),
            causeSelection: JSON.stringify({ ...zeros, ocean: 2 }),
          },
        },
      ]
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].source, "donate");
    assert.equal(rows[0].causeId, "ocean");
    assert.equal(rows[0].amount, 10);
    assert.equal(rows[0].units, 2);
  });

  it("falls back to illustrative units times price, then to GBP cause line items", () => {
    const selectionOnly = gifts.contributionsFromOrdersAndSessions(
      [
        order({
          sessionId: "cs_legacy",
          causeGifts: zeros,
          causeSelection: { ...zeros, trees: 3 },
        }),
      ],
      []
    );
    assert.deepEqual(
      selectionOnly.map((row) => [row.causeId, row.units, row.amount]),
      [["trees", 3, 15]]
    );

    const fromLines = gifts.contributionsFromOrdersAndSessions(
      [
        order({
          sessionId: "cs_lines",
          causeGifts: undefined,
          causeSelection: undefined,
          lineItems: [
            { name: "Bottle", amountCents: 800 },
            { name: "Support: Education", amountCents: 300 },
            { name: "Impact: Climate", amountCents: 900 },
          ],
        }),
      ],
      []
    );
    assert.deepEqual(
      fromLines
        .map((row) => [row.causeId, row.units, row.amount])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      [
        ["climate", 3, 9],
        ["education", 1, 3],
      ]
    );
  });

  it("ignores non-GBP line items, unpaid sessions, memberships, and demo shop impact", () => {
    const rows = gifts.contributionsFromOrdersAndSessions(
      [
        order({
          sessionId: "cs_eur",
          currency: "eur",
          causeGifts: undefined,
          causeSelection: undefined,
          lineItems: [{ name: "Impact: Ocean", amountCents: 10000 }],
        }),
        order({
          sessionId: "cs_demo",
          fulfilledBy: "demo",
          causeGifts: { ...zeros, trees: 5 },
          causeSelection: { ...zeros, trees: 1 },
        }),
        {
          id: "demo-green-grove",
          causeId: "trees",
          unitsSupported: 120,
          label: "Trees funded via sales",
        },
        order({
          sessionId: "cs_member",
          kind: "impact_member",
          causeGifts: { ...zeros, trees: 25 },
        }),
      ],
      [
        {
          id: "cs_unpaid",
          mode: "payment",
          currency: "gbp",
          created: 1_700_000_000,
          payment_status: "unpaid",
          metadata: {
            kind: "cause_donation",
            causeGifts: JSON.stringify({ ...zeros, trees: 25 }),
          },
        },
        {
          id: "cs_member_session",
          mode: "subscription",
          currency: "gbp",
          created: 1_700_000_000,
          payment_status: "paid",
          metadata: {
            kind: "impact_member",
            causeGifts: JSON.stringify({ ...zeros, trees: 25 }),
          },
        },
      ]
    );
    assert.deepEqual(
      rows.map((row) => [row.id, row.amount]),
      [["cs_demo:trees", 5]]
    );
  });

  it("keeps metadata gifts on a non-GBP session and prefers the saved order over Stripe", () => {
    const rows = gifts.contributionsFromOrdersAndSessions(
      [
        order({
          sessionId: "cs_both",
          currency: "eur",
          causeGifts: { ...zeros, trees: 20 },
          causeSelection: { ...zeros, trees: 4 },
          lineItems: [{ name: "Impact: Ocean", amountCents: 99999 }],
        }),
      ],
      [
        {
          id: "cs_both",
          mode: "payment",
          currency: "gbp",
          created: Math.floor(Date.parse("2026-12-17T12:00:00.000Z") / 1000),
          payment_status: "paid",
          metadata: {
            kind: "marketplace_order",
            causeGifts: JSON.stringify({ ...zeros, trees: 1 }),
          },
        },
      ]
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].amount, 20);
    assert.equal(rows[0].units, 4);
  });

  it("merges the device ledger without counting the same gift twice", () => {
    const createdAt = "2026-12-17T12:00:00.000Z";
    const checkout = gifts.contributionsFromOrdersAndSessions(
      [
        order({
          sessionId: "cs_live",
          customerEmail: "Ada@Forest.co",
          causeGifts: { ...zeros, trees: 7 },
          causeSelection: { ...zeros, trees: 1 },
          fulfilledAt: createdAt,
        }),
      ],
      []
    );
    const ledgerRows = [
      {
        id: "local-trees",
        causeId: "trees",
        causeName: "Trees",
        units: 1,
        amount: 5,
        createdAt,
        source: "checkout",
        status: "recorded",
        batchId: "local",
        userEmail: "ada@forest.co",
      },
      {
        id: "local-demo",
        causeId: "ocean",
        causeName: "Ocean",
        units: 1,
        amount: 4,
        createdAt,
        source: "checkout",
        status: "recorded",
        batchId: "demo",
        userEmail: "ada@forest.co",
      },
      {
        id: "other-person",
        causeId: "trees",
        causeName: "Trees",
        units: 1,
        amount: 5,
        createdAt,
        source: "donate",
        status: "recorded",
        batchId: "other",
        userEmail: "guest@forest.co",
      },
    ];
    const merged = gifts.mergeAdminCauseContributions(ledgerRows, checkout);
    const totals = ledger.summarizeAdminCauseTotals(merged);
    assert.equal(totals.find((cause) => cause.id === "trees").units, 2);
    assert.equal(totals.find((cause) => cause.id === "trees").amount, 12);
    assert.equal(totals.find((cause) => cause.id === "ocean").amount, 4);
  });

  it("parses an admin causes payload and stays empty when there are no gifts", () => {
    assert.deepEqual(gifts.parseAdminCauseContributionsPayload(null), []);
    assert.deepEqual(
      gifts.parseAdminCauseContributionsPayload({ contributions: [] }),
      []
    );
    const parsed = gifts.parseAdminCauseContributionsPayload({
      contributions: [
        {
          causeId: "Trees",
          amount: "£15.00",
          createdAt: "2026-12-01T00:00:00.000Z",
          source: "donate",
        },
      ],
    });
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].causeId, "trees");
    assert.equal(parsed[0].amount, 15);
    assert.equal(parsed[0].units, 3);
  });
});
