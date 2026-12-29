/**
 * Amazon affiliate click-throughs: one count per click, day totals only.
 * Run: npx mocha tests/amazon-click-counts.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { register } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("Amazon click counts", () => {
  let lib;
  let store;
  let clicksRoute;
  let adminRoute;
  let adminLib;
  let dayLib;
  let NextRequest;
  let dir;
  let file;

  before(async () => {
    register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));
    dir = mkdtempSync(join(tmpdir(), "amazon-clicks-"));
    file = join(dir, "amazon-clicks.json");
    process.env.AMAZON_CLICK_COUNTS_BACKEND = "file";
    process.env.AMAZON_CLICK_COUNTS_FILE = file;
    lib = await import("../src/lib/amazon-click-counts.ts");
    store = await import("../src/lib/amazon-click-counts-store.ts");
    clicksRoute = await import("../src/app/api/amazon-clicks/route.ts");
    adminRoute = await import("../src/app/api/admin/amazon-clicks/route.ts");
    adminLib = await import("../src/lib/admin.ts");
    dayLib = await import("../src/lib/visitor-counts.ts");
    ({ NextRequest } = await import("next/server"));
  });

  after(() => {
    delete process.env.AMAZON_CLICK_COUNTS_BACKEND;
    delete process.env.AMAZON_CLICK_COUNTS_FILE;
    rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(() => {
    store.resetAmazonClickMemoryForTests();
    rmSync(file, { force: true });
  });

  function post(headers = {}, body) {
    return clicksRoute.POST(
      new NextRequest("http://localhost/api/amazon-clicks", {
        method: "POST",
        headers: {
          origin: "http://localhost",
          "user-agent": "Mozilla/5.0",
          ...headers,
        },
        body,
      })
    );
  }

  it("counts every same-origin click and ignores bots, prefetch, and other sites", async () => {
    const first = await post(
      {},
      JSON.stringify({ email: "secret@example.com", product: "Soap" })
    );
    assert.equal(first.status, 200);
    assert.equal((await first.json()).counted, true);

    const second = await post();
    assert.equal((await second.json()).counted, true);

    const bot = await post({
      "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)",
    });
    assert.equal((await bot.json()).counted, false);

    const prefetch = await post({ purpose: "prefetch" });
    assert.equal(prefetch.status, 400);
    assert.equal((await prefetch.json()).counted, false);

    const foreign = await post({ origin: "https://evil.example" });
    assert.equal(foreign.status, 400);
    assert.equal((await foreign.json()).counted, false);

    const raw = readFileSync(file, "utf8");
    assert.doesNotMatch(raw, /secret@example.com|Soap|Mozilla|user-agent/i);
    const saved = JSON.parse(raw);
    const today = dayLib.visitorDayKey(new Date());
    assert.equal(saved.days[today], 2);
    assert.deepEqual(Object.keys(saved), ["days"]);
  });

  it("serves today and the last 7 days to admin, including zero", async () => {
    const today = dayLib.visitorDayKey(new Date());
    const yesterday = dayLib.shiftVisitorDay(today, -1);
    const older = dayLib.shiftVisitorDay(today, -8);
    await post();
    await store.recordAmazonClick(yesterday);
    await store.recordAmazonClick(older);

    const denied = await adminRoute.GET(
      new Request("http://localhost/api/admin/amazon-clicks")
    );
    assert.equal(denied.status, 403);

    const allowed = await adminRoute.GET(
      new Request("http://localhost/api/admin/amazon-clicks", {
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
      "Affiliate click-throughs only. Last 7 days includes today."
    );
    assert.equal(JSON.stringify(summary).includes("@"), false);

    const method = await clicksRoute.GET();
    assert.equal(method.status, 405);

    store.resetAmazonClickMemoryForTests();
    rmSync(file, { force: true });
    const empty = await adminRoute.GET(
      new Request("http://localhost/api/admin/amazon-clicks", {
        headers: { "x-admin-email": adminLib.ADMIN_EMAIL },
      })
    );
    const emptyBody = await empty.json();
    assert.equal(emptyBody.today, 0);
    assert.equal(emptyBody.last7Days, 0);
  });

  it("pings the click counter only for Amazon", async () => {
    const calls = [];
    const previousWindow = globalThis.window;
    const previousFetch = globalThis.fetch;
    globalThis.window = globalThis;
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), method: init?.method });
      return { ok: true };
    };
    try {
      lib.reportAmazonAffiliateClick("rei");
      lib.reportAmazonAffiliateClick("amazon");
      globalThis.fetch = () => {
        throw new Error("offline");
      };
      assert.doesNotThrow(() => lib.reportAmazonAffiliateClick("amazon"));
    } finally {
      if (previousWindow === undefined) delete globalThis.window;
      else globalThis.window = previousWindow;
      if (previousFetch === undefined) delete globalThis.fetch;
      else globalThis.fetch = previousFetch;
    }
    assert.deepEqual(calls, [
      { url: "/api/amazon-clicks", method: "POST" },
    ]);
  });

  it("source: outbound Amazon clicks report, rules block clients, overview shows both totals", () => {
    const outbound = readFileSync(
      join(root, "src/lib/affiliate-storage.ts"),
      "utf8"
    );
    assert.match(outbound, /reportAmazonAffiliateClick\(opts\.platformId\)/);

    const reporter = readFileSync(
      join(root, "src/lib/amazon-click-counts.ts"),
      "utf8"
    );
    assert.match(reporter, /platformId !== "amazon"/);
    assert.match(reporter, /\/api\/amazon-clicks/);

    const publicRoute = readFileSync(
      join(root, "src/app/api/amazon-clicks/route.ts"),
      "utf8"
    );
    assert.doesNotMatch(publicRoute, /request\.json\(/);
    assert.match(publicRoute, /recordAmazonClick\(today\)/);

    const admin = readFileSync(
      join(root, "src/app/api/admin/amazon-clicks/route.ts"),
      "utf8"
    );
    assert.match(admin, /isAdminUser/);
    assert.match(admin, /x-admin-email/);

    const rules = readFileSync(join(root, "firestore.rules"), "utf8");
    const block = rules.slice(rules.indexOf("match /amazonClickDaily/"));
    assert.match(block, /allow read, write: if false/);

    const privacy = readFileSync(
      join(root, "src/app/(marketing)/privacy/page.tsx"),
      "utf8"
    );
    assert.match(privacy, /Amazon click counts/);
    assert.match(privacy, /daily total only/);

    const overview = readFileSync(
      join(root, "src/components/admin/admin-overview-panel.tsx"),
      "utf8"
    );
    assert.match(overview, /Today's Amazon clicks/);
    assert.match(overview, /Last 7 days Amazon clicks/);
    assert.match(overview, /AMAZON_CLICK_COUNTS_NOTE/);
    assert.match(overview, /\/api\/admin\/amazon-clicks/);
    assert.match(overview, /Today's visitors/);
    assert.match(overview, /Recent activity/);
    assert.match(overview, /Total orders/);
    assert.match(overview, /Quick search/);
    assert.match(overview, /Trees funded/);
  });
});
