/**
 * Ask Leafy (/recommend) UI regressions: visible redesign v2 —
 * large heading, chips above question, selected state + highlight,
 * prominent Ask Leafy CTA, Speak vs Listen clarity.
 *
 * Run: npx mocha tests/ask-leafy-ui.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { register } from "node:module";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const pageSource = readFileSync(
  join(root, "src/app/(marketing)/recommend/page.tsx"),
  "utf8"
);
const examplesSource = readFileSync(
  join(root, "src/components/recommend/ask-leafy-examples.tsx"),
  "utf8"
);
const globalsSource = readFileSync(
  join(root, "src/app/globals.css"),
  "utf8"
);

describe("Ask Leafy example chips", () => {
  it("exports concrete starter questions with budgets", async () => {
    const { ASK_LEAFY_EXAMPLES } = await import(
      "@/components/recommend/ask-leafy-examples-data"
    );
    assert.ok(Array.isArray(ASK_LEAFY_EXAMPLES));
    assert.equal(ASK_LEAFY_EXAMPLES.length, 4);
    for (const example of ASK_LEAFY_EXAMPLES) {
      assert.ok(example.label, "label required");
      assert.ok(
        typeof example.query === "string" && example.query.length >= 40,
        `${example.id} should be a concrete question`
      );
      assert.match(
        example.query,
        /\?|under £|£\d+/,
        "query should feel concrete"
      );
      assert.ok(Number.isFinite(example.budget) && example.budget > 0);
    }
    const labels = ASK_LEAFY_EXAMPLES.map((e) => e.label);
    for (const expected of [
      "Eco alternatives",
      "Local options",
      "Materials",
      "Care tips",
    ]) {
      assert.ok(labels.includes(expected), `missing chip ${expected}`);
    }
  });

  it("page fills the question box, focuses it, and highlights on chip select", () => {
    assert.match(pageSource, /function fillExampleQuestion/);
    assert.match(pageSource, /queryRef\.current/);
    assert.match(pageSource, /el\.focus\(\)/);
    assert.match(pageSource, /setQueryHighlight\(true\)/);
    assert.match(pageSource, /animate-fb-query-glow/);
    assert.match(pageSource, /setSelectedExampleId/);
    assert.match(pageSource, /fillExampleQuestion\(example\)/);
    assert.doesNotMatch(
      pageSource,
      /onSelect=\{\(example\) => \{\s*setQuery\(example\.query\);\s*setBudget\(String\(example\.budget\)\);\s*void runRecommend/
    );
    assert.match(examplesSource, /Try asking/);
    assert.match(examplesSource, /selectedId/);
    assert.match(examplesSource, /aria-pressed=\{selected\}/);
    assert.match(globalsSource, /animate-fb-query-glow/);
  });

  it("places example chips above the question textarea", () => {
    const examplesIdx = pageSource.indexOf("<AskLeafyExamples");
    const queryIdx = pageSource.indexOf('id="rec-query"');
    assert.ok(examplesIdx > 0, "AskLeafyExamples should be rendered");
    assert.ok(queryIdx > 0, "question textarea should exist");
    assert.ok(
      examplesIdx < queryIdx,
      "example chips must appear above the question box"
    );
  });
});

describe("Ask Leafy page chrome", () => {
  it("shows a much larger Ask Leafy heading with friendly subtitle", () => {
    assert.match(
      pageSource,
      /font-heading text-4xl[\s\S]*?>\s*Ask Leafy\s*</
    );
    assert.match(
      pageSource,
      /Your friendly forest guide for eco swaps, local finds, and photo/
    );
  });

  it("renders Type a question and Upload a photo as clear side-by-side cards", () => {
    assert.match(pageSource, /Type a question/);
    assert.match(pageSource, /Upload a photo/);
    assert.match(pageSource, /sm:grid-cols-2 sm:gap-5/);
    assert.match(pageSource, /min-h-\[7\.5rem\]/);
  });

  it("makes the Ask Leafy submit action large, full-width, and prominent", () => {
    assert.match(
      pageSource,
      /className="h-16 min-h-16 w-full gap-3 rounded-2xl bg-emerald-800 text-xl font-semibold/
    );
    assert.match(
      pageSource,
      /\{thinking \? "Leafy is thinking…" : "Ask Leafy"\}/
    );
  });

  it("clarifies Speak vs Listen with distinct icons and help text", () => {
    assert.match(pageSource, /\bEar\b/);
    assert.match(pageSource, /\bKeyboard\b/);
    assert.match(
      pageSource,
      /dictate your shopping question into the box/
    );
    assert.match(
      pageSource,
      /hear commands &amp; follow-ups after Leafy answers/
    );
    assert.match(pageSource, /toggleSpeakForInput/);
    assert.match(pageSource, /toggleListen/);
  });

  it("keeps photo upload, budget, and voice preferences wired", () => {
    assert.match(pageSource, /id="rec-budget"/);
    assert.match(pageSource, /Upload a photo/);
    assert.match(pageSource, /Always read Leafy’s answers aloud/);
    assert.match(pageSource, /After speaking, listen for “Add to cart”/);
    assert.match(pageSource, /void runRecommend\(\)/);
    assert.match(pageSource, /void runVision\(\)/);
  });
});

const resultsSource = readFileSync(
  join(root, "src/components/recommend/ask-leafy-result-cards.tsx"),
  "utf8"
);

describe("Ask Leafy results cards", () => {
  it("renders a matches heading and responsive product card grid", () => {
    assert.match(pageSource, /AskLeafyResultCards/);
    assert.match(resultsSource, /Here are some matches/);
    assert.match(resultsSource, /grid grid-cols-1 gap-4 sm:grid-cols-2/);
  });

  it("shows image, name, price, eco score, reason, and action buttons", () => {
    assert.match(resultsSource, /function ResultCardImage/);
    assert.match(resultsSource, /pick\.product\.imageUrl/);
    assert.match(resultsSource, /pick\.product\.name/);
    assert.match(resultsSource, /pick\.product\.price\.toFixed/);
    assert.match(resultsSource, /Eco \{pick\.product\.sustainabilityScore\}/);
    assert.match(resultsSource, /\{pick\.reason\}/);
    assert.match(resultsSource, /View details/);
    assert.match(resultsSource, /Add to cart/);
    assert.match(resultsSource, /productDetailsHref/);
    assert.match(resultsSource, /min-h-11/);
    assert.match(
      resultsSource,
      /\/marketplace\?product=\$\{encodeURIComponent\(product\.id\)\}/
    );
  });

  it("shows a small uploaded-photo preview above results when provided", () => {
    assert.match(resultsSource, /photoPreviewUrl/);
    assert.match(resultsSource, /Your photo/);
    assert.match(pageSource, /photoPreviewUrl=\{previewUrl\}/);
  });

  it("recommendation catalog falls back to seed products for picks", async () => {
    const { recommendProducts } = await import("@/lib/recommendation-agent");
    const { recommendationCatalog } = await import(
      "@/lib/marketplace-catalog"
    );
    const catalog = recommendationCatalog();
    assert.ok(catalog.length > 0, "seed catalog should be available");
    const out = recommendProducts({
      query: "reusable kitchen alternatives under £40",
      budget: 40,
      limit: 4,
    });
    assert.ok(out.picks.length > 0, "should return product picks");
    for (const pick of out.picks) {
      assert.ok(pick.product.imageUrl, "pick should have an image");
      assert.ok(pick.reason, "pick should include a match reason");
      assert.ok(
        Number.isFinite(pick.product.sustainabilityScore),
        "eco score required"
      );
    }
  });
});
