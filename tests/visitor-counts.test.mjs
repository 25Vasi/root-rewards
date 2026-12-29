/**
 * Daily visitor totals: London day keys, one browser per day, no personal data.
 * Run: npx mocha tests/visitor-counts.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("visitor counts", () => {
  let lib;
  let store;
  let visitorsRoute;
  let adminRoute;
  let adminLib;
  let NextRequest;
  let dir;
  let file;

  before(async () => {
    register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));
    dir = mkdtempSync(join(tmpdir(), "visitor-counts-"));
    file = join(dir, "visitor-daily.json");
    process.env.VISITOR_COUNTS_BACKEND = "file";
    process.env.VISITOR_COUNTS_FILE = file;
    lib = await import("../src/lib/visitor-counts.ts");
    store = await import("../src/lib/visitor-counts-store.ts");
    visitorsRoute = await import("../src/app/api/visitors/route.ts");
    adminRoute = await import("../src/app/api/admin/visitors/route.ts");
    adminLib = await import("../src/lib/admin.ts");
    ({ NextRequest } = await import("next/server"));
  });

  after(() => {
    delete process.env.VISITOR_COUNTS_BACKEND;
    delete process.env.VISITOR_COUNTS_FILE;
    rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(() => {
    store.resetVisitorCountMemoryForTests();
    rmSync(file, { force: true });
  });

  function post(headers = {}) {
    return visitorsRoute.POST(
      new NextRequest("http://localhost/api/visitors", {
        method: "POST",
        headers: { "user-agent": "Mozilla/5.0", ...headers },
      })
    );
  }

  it("uses the London calendar day, including British Summer Time", () => {
    assert.equal(
      lib.visitorDayKey(new Date("2026-12-17T00:30:00.000Z")),
      "2026-12-17"
    );
    assert.equal(
      lib.visitorDayKey(new Date("2026-07-17T23:30:00.000Z")),
      "2026-07-18"
    );
    assert.equal(lib.shiftVisitorDay("2024-03-01", -1), "2024-02-29");
    assert.equal(lib.shiftVisitorDay("2026-03-01", -1), "2026-02-28");
    assert.equal(lib.isVisitorDayKey("2026-02-31"), false);
    assert.equal(lib.isVisitorDayKey("2026-12-17"), true);
  });

  it("sums today and the previous 6 days and ignores older totals", () => {
    const today = "2026-12-17";
    const byDay = {
      [today]: 2,
      "2026-12-16": 3,
      "2026-12-11": 1,
      "2026-12-09": 9,
      "not-a-day": 4,
    };
    assert.deepEqual(lib.summarizeVisitorCounts(byDay, today), {
      today: 2,
      last7Days: 6,
    });
    assert.equal(lib.formatVisitorCount(0), "0");
    assert.equal(lib.formatVisitorCount(1200), "1,200");
  });

  it("counts a browser once per day and skips bots, prefetch, and repeats", () => {
    const today = "2026-12-17";
    assert.deepEqual(
      lib.visitorVisitPlan({
        cookieDay: null,
        today,
        userAgent: "Mozilla/5.0",
        prefetch: false,
      }),
      { count: true, setCookie: true }
    );
    assert.deepEqual(
      lib.visitorVisitPlan({
        cookieDay: today,
        today,
        userAgent: "Mozilla/5.0",
        prefetch: false,
      }),
      { count: false, setCookie: false }
    );
    assert.deepEqual(
      lib.visitorVisitPlan({
        cookieDay: null,
        today,
        userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1)",
        prefetch: false,
      }),
      { count: false, setCookie: true }
    );
    assert.deepEqual(
      lib.visitorVisitPlan({
        cookieDay: null,
        today,
        userAgent: "Mozilla/5.0",
        prefetch: true,
      }),
      { count: false, setCookie: false }
    );
    assert.equal(
      lib.readVisitorCookieValue("theme=dark; rr_vd=2026-12-17"),
      "2026-12-17"
    );
    assert.equal(lib.visitorCookieSecure({
      forwardedProto: "https",
      requestProtocol: "http:",
      nodeEnv: "development",
    }), false);
    assert.equal(lib.visitorCookieSecure({
      forwardedProto: "https",
      requestProtocol: "http:",
      nodeEnv: "production",
    }), true);
  });

  it("stores only daily totals on the server file and serves them to admin", async () => {
    const today = lib.visitorDayKey(new Date());
    const yesterday = lib.shiftVisitorDay(today, -1);
    const older = lib.shiftVisitorDay(today, -8);

    const first = await post();
    assert.equal(first.status, 200);
    const firstBody = await first.json();
    assert.equal(firstBody.counted, true);
    const setCookie = first.headers.get("set-cookie") ?? "";
    assert.match(setCookie, new RegExp(`rr_vd=${today}`));
    assert.doesNotMatch(setCookie, /HttpOnly/i);

    const repeat = await post({ cookie: setCookie.split(";")[0] });
    const repeatBody = await repeat.json();
    assert.equal(repeatBody.counted, false);

    const bot = await post({
      "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)",
    });
    assert.equal((await bot.json()).counted, false);

    const prefetch = await post({ purpose: "prefetch" });
    assert.equal((await prefetch.json()).counted, false);
    assert.equal(prefetch.headers.get("set-cookie"), null);

    await store.recordVisitorDay(yesterday);
    await store.recordVisitorDay(older);

    const raw = readFileSync(file, "utf8");
    assert.doesNotMatch(raw, /Mozilla|userAgent|email|@|ip\b/i);
    const saved = JSON.parse(raw);
    assert.equal(saved.days[today], 1);
    assert.equal(saved.days[yesterday], 1);
    assert.equal(Object.keys(saved).length, 1);

    const denied = await adminRoute.GET(
      new Request("http://localhost/api/admin/visitors")
    );
    assert.equal(denied.status, 403);

    const wrong = await adminRoute.GET(
      new Request("http://localhost/api/admin/visitors", {
        headers: { "x-admin-email": "someone@example.com" },
      })
    );
    assert.equal(wrong.status, 403);

    const allowed = await adminRoute.GET(
      new Request("http://localhost/api/admin/visitors", {
        headers: { "x-admin-email": adminLib.ADMIN_EMAIL.toUpperCase() },
      })
    );
    assert.equal(allowed.status, 200);
    const summary = await allowed.json();
    assert.equal(summary.today, 1);
    assert.equal(summary.last7Days, 2);
    assert.equal(summary.timeZone, "Europe/London");
    assert.equal(summary.storage, "file");
    assert.equal(
      summary.note,
      "Unique browsers per London day. Last 7 days includes today. Full analytics later."
    );
    assert.equal(JSON.stringify(summary).includes("@"), false);

    const method = await visitorsRoute.GET();
    assert.equal(method.status, 405);
  });

  it("source: public shell tracks, admin gate stays, rules block client writes", () => {
    const shell = readFileSync(
      join(root, "src/components/layout/marketing-shell.tsx"),
      "utf8"
    );
    assert.match(shell, /VisitorTracker/);

    const dashboard = readFileSync(
      join(root, "src/app/(dashboard)/layout.tsx"),
      "utf8"
    );
    assert.doesNotMatch(dashboard, /VisitorTracker/);

    const adminPage = readFileSync(join(root, "src/app/admin/page.tsx"), "utf8");
    assert.match(adminPage, /isAdminUser/);
    assert.match(adminPage, /Access Denied/);
    assert.doesNotMatch(adminPage, /VisitorTracker/);

    const publicRoute = readFileSync(
      join(root, "src/app/api/visitors/route.ts"),
      "utf8"
    );
    assert.doesNotMatch(publicRoute, /request\.json\(/);
    assert.match(publicRoute, /recordVisitorDay\(today\)/);

    const adminVisitors = readFileSync(
      join(root, "src/app/api/admin/visitors/route.ts"),
      "utf8"
    );
    assert.match(adminVisitors, /isAdminUser/);
    assert.match(adminVisitors, /x-admin-email/);

    const rules = readFileSync(join(root, "firestore.rules"), "utf8");
    assert.match(rules, /match \/visitorDaily\/\{dayId\}/);
    const visitorBlock = rules.slice(rules.indexOf("match /visitorDaily/"));
    assert.match(visitorBlock, /allow read, write: if false/);

    const privacy = readFileSync(
      join(root, "src/app/(marketing)/privacy/page.tsx"),
      "utf8"
    );
    assert.match(privacy, /Visitor counts/);
    assert.match(privacy, /daily total/);
  });
});
