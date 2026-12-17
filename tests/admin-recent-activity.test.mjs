/**
 * Admin overview recent activity: newest 5 sign-ups, applications, products.
 * Run: npx mocha tests/admin-recent-activity.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

const lib = await import("../src/lib/admin-recent-activity.ts");

describe("admin recent activity", () => {
  it("keeps the newest five and skips demo shops and application-copied products", () => {
    const events = lib.buildAdminRecentActivity({
      signups: [
        { id: "u1", label: "Ada", at: "2026-12-17T10:00:00.000Z" },
        { id: "u2", label: "", at: "2026-12-10T10:00:00.000Z" },
        { id: "bad", label: "Skip", at: "not-a-date" },
      ],
      shops: [
        {
          uid: "demo-grove",
          shopName: "Demo",
          appliedAt: "2026-12-17T12:00:00.000Z",
          products: [
            {
              id: "demo-p",
              name: "Demo tee",
              createdAt: "2026-12-17T11:00:00.000Z",
            },
          ],
        },
        {
          uid: "bramble",
          shopName: "Bramble",
          appliedAt: "2026-12-16T09:00:00.000Z",
          products: [
            {
              id: "listing-1",
              name: "Jar",
              createdAt: "2026-12-16T09:00:00.000Z",
            },
            {
              id: "listing-2",
              name: "Soap",
              createdAt: "2026-12-15T09:00:00.000Z",
            },
          ],
        },
        {
          uid: "oak",
          shopName: "Oak",
          appliedAt: "2026-12-14T09:00:00.000Z",
          products: [
            {
              id: "listing-2",
              name: "Soap duplicate",
              createdAt: "2026-12-15T09:00:00.000Z",
            },
            {
              id: "listing-3",
              name: "Oil",
              createdAt: "2026-12-13T09:00:00.000Z",
            },
          ],
        },
        {
          uid: "fern",
          shopName: "Fern",
          products: [
            {
              id: "listing-4",
              name: "Fern pot",
              createdAt: "2026-12-12T09:00:00.000Z",
            },
          ],
        },
      ],
    });

    assert.equal(events.length, 5);
    assert.deepEqual(
      events.map((event) => event.label),
      [
        "New sign-up · Ada",
        "Seller application · Bramble",
        "New product · Soap",
        "Seller application · Oak",
        "New product · Oil",
      ]
    );
    assert.equal(events[0].kind, "signup");
    assert.equal(events[0].shopUid, null);
    assert.equal(events[1].shopUid, "bramble");
    assert.equal(events[2].kind, "product");
    assert.equal(lib.buildAdminRecentActivity({ shops: [] }).length, 0);
  });

  it("labels sign-ups without exposing the email address", () => {
    const rows = lib.signupsFromUserRecords([
      {
        id: "uid-ada",
        createdAt: "2026-12-17T08:00:00.000Z",
        displayName: "Ada Forest",
        email: "ada@forest.co",
      },
      {
        id: "uid-no-name",
        createdAt: "2026-12-16T08:00:00.000Z",
        email: "jake@green.io",
      },
      {
        id: "uid-blank",
        createdAt: "2026-12-15T08:00:00.000Z",
      },
      {
        id: "uid-bad",
        createdAt: "",
        displayName: "Missing",
      },
    ]);
    assert.deepEqual(
      rows.map((row) => row.label),
      ["Ada Forest", "jake", "New account"]
    );
    assert.equal(JSON.stringify(rows).includes("@"), false);

    const parsed = lib.parseSignupResponse({
      signups: [{ id: "uid-ada", label: "Ada Forest", at: rows[0].at }],
    });
    assert.equal(parsed[0].label, "Ada Forest");
    assert.equal(lib.parseSignupResponse({ error: "Forbidden." }).length, 0);
  });
});
