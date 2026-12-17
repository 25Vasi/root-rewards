/**
 * Admin → Users filters.
 * Run: npx mocha tests/admin-user-filters.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

describe("admin user filters", function () {
  let users;

  before(async function () {
    users = await import("../src/lib/admin-user-filters.ts");
  });

  const roster = [
    {
      id: "u1",
      name: "Maya Chen",
      email: "maya@eco.co",
      role: "affiliate",
      status: "active",
    },
    {
      id: "u2",
      name: "Jake Rivera",
      email: "jake@green.io",
      role: "customer",
    },
    {
      id: "u4",
      name: "Sam Okonkwo",
      email: "sam@earth.org",
      role: "customer",
      status: "suspended",
    },
  ];

  it("treats a missing status as active and labels the badges", function () {
    assert.equal(users.adminUserAccountStatus({}), "active");
    assert.equal(users.adminUserAccountStatus({ status: "suspended" }), "suspended");
    assert.equal(users.adminUserAccountStatus({ status: "deactivated" }), "active");
    assert.deepEqual(users.adminUserStatusBadge("active"), {
      label: "Active",
      tone: "live",
    });
    assert.deepEqual(users.adminUserStatusBadge("suspended"), {
      label: "Suspended",
      tone: "paused",
    });
    assert.equal(users.adminUserRoleLabel("affiliate"), "Affiliate");
    assert.equal(users.adminUserRoleLabel("customer"), "Customer");
    assert.equal(users.adminUserRoleLabel("admin"), "Admin");
  });

  it("filters All, Active, and Suspended", function () {
    assert.equal(users.matchesAdminUserStatus("active", "all"), true);
    assert.equal(users.matchesAdminUserStatus("suspended", "suspended"), true);
    assert.equal(users.matchesAdminUserStatus("active", "suspended"), false);
    const suspended = users.filterAdminUsers(roster, "suspended", "");
    assert.deepEqual(
      suspended.map((row) => row.id),
      ["u4"]
    );
    const active = users.filterAdminUsers(roster, "active", "");
    assert.deepEqual(
      active.map((row) => row.id),
      ["u1", "u2"]
    );
  });

  it("searches name or email and ignores role", function () {
    assert.equal(
      users.matchesAdminUserSearch(
        { name: "Maya Chen", email: "maya@eco.co" },
        "  MAYA "
      ),
      true
    );
    assert.equal(
      users.matchesAdminUserSearch(
        { name: "Maya Chen", email: "maya@eco.co" },
        "ECO.CO"
      ),
      true
    );
    assert.equal(
      users.matchesAdminUserSearch(
        { name: "Maya Chen", email: "maya@eco.co" },
        "affiliate"
      ),
      false
    );
    assert.equal(
      users.matchesAdminUserSearch(
        { name: "Maya Chen", email: "maya@eco.co" },
        "   "
      ),
      true
    );
    const found = users.filterAdminUsers(roster, "all", "sam@earth");
    assert.deepEqual(
      found.map((row) => row.id),
      ["u4"]
    );
    assert.deepEqual(users.filterAdminUsers(roster, "active", "sam"), []);
  });

  it("counts statuses on the rows it is given", function () {
    assert.deepEqual(users.countAdminUserStatuses(roster), {
      all: 3,
      active: 2,
      suspended: 1,
    });
  });

  it("wires the Users page to search, status chips, and a phone list", function () {
    const panel = readFileSync(
      join(root, "src/components/admin/admin-users-panel.tsx"),
      "utf8"
    );
    const page = readFileSync(join(root, "src/app/admin/page.tsx"), "utf8");
    assert.match(page, /<AdminUsersPanel \/>/);
    assert.match(panel, /Search by name or email/);
    assert.match(panel, /label: "Active"/);
    assert.match(panel, /label: "Suspended"/);
    assert.match(panel, /AdminStatusBadge/);
    assert.match(panel, /lg:hidden/);
    assert.match(panel, /Total users/);
    assert.match(panel, /User tree total/);
    assert.match(panel, /\/api\/admin\/users/);
    assert.doesNotMatch(panel, /demo roster/);
  });
});
