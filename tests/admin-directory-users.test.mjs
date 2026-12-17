/**
 * Admin Users directory mapping from Firestore profiles.
 * Run: npx mocha tests/admin-directory-users.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

describe("admin directory users", function () {
  let lib;

  before(async function () {
    lib = await import("../src/lib/admin-directory-users.ts");
  });

  it("maps display name, email fallback, deactivated→suspended, and roles", function () {
    assert.equal(
      lib.adminDirectoryDisplayName({
        displayName: "Ada Forest",
        email: "ada@forest.co",
      }),
      "Ada Forest"
    );
    assert.equal(
      lib.adminDirectoryDisplayName({
        displayName: "  ",
        email: "solo@forest.co",
      }),
      "solo@forest.co"
    );
    assert.equal(lib.adminDirectoryRole("affiliate"), "affiliate");
    assert.equal(lib.adminDirectoryRole("seller"), "customer");
    assert.equal(lib.adminDirectoryStatus("deactivated"), "suspended");
    assert.equal(lib.adminDirectoryStatus("active"), "active");
    assert.equal(lib.adminDirectoryStatus(undefined), "active");
  });

  it("builds directory rows and skips invalid emails", function () {
    const rows = lib.directoryUsersFromRecords([
      {
        id: "uid-b",
        email: "bob@eco.co",
        displayName: null,
        role: "customer",
        accountStatus: "active",
        createdAt: "2026-03-15T12:00:00.000Z",
      },
      {
        id: "uid-a",
        email: "ada@forest.co",
        displayName: "Ada Forest",
        role: "admin",
        accountStatus: "deactivated",
        createdAt: "2026-01-10T12:00:00.000Z",
        orders: 3,
        treesPlanted: 12,
      },
      {
        id: "uid-bad",
        email: "not-an-email",
        displayName: "Nope",
      },
      {
        id: "uid-dup",
        email: "ADA@forest.co",
        displayName: "Dup",
      },
    ]);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].email, "ada@forest.co");
    assert.equal(rows[0].name, "Ada Forest");
    assert.equal(rows[0].status, "suspended");
    assert.equal(rows[0].role, "admin");
    assert.equal(rows[0].orders, 3);
    assert.equal(rows[0].treesPlanted, 12);
    assert.equal(rows[1].name, "bob@eco.co");
    assert.equal(rows[1].status, "active");
    assert.match(rows[0].joined, /2026/);
  });

  it("parses API directory responses", function () {
    const rows = lib.parseAdminDirectoryUsersResponse({
      users: [
        {
          id: "u1",
          name: "Ada Forest",
          email: "ada@forest.co",
          role: "customer",
          joined: "Jan 10, 2026",
          orders: 0,
          treesPlanted: 0,
          status: "active",
        },
        { id: "bad", name: "X", email: "nope" },
      ],
    });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].name, "Ada Forest");
    assert.equal(rows[0].joined, "Jan 10, 2026");
  });

  it("wires Users panel to live API and empty state", function () {
    const panel = readFileSync(
      join(root, "src/components/admin/admin-users-panel.tsx"),
      "utf8"
    );
    const route = readFileSync(
      join(root, "src/app/api/admin/users/route.ts"),
      "utf8"
    );
    const page = readFileSync(join(root, "src/app/admin/page.tsx"), "utf8");
    assert.match(panel, /\/api\/admin\/users/);
    assert.match(panel, /parseAdminDirectoryUsersResponse/);
    assert.match(panel, /No users yet\./);
    assert.match(panel, /Search by name or email/);
    assert.doesNotMatch(panel, /demo roster/);
    assert.match(route, /listAdminDirectoryUsers/);
    assert.match(route, /searchAdminUsersByEmail/);
    assert.match(page, /<AdminUsersPanel \/>/);
    assert.doesNotMatch(page, /INITIAL_USERS/);
    assert.doesNotMatch(page, /Maya Chen/);
  });
});
