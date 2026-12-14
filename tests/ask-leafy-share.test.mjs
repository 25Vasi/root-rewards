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

  it("encodes match ids/summary/city for recipients without embedding photos", async () => {
    const {
      buildAskLeafyShareUrl,
      parseAskLeafyShareParams,
      hydrateVisionFromShare,
    } = await import("@/lib/ask-leafy-share");

    const url = buildAskLeafyShareUrl({
      origin: "https://forest.test",
      kind: "vision",
      question: "glass jar",
      summary: "I spotted a refill jar",
      productIds: ["1", "4", "9"],
      categoryHint: "Kitchen",
      labels: ["glass jar", "refill"],
      cityId: "london",
      maxMiles: 25,
    });
    const parsedUrl = new URL(url);
    assert.equal(parsedUrl.searchParams.get("ids"), "1,4,9");
    assert.equal(parsedUrl.searchParams.get("city"), "london");
    assert.equal(parsedUrl.searchParams.get("r"), "25");
    assert.equal(parsedUrl.searchParams.get("kind"), "vision");
    assert.ok(parsedUrl.searchParams.get("sum"));
    assert.doesNotMatch(url, /data:image|base64|,preview=/i);

    const parsed = parseAskLeafyShareParams(parsedUrl.searchParams);
    assert.equal(parsed.hasMatchPayload, true);
    assert.deepEqual(parsed.productIds, ["1", "4", "9"]);
    assert.equal(parsed.cityId, "london");
    assert.equal(parsed.maxMiles, 25);
    assert.equal(parsed.kind, "vision");

    const vision = hydrateVisionFromShare(parsed);
    assert.ok(vision);
    assert.ok(vision.picks.length >= 1);
    assert.match(vision.fallbackReason ?? "", /privacy|shared/i);
    assert.equal(vision.sourceName, "shared match");
  });

  it("builds store share text with maps directions and optional Ask Leafy link", async () => {
    const { buildStoreShareText, buildStoreSharePayload } = await import(
      "@/lib/ask-leafy-share"
    );
    const text = buildStoreShareText({
      name: "Grove Refill",
      address: "1 High St",
      city: "London",
      directionsUrl: "https://maps.google.com/?q=Grove",
    });
    assert.match(text, /Grove Refill/);
    assert.match(text, /1 High St/);
    assert.match(text, /Directions:/);

    const payload = buildStoreSharePayload({
      store: {
        name: "Grove Refill",
        address: "1 High St",
        city: "London",
        directionsUrl: "https://maps.google.com/dir",
        mapsUrl: "https://maps.google.com/maps",
      },
      askLeafyUrl: "https://example.com/recommend?ids=1",
    });
    assert.equal(payload.url, "https://maps.google.com/dir");
    assert.match(payload.text, /Ask Leafy:/);
  });

  it("share button never references uploaded photo state", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(
      join(root, "src/components/recommend/ask-leafy-share-button.tsx"),
      "utf8"
    );
    assert.doesNotMatch(src, /previewUrl|photoFileRef|FileReader|FormData/);
    assert.match(src, /buildAskLeafyShareUrl/);
    assert.match(src, /shareOrCopy|navigator\.share/);
    assert.match(src, /Link copied/);
    assert.match(src, /productIds/);
  });

  it("store share button uses Web Share / clipboard fallback", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(
      join(root, "src/components/local/store-share-button.tsx"),
      "utf8"
    );
    assert.match(src, /shareOrCopy/);
    assert.match(src, /Link copied/);
    assert.match(src, /buildStoreSharePayload/);
    assert.doesNotMatch(src, /previewUrl|data:image/);
  });
});
