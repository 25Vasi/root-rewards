/**
 * Transactional emails: rendering, recipients, dedupe and trigger wiring.
 * Imports the real src/lib/email modules (Node ≥ 22.18 type stripping).
 *
 * Run: npm run test:emails
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");

const APP_URL = "https://www.forestbuddies.com";
const ADMIN = "cvasi.crisan@gmail.com";
const XSS = `<script>alert("x")</script>`;

let seller;
let templates;
let adminReview;
let messages;
let kinds;

/** Capture `[email:demo]` sends (demo mode = no RESEND_API_KEY). */
async function captureSends(fn) {
  const sent = [];
  const original = console.info;
  console.info = (...args) => {
    if (args[0] === "[email:demo]") sent.push(args[1]);
  };
  try {
    const result = await fn();
    return { result, sent };
  } finally {
    console.info = original;
  }
}

function assertBranded(email) {
  assert.ok(email.subject.trim().length > 0, "subject");
  assert.match(email.html, /^<!DOCTYPE html>/);
  assert.match(email.html, /#1b4332/, "forest green brand colour");
  assert.match(email.html, /Forest Buddies/);
  assert.ok(email.text.trim().length > 40, "plain-text fallback present");
  assert.doesNotMatch(email.text, /<[a-z][^>]*>/i, "plain text has no HTML tags");
  assert.doesNotMatch(email.html, /href="\/(?!\/)/, "no relative hrefs");
  assert.doesNotMatch(email.html, /localhost/);
  assert.doesNotMatch(email.text, /localhost/);
}

describe("transactional emails", function () {
  before(async function () {
    process.env.NEXT_PUBLIC_APP_URL = APP_URL;
    delete process.env.RESEND_API_KEY;
    delete process.env.ADMIN_NOTIFICATION_EMAIL;
    delete process.env.VERCEL_ENV;
    seller = await import("@/lib/email/seller-templates");
    templates = await import("@/lib/email/templates");
    adminReview = await import("@/lib/email/admin-review");
    messages = await import("@/lib/email/messages");
    kinds = await import("@/lib/email/kinds");
  });

  describe("shared layout", function () {
    it("escapes quotes and angle brackets", async function () {
      const { escapeHtml, headerSafe } = await import("@/lib/email/layout");
      assert.equal(
        escapeHtml(`<a href="x">'&`),
        "&lt;a href=&quot;x&quot;&gt;&#39;&amp;"
      );
      assert.equal(headerSafe("Shop\r\nBcc: evil@x.com"), "Shop Bcc: evil@x.com");
    });
  });

  describe("welcome", function () {
    it("renders branded HTML + text with absolute URLs", function () {
      const email = templates.welcomeEmailHtml({ name: "Ana" });
      assertBranded(email);
      assert.equal(email.subject, kinds.WELCOME_EMAIL_SUBJECT);
      assert.ok(email.html.includes(`${APP_URL}/marketplace`));
      const hostile = templates.welcomeEmailHtml({ name: XSS });
      assert.ok(!hostile.html.includes(XSS));
    });

    it("keeps the once-only signup guards in place", function () {
      const route = read("src/app/api/email/welcome/route.ts");
      assert.match(route, /verifyFirebaseIdToken/);
      assert.match(route, /isAdminUser\(to\)/);
      assert.match(route, /getWelcomeEmailDedupeStatus/);
      assert.match(route, /markWelcomeEmailSentDurable/);
      const auth = read("src/contexts/auth-context.tsx");
      assert.match(auth, /isNewUser/);
    });
  });

  describe("seller application received", function () {
    it("confirms shop name, next steps and review timing", function () {
      const email = seller.sellerApplicationReceivedEmailHtml({
        name: "Ana",
        shopName: "Moss & Fern",
        sellerType: "individual",
        servicesOffered: "Candles, workshops",
        appliedAt: "2026-12-10T10:00:00.000Z",
      });
      assertBranded(email);
      assert.equal(email.subject, kinds.SELLER_APPLICATION_SUBJECT);
      assert.ok(!kinds.isWelcomeEmailSubject(email.subject));
      assert.ok(email.html.includes("Moss &amp; Fern"));
      assert.ok(email.text.includes("Moss & Fern"));
      assert.match(email.text, /1–3 business days/);
      assert.match(email.text, /What happens next/);
      assert.match(email.text, /We've received your seller application/);
      assert.match(email.text, /Individual \/ self-employed/);
      assert.match(email.text, /10 December 2026/);
      assert.ok(email.html.includes(`${APP_URL}/seller`));
    });

    it("escapes user input", function () {
      const email = seller.sellerApplicationReceivedEmailHtml({
        name: XSS,
        shopName: XSS,
        sellerType: "business",
        servicesOffered: XSS,
      });
      assert.ok(!email.html.includes("<script>"));
      assert.ok(email.html.includes("&lt;script&gt;"));
    });
  });

  describe("seller approved", function () {
    it("gives concrete Seller Hub + first listing links", function () {
      const email = seller.sellerApprovedEmailHtml({ shopName: "Moss & Fern" });
      assertBranded(email);
      assert.equal(email.subject, kinds.SELLER_APPROVED_SUBJECT);
      assert.ok(email.html.includes(`href="${APP_URL}/seller"`));
      assert.ok(email.html.includes(`href="${APP_URL}/seller?add=product"`));
      assert.ok(email.text.includes(`${APP_URL}/seller?add=product`));
      assert.match(email.text, /Add your first listing/);
      assert.match(email.text, /your seller application for .+ has been approved/i);
      assert.match(email.text, /You can now create your shop and list products/);
      assert.ok(!kinds.isWelcomeEmailSubject(email.subject));
    });
  });

  describe("listing live", function () {
    const base = {
      name: "Moss & Fern",
      productName: "Beeswax wraps",
      shopName: "Moss & Fern",
      productUrl: `${APP_URL}/shop/moss-fern/listing-1`,
      sellerHubUrl: `${APP_URL}/seller`,
      price: 12.5,
    };

    it("links to the listing page and embeds an https image", function () {
      const email = seller.productLiveEmailHtml({
        ...base,
        listingType: "product",
        imageUrl: "https://cdn.example.com/wrap.jpg",
      });
      assertBranded(email);
      assert.equal(email.subject, "Your product is now live — Forest Buddies");
      assert.ok(email.html.includes(`href="${base.productUrl}"`));
      assert.ok(email.text.includes(base.productUrl));
      assert.ok(email.html.includes('src="https://cdn.example.com/wrap.jpg"'));
      assert.match(email.text, /£12\.50/);
    });

    it("never embeds data: URLs", function () {
      const email = seller.productLiveEmailHtml({
        ...base,
        imageUrl: "data:image/jpeg;base64,AAAA",
      });
      assert.ok(!email.html.includes("data:image"));
    });

    it("uses product / service / hire wording", function () {
      const service = seller.productLiveEmailHtml({ ...base, listingType: "service" });
      assert.equal(service.subject, "Your service is now live — Forest Buddies");
      assert.match(service.text, /booking requests/);
      const hire = seller.productLiveEmailHtml({ ...base, listingType: "rental" });
      assert.equal(hire.subject, "Your hire listing is now live — Forest Buddies");
      assert.match(hire.text, /hire requests/);
      const product = seller.productLiveEmailHtml({ ...base, listingType: "product" });
      assert.match(product.text, /buy it from your shop page/);
      for (const email of [service, hire, product]) {
        assert.ok(!kinds.isWelcomeEmailSubject(email.subject));
      }
    });

    it("builds /shop/{slug}/{listingId} in the approve route", function () {
      const route = read("src/app/api/shop-applications/route.ts");
      assert.match(route, /buildProductLiveListingUrl\(\s*appUrl,\s*shopSlug,\s*save\.listing\.id/);
      assert.match(route, /listingType: save\.listing\.listingType/);
      assert.match(route, /imageUrl: save\.listing\.imageUrl/);
    });
  });

  describe("admin review notifications", function () {
    it("defaults the recipient to the admin inbox", function () {
      assert.equal(adminReview.resolveAdminNotificationRecipient(), ADMIN);
      process.env.ADMIN_NOTIFICATION_EMAIL = "Ops@ForestBuddies.com";
      assert.equal(
        adminReview.resolveAdminNotificationRecipient(),
        "ops@forestbuddies.com"
      );
      delete process.env.ADMIN_NOTIFICATION_EMAIL;
    });

    it("links to Admin → Sellers for the shop", function () {
      assert.equal(
        adminReview.adminSellersReviewUrl(`${APP_URL}/`, "Uid 1"),
        `${APP_URL}/admin?tab=sellers&shop=Uid+1`
      );
      const page = read("src/app/admin/page.tsx");
      assert.match(page, /params\.get\("tab"\) !== "sellers"/);
    });

    it("renders application details", function () {
      const email = seller.adminSellerApplicationReviewEmailHtml({
        applicationId: "uid-1",
        shopName: "Moss & Fern",
        applicantName: XSS,
        applicantEmail: "ana@example.com",
        sellerType: "business",
        companyName: "Ana Ltd",
        servicesOffered: "Candles",
        appliedAt: "2026-12-10T10:00:00.000Z",
        reviewUrl: `${APP_URL}/admin?tab=sellers&shop=uid-1`,
      });
      assert.ok(!email.html.includes("<script>"));
      assert.ok(email.html.includes("&lt;script&gt;"));
      assert.match(email.text, /ana@example\.com/);
      assert.match(email.text, /Ana Ltd/);
      assert.ok(email.html.includes(`href="${APP_URL}/admin?tab=sellers&amp;shop=uid-1"`));
      assert.doesNotMatch(email.subject, /[\r\n]/);
    });

    it("renders listing details with type wording", function () {
      const email = seller.adminListingReviewEmailHtml({
        applicationId: "uid-1",
        shopName: "Moss & Fern",
        sellerEmail: "ana@example.com",
        listingId: "listing-1",
        listingName: "Pottery class",
        listingType: "service",
        category: "Workshops",
        price: 40,
        reviewUrl: `${APP_URL}/admin?tab=sellers&shop=uid-1`,
      });
      assertBranded(email);
      assert.match(email.subject, /^New service to review: Pottery class \(Moss & Fern\)/);
      assert.match(email.text, /Photo: Missing/);
      assert.match(email.text, /£40/);
    });

    it("dedupes: only fresh applications and brand-new pending listings", function () {
      const { shouldNotifyAdminOfApplication: app, shouldNotifyAdminOfListing: listing } =
        adminReview;
      assert.equal(app({ existed: false, status: "pending" }), true);
      assert.equal(app({ existed: true, status: "pending" }), false);
      assert.equal(app({ existed: false, status: "approved" }), false);
      assert.equal(listing({ priorExists: false, status: "pending" }), true);
      assert.equal(listing({ priorExists: true, status: "pending" }), false);
      assert.equal(listing({ priorExists: true, status: "approved" }), false);
      assert.equal(listing({ priorExists: false, status: "approved" }), false);
    });

    it("sends application alerts to admin only, once per application", async function () {
      const input = {
        applicationId: "dedupe-app",
        shopName: "Moss & Fern",
        applicantEmail: "applicant@example.com",
        appliedAt: "2026-12-10T10:00:00.000Z",
      };
      const first = await captureSends(() =>
        messages.sendAdminSellerApplicationNotification(input)
      );
      assert.equal(first.result.ok, true);
      assert.deepEqual(first.sent.map((s) => s.to), [ADMIN]);
      assert.equal(first.sent[0].kind, "admin_review");
      const again = await captureSends(() =>
        messages.sendAdminSellerApplicationNotification(input)
      );
      assert.equal(again.sent.length, 0);
      assert.equal(again.result.skipped, true);
    });

    it("sends listing alerts to admin only, once per listing", async function () {
      const input = {
        applicationId: "dedupe-app",
        shopName: "Moss & Fern",
        sellerEmail: "seller@example.com",
        listingId: "listing-dedupe",
        listingName: "Wraps",
        listingType: "product",
      };
      const first = await captureSends(() =>
        messages.sendAdminListingReviewNotification(input)
      );
      assert.deepEqual(first.sent.map((s) => s.to), [ADMIN]);
      const again = await captureSends(() =>
        messages.sendAdminListingReviewNotification(input)
      );
      assert.equal(again.sent.length, 0);
      const other = await captureSends(() =>
        messages.sendAdminListingReviewNotification({ ...input, listingId: "listing-2" })
      );
      assert.equal(other.sent.length, 1);
    });

    it("is wired into the shop-applications POST with dedupe guards", function () {
      const route = read("src/app/api/shop-applications/route.ts");
      assert.match(route, /shouldNotifyAdminOfListing\(\{\s*priorExists: Boolean\(prior\)/);
      assert.match(route, /shouldNotifyAdminOfApplication\(\{\s*existed: save\.existed/);
      assert.match(route, /!isStudioProduct &&/);
    });
  });

  describe("seller emails go to the applicant", function () {
    it("application received → applicant address", async function () {
      const { sent } = await captureSends(() =>
        messages.sendSellerApplicationReceivedEmail({
          to: "Applicant@Example.com",
          shopName: "Moss & Fern",
          sellerType: "business",
        })
      );
      assert.deepEqual(sent.map((s) => s.to), ["applicant@example.com"]);
      assert.equal(sent[0].kind, "seller_application");
      assert.match(sent[0].subject, /We've received your seller application/);
      assert.ok(!kinds.isWelcomeEmailSubject(sent[0].subject));
    });

    it("approval → applicant address, not the welcome email", async function () {
      const { sent } = await captureSends(() =>
        messages.sendSellerApprovedEmail({
          to: "Applicant@Example.com",
          shopName: "Moss & Fern",
        })
      );
      assert.deepEqual(sent.map((s) => s.to), ["applicant@example.com"]);
      assert.equal(sent[0].kind, "seller_approved");
      assert.match(sent[0].subject, /Your seller application has been approved/);
      assert.match(sent[0].text, /You can now create your shop and list products/);
      assert.ok(!kinds.isWelcomeEmailSubject(sent[0].subject));
    });

    it("backup routes mail the applicant, not a body address", function () {
      const received = read("src/app/api/email/seller-application/route.ts");
      assert.match(received, /verifyFirebaseIdToken/);
      assert.match(received, /const to = tokenEmail \|\| storedEmail/);
      assert.doesNotMatch(received, /raw\.email/);
      const approved = read("src/app/api/email/seller-approved/route.ts");
      assert.match(approved, /isAdminUser\(verified\.email\)/);
      assert.doesNotMatch(approved, /x-admin-email/);
      assert.match(approved, /const to = existing\.email/);
      assert.match(approved, /existing\.status !== "approved"/);
      assert.match(approved, /body_email_mismatch/);
    });

    it("shop submit and approve do not send welcome or trust a body recipient", function () {
      const route = read("src/app/api/shop-applications/route.ts");
      assert.doesNotMatch(route, /sendWelcomeEmail/);
      assert.doesNotMatch(route, /\/api\/email\/welcome/);
      assert.doesNotMatch(route, /result\.email \|\| emailHint/);
      assert.match(route, /ownsDoc \? tokenEmail : bodyEmail/);
      assert.match(route, /syncStoredApplicantEmail/);
      assert.match(route, /ignored body recipient/);
      const welcome = read("src/lib/email/sendWelcomeEmail.ts");
      assert.match(welcome, /to: \[to\]/);
      assert.doesNotMatch(welcome, /bcc:/);
      assert.match(welcome, /kind: "welcome"/);
      const send = read("src/lib/email/send.ts");
      assert.match(send, /personalFromProductionError/);
      assert.match(send, /to: \[to\]/);
      assert.doesNotMatch(send, /bcc:/);
      const status = read("src/app/api/email/status/route.ts");
      assert.match(status, /fromIsTestOrPersonal/);
      assert.doesNotMatch(status, /from: from/);
    });
  });

  describe("production From cannot pin delivery to the account owner", function () {
    const envKeys = ["RESEND_API_KEY", "VERCEL_ENV", "EMAIL_FROM", "RESEND_FROM_EMAIL"];
    const saved = {};

    beforeEach(function () {
      for (const key of envKeys) saved[key] = process.env[key];
    });

    afterEach(function () {
      for (const key of envKeys) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    });

    it("refuses Gmail and resend.dev From in production", async function () {
      const config = await import("@/lib/email/config");
      process.env.VERCEL_ENV = "production";
      assert.match(
        config.personalFromProductionError("Owner <cvasi.crisan@gmail.com>") ?? "",
        /personal\/test sender/
      );
      assert.match(
        config.personalFromProductionError("Forest Buddies <onboarding@resend.dev>") ?? "",
        /personal\/test sender/
      );
      assert.equal(
        config.personalFromProductionError(
          "Forest Buddies <noreply@forestbuddies.com>"
        ),
        null
      );
      delete process.env.VERCEL_ENV;
      assert.equal(
        config.personalFromProductionError("owner@gmail.com"),
        null
      );
      assert.equal(config.normalizeSingleRecipient("Applicant@Example.com"), "applicant@example.com");
      assert.equal(
        config.normalizeSingleRecipient("applicant@example.com, admin@gmail.com"),
        null
      );
    });

    it("does not send seller mail when From is a personal address", async function () {
      process.env.RESEND_API_KEY = "re_unit_test_key";
      process.env.VERCEL_ENV = "production";
      process.env.EMAIL_FROM = "Owner <cvasi.crisan@gmail.com>";
      const logs = [];
      const originalInfo = console.info;
      const originalError = console.error;
      console.info = (...args) => {
        logs.push(args);
      };
      console.error = (...args) => {
        logs.push(args);
      };
      try {
        const result = await messages.sendSellerApprovedEmail({
          to: "Applicant@Example.com",
          shopName: "Moss & Fern",
        });
        assert.equal(result.ok, false);
        assert.match(result.error, /personal\/test sender/);
        assert.match(result.error, /gmail\.com/);
        const attempt = logs.find((args) => args[0] === "[email] attempt");
        const refused = logs.find((args) => args[0] === "[email] refused");
        assert.ok(attempt, "attempt log");
        assert.equal(attempt[1].to, "applicant@example.com");
        assert.equal(attempt[1].kind, "seller_approved");
        assert.ok(refused, "refused log");
        assert.equal(refused[1].to, "applicant@example.com");
        assert.equal(refused[1].kind, "seller_approved");
        assert.doesNotMatch(JSON.stringify(logs), /re_unit_test_key/);
      } finally {
        console.info = originalInfo;
        console.error = originalError;
      }
    });
  });
});
