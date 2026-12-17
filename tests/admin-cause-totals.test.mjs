/**
 * Overview cause totals keep the ledger amounts and add units per cause.
 * Run: npx mocha tests/admin-cause-totals.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));
const lib = await import("../src/lib/admin-causes-ledger.ts");

const row = (causeId, units, amount, createdAt = "2026-12-17T10:00:00.000Z") => ({
  id: `${causeId}-${units}`,
  causeId,
  causeName: causeId,
  units,
  amount,
  createdAt,
  source: "donate",
  status: "recorded",
  batchId: "batch",
});

describe("Admin cause totals", () => {
  it("sums trees funded and every cause gift, including zeros", () => {
    const totals = lib.summarizeAdminCauseTotals([
      row("trees", 10, 50, "2020-01-01T00:00:00.000Z"),
      row("trees", 2, 10),
      row("ocean", 4, 16),
      row("animals", 0, 0),
      row("climate", 1.9, 3.25),
      row("nope", 9, 99),
      null,
    ]);
    assert.deepEqual(
      totals.map((cause) => [cause.id, cause.units, cause.amount]),
      [
        ["trees", 12, 60],
        ["ocean", 4, 16],
        ["animals", 0, 0],
        ["education", 0, 0],
        ["climate", 1, 3.25],
      ]
    );
    assert.equal(lib.ADMIN_CAUSES_HREF, "/admin?tab=causes");
  });

  it("is zero for an empty ledger", () => {
    assert.deepEqual(
      lib.summarizeAdminCauseTotals([]).map((cause) => cause.amount),
      [0, 0, 0, 0, 0]
    );
    assert.deepEqual(
      lib.summarizeAdminCauseTotals(null).map((cause) => cause.units),
      [0, 0, 0, 0, 0]
    );
  });

  it("reads gift pounds from cost, amountCents, or a £ string, and skips demo shop counters", () => {
    const totals = lib.summarizeAdminCauseTotals([
      {
        causeId: "ocean",
        units: 0,
        cost: 16,
        createdAt: "2026-12-17T10:00:00.000Z",
      },
      {
        causeId: "education",
        amountCents: 300,
        createdAt: "2026-12-17T10:00:00.000Z",
      },
      {
        causeId: "climate",
        units: 3,
        amount: "£9.00",
        createdAt: "2026-12-17T10:00:00.000Z",
      },
      {
        causeId: "animals",
        units: 2,
        amount: 0,
        createdAt: "2026-12-17T10:00:00.000Z",
      },
      {
        causeId: "trees",
        unitsSupported: 120,
        label: "Trees funded via sales",
      },
    ]);
    assert.deepEqual(
      totals.map((cause) => [cause.id, cause.units, cause.amount]),
      [
        ["trees", 0, 0],
        ["ocean", 4, 16],
        ["animals", 2, 12],
        ["education", 1, 3],
        ["climate", 3, 9],
      ]
    );
  });

  it("keeps older gifts in the all-time total and out of this month", () => {
    const now = new Date("2026-12-17T12:00:00.000Z");
    const rows = [
      row("trees", 4, 20, "2020-01-01T00:00:00.000Z"),
      row("ocean", 2, 10, "2026-12-17T09:00:00.000Z"),
    ];
    const totals = lib.summarizeAdminCauseTotals(rows);
    assert.equal(totals.find((cause) => cause.id === "trees").units, 4);
    assert.equal(totals.find((cause) => cause.id === "trees").amount, 20);
    assert.equal(lib.sumCauseAmountsInMonth(rows, now), 10);
    assert.equal(
      lib.sumCauseAmountsInMonth(rows, new Date("2020-01-15T00:00:00.000Z")),
      20
    );
  });

  it("records the exact gift amount rather than units times the catalogue price", () => {
    const previousWindow = globalThis.window;
    const previousStorage = globalThis.localStorage;
    const store = new Map();
    globalThis.window = {
      dispatchEvent() {},
      addEventListener() {},
      removeEventListener() {},
    };
    globalThis.localStorage = {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => {
        store.set(key, String(value));
      },
      removeItem: (key) => {
        store.delete(key);
      },
    };
    try {
      const selection = {
        trees: 0,
        ocean: 0,
        animals: 1,
        education: 0,
        climate: 0,
      };
      const gifts = {
        trees: 0,
        ocean: 0,
        animals: 5,
        education: 0,
        climate: 0,
      };
      const created = lib.recordAdminCauseContribution(selection, {
        source: "donate",
        gifts,
        createdAt: "2026-12-17T12:00:00.000Z",
      });
      assert.equal(created.length, 1);
      assert.equal(created[0].causeId, "animals");
      assert.equal(created[0].units, 1);
      assert.equal(created[0].amount, 5);

      const priced = lib.recordAdminCauseContribution(
        { trees: 2, ocean: 0, animals: 0, education: 0, climate: 0 },
        { source: "checkout", createdAt: "2026-12-17T12:00:00.000Z" }
      );
      assert.equal(priced[0].amount, 10);
      assert.deepEqual(
        lib.recordAdminCauseContribution(
          { trees: 0, ocean: 0, animals: 0, education: 0, climate: 0 },
          { source: "checkout" }
        ),
        []
      );
    } finally {
      globalThis.window = previousWindow;
      globalThis.localStorage = previousStorage;
    }
  });
});
