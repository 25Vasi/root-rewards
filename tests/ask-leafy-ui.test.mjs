/**
 * Ask Leafy (/recommend) UI regressions: example chips fill + focus,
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

  it("page fills the question box and focuses it on chip select", () => {
    assert.match(pageSource, /function fillExampleQuestion/);
    assert.match(pageSource, /queryRef\.current/);
    assert.match(pageSource, /el\.focus\(\)/);
    assert.match(pageSource, /fillExampleQuestion\(example\)/);
    assert.doesNotMatch(
      pageSource,
      /onSelect=\{\(example\) => \{\s*setQuery\(example\.query\);\s*setBudget\(String\(example\.budget\)\);\s*void runRecommend/
    );
    assert.match(examplesSource, /Tap a chip to fill your question/);
  });
});

describe("Ask Leafy page chrome", () => {
  it("shows a friendly subtitle under the Ask Leafy heading", () => {
    assert.match(
      pageSource,
      /font-heading[\s\S]*?>\s*Ask Leafy\s*</
    );
    assert.match(
      pageSource,
      /Your friendly forest guide for eco swaps, local finds, and photo/
    );
  });

  it("makes the Ask Leafy submit action large and prominent", () => {
    assert.match(
      pageSource,
      /className="h-14 min-h-14 w-full gap-2\.5 rounded-2xl bg-emerald-800 text-lg font-semibold/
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
