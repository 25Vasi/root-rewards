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

    const withCount = buildAskLeafyShareText({
      question: "bamboo cutlery",
      matchCount: 3,
    });
    assert.match(withCount, /3 eco-friendly matches/);
    assert.match(withCount, /Open the link to see them/);
    assert.match(withCount, /add it to the cart and check out/i);
    assert.doesNotMatch(withCount, /\u2014|\u2013/); // no em/en dash
    assert.match(
      buildAskLeafyShareText({ question: null, matchCount: 0 }),
      /Forest Buddies/
    );

    assert.equal(parseAskLeafyQuestionParam("  hello  "), "hello");
    assert.equal(parseAskLeafyQuestionParam(null), "");
    assert.ok(parseAskLeafyQuestionParam("a".repeat(600)).length <= 500);
  });

  it("formats product name lists and includes them in share text", async () => {
    const { formatShareNameList, buildAskLeafyShareText } = await import(
      "@/lib/ask-leafy-share"
    );

    assert.equal(formatShareNameList([]), "");
    assert.equal(formatShareNameList(["Bamboo Bottle"]), "Bamboo Bottle");
    assert.equal(
      formatShareNameList(["Bamboo Bottle", "Beeswax Wrap"]),
      "Bamboo Bottle and Beeswax Wrap"
    );
    assert.equal(
      formatShareNameList(["A", "B", "C", "D"]),
      "A, B and 2 more"
    );

    const text = buildAskLeafyShareText({
      productNames: ["Bamboo Bottle", "Beeswax Wrap", "Steel Straw", "Soap"],
      question: "refills",
    });
    assert.match(text, /I found these eco-friendly matches/);
    assert.match(text, /Bamboo Bottle, Beeswax Wrap and 2 more/);
    assert.match(text, /refills/);
    assert.match(text, /Open the link to see them/);
    assert.match(text, /buy one for me/i);
    assert.match(text, /add it to the cart and check out/i);
    assert.doesNotMatch(text, /\u2014|\u2013/);
    assert.doesNotMatch(text, /data:image|base64/i);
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
    assert.match(vision.fallbackReason ?? "", /privacy|shared|private/i);
    assert.equal(vision.sourceName, "shared match");
    assert.equal(vision.summary, "I spotted a refill jar");
    // Shared cards must carry catalog product images (never the user photo).
    for (const pick of vision.picks) {
      assert.ok(
        pick.product.imageUrl && String(pick.product.imageUrl).trim(),
        `hydrated pick ${pick.product.id} missing catalog imageUrl`
      );
      assert.doesNotMatch(
        pick.product.imageUrl,
        /^data:image\//i,
        "shared picks must not embed uploaded photo data URLs"
      );
    }

    const bare = hydrateVisionFromShare(
      parseAskLeafyShareParams(
        new URL(
          buildAskLeafyShareUrl({
            origin: "https://forest.test",
            productIds: ["1", "4"],
          })
        ).searchParams
      )
    );
    assert.ok(bare);
    assert.match(bare.summary, /Someone shared|catalog|Forest Buddies/i);
    assert.match(bare.summary, /gift|cart/i);
    assert.equal(bare.picks.length, 2);
    assert.ok(bare.picks.every((p) => p.product.imageUrl));
  });

  it("re-attaches catalog imageUrl even when the product row was stripped", async () => {
    const {
      withCatalogProductImage,
      productsByIds,
      resolveAskLeafyCardImageUrl,
      isAskLeafyRenderableImageUrl,
    } = await import("@/lib/vision/catalog-match");

    const [full] = productsByIds(["1"]);
    assert.ok(full?.imageUrl);
    const stripped = { ...full, imageUrl: "" };
    const restored = withCatalogProductImage(stripped);
    assert.ok(restored.imageUrl);
    assert.equal(restored.imageUrl, full.imageUrl);

    const resolved = resolveAskLeafyCardImageUrl("1", "");
    assert.ok(resolved);
    assert.equal(isAskLeafyRenderableImageUrl(resolved), true);
    assert.equal(resolved, full.imageUrl);

    assert.equal(resolveAskLeafyCardImageUrl("no-such-id", ""), null);
  });

  it("builds store share text with maps directions, CTA, and optional Ask Leafy link", async () => {
    const { buildStoreShareText, buildStoreSharePayload } = await import(
      "@/lib/ask-leafy-share"
    );
    const text = buildStoreShareText({
      name: "Grove Refill",
      address: "1 High St",
      city: "London",
      directionsUrl: "https://maps.google.com/?q=Grove",
    });
    assert.match(text, /Check out Grove Refill/);
    assert.match(text, /1 High St/);
    assert.match(text, /Open the link for directions/);
    assert.match(text, /stop by if you're nearby/i);
    assert.match(text, /Directions:/);
    assert.doesNotMatch(text, /\u2014|\u2013/);
    assert.doesNotMatch(text, /buy one for me|gift it/i);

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
    assert.match(payload.text, /Open the link for directions/);
  });

  it("describes share outcomes for toast feedback including cancel and clipboard failure", async () => {
    const { describeShareResult } = await import("@/lib/ask-leafy-share");

    assert.equal(describeShareResult("shared")?.tone, "success");
    assert.match(describeShareResult("copied")?.title ?? "", /copied/i);
    assert.equal(describeShareResult("cancelled")?.tone, "info");
    assert.match(
      describeShareResult("cancelled")?.description ?? "",
      /Nothing was sent|try again/i
    );
    assert.equal(describeShareResult("failed")?.tone, "error");
    assert.match(
      describeShareResult("failed", "store")?.description ?? "",
      /Clipboard|address bar/i
    );
  });

  it("sanitizes optional sender notes and encodes them only when present", async () => {
    const {
      ASK_LEAFY_SENDER_NOTE_MAX,
      sanitizeSenderNote,
      buildAskLeafyShareUrl,
      buildAskLeafyShareText,
      parseAskLeafyShareParams,
    } = await import("@/lib/ask-leafy-share");

    assert.equal(ASK_LEAFY_SENDER_NOTE_MAX, 140);
    assert.equal(sanitizeSenderNote("  hello  "), "hello");
    assert.equal(sanitizeSenderNote("<b>hi</b> there"), "hi there");
    assert.equal(sanitizeSenderNote("   "), null);
    assert.equal(sanitizeSenderNote(null), null);
    const long = "n".repeat(200);
    assert.equal(sanitizeSenderNote(long)?.length, 140);

    const without = buildAskLeafyShareUrl({
      origin: "https://example.com",
      productIds: ["1"],
      senderNote: "   ",
    });
    assert.equal(new URL(without).searchParams.get("note"), null);

    const withNote = buildAskLeafyShareUrl({
      origin: "https://example.com",
      productIds: ["1", "4"],
      senderNote: 'Thought you\'d like this <script>x</script>',
    });
    const noteParam = new URL(withNote).searchParams.get("note");
    assert.ok(noteParam);
    assert.doesNotMatch(noteParam, /<|>|script/i);
    assert.match(noteParam, /Thought you'd like this/);

    const parsed = parseAskLeafyShareParams(new URL(withNote).searchParams);
    assert.ok(parsed.senderNote);
    assert.doesNotMatch(parsed.senderNote, /<|>/);

    const text = buildAskLeafyShareText({
      productNames: ["Bamboo Bottle"],
      senderNote: "For the picnic",
    });
    assert.match(text, /Note from me/);
    assert.match(text, /For the picnic/);

    const noNoteText = buildAskLeafyShareText({
      productNames: ["Bamboo Bottle"],
      senderNote: "",
    });
    assert.doesNotMatch(noNoteText, /Note from me/);
  });

  it("share button never references uploaded photo state and shows toast feedback", async () => {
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
    assert.match(src, /productNames/);
    assert.match(src, /describeShareResult/);
    assert.match(src, /useAppToast|showSuccess/);
    assert.match(src, /Add a note/);
    assert.match(src, /ASK_LEAFY_SENDER_NOTE_MAX|sanitizeSenderNote/);
  });

  it("store share button uses Web Share / clipboard fallback with toast feedback", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(
      join(root, "src/components/local/store-share-button.tsx"),
      "utf8"
    );
    assert.match(src, /shareOrCopy/);
    assert.match(src, /Link copied/);
    assert.match(src, /buildStoreSharePayload/);
    assert.match(src, /describeShareResult/);
    assert.match(src, /useAppToast|showSuccess/);
    assert.doesNotMatch(src, /previewUrl|data:image/);
  });

  it("privacy note is soft, dismissible, and toast clears floating chrome", async () => {
    const { readFileSync } = await import("node:fs");
    const note = readFileSync(
      join(root, "src/components/recommend/ask-leafy-share-privacy-note.tsx"),
      "utf8"
    );
    assert.match(note, /aria-live="polite"/);
    assert.match(note, /Dismiss privacy note/);
    assert.match(note, /photo stayed private|stayed private/i);
    assert.match(note, /add one to the cart|gift/i);
    assert.doesNotMatch(note, /wasn’t included for privacy/);
    assert.doesNotMatch(note, /\u2014/);

    const toast = readFileSync(
      join(root, "src/components/ui/app-toast.tsx"),
      "utf8"
    );
    assert.match(toast, /aria-live="polite"/);
    assert.match(toast, /safe-area-inset-bottom/);
    assert.match(toast, /sm:bottom-24/);
    assert.match(toast, /tone/);
  });
});
