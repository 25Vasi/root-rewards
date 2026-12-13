/**
 * Ask Leafy share URL/text helpers — no photo or private data.
 *
 * Run: npx mocha tests/ask-leafy-share.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { register } from "node:module";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("Ask Leafy share helpers", () => {
  it("builds a share URL with optional q param and no photo data", async () => {
    const {
      buildAskLeafyShareUrl,
      buildAskLeafyShareText,
      parseAskLeafyQuestionParam,
    } = await import("@/lib/ask-leafy-share");

    assert.equal(
      buildAskLeafyShareUrl({ origin: "https://example.com" }),
      "https://example.com/recommend"
    );
    const withQ = buildAskLeafyShareUrl({
      origin: "https://example.com/",
      question: "eco water bottle under £20",
    });
    assert.match(withQ, /^https:\/\/example\.com\/recommend\?q=/);
    assert.match(withQ, /eco/);
    assert.doesNotMatch(withQ, /data:|base64|photo|file/i);

    const long = "x".repeat(250);
    const clipped = buildAskLeafyShareUrl({
      origin: "https://example.com",
      question: long,
    });
    const q = new URL(clipped).searchParams.get("q") ?? "";
    assert.ok(q.length <= 181);

    assert.match(
      buildAskLeafyShareText({ question: "bamboo cutlery", matchCount: 3 }),
      /3 eco matches/
    );
    assert.match(
      buildAskLeafyShareText({ question: null, matchCount: 0 }),
      /Forest Buddies/
    );

    assert.equal(parseAskLeafyQuestionParam("  hello  "), "hello");
    assert.equal(parseAskLeafyQuestionParam(null), "");
    assert.ok(parseAskLeafyQuestionParam("a".repeat(600)).length <= 500);
  });

  it("share button never references uploaded photo state", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(
      join(root, "src/components/recommend/ask-leafy-share-button.tsx"),
      "utf8"
    );
    assert.doesNotMatch(src, /previewUrl|photoFileRef|FileReader|FormData/);
    assert.match(src, /buildAskLeafyShareUrl/);
    assert.match(src, /navigator\.share/);
  });
});
