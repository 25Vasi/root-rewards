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
});
