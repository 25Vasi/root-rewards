/**
 * Ask Leafy photo-match session persistence helpers.
 *
 * Run: npx mocha tests/ask-leafy-session.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { register } from "node:module";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Minimal in-memory Storage for Node tests. */
function makeMemoryStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
    _store: store,
  };
}

function installMemorySessionStorage() {
  globalThis.sessionStorage = makeMemoryStorage();
  globalThis.localStorage = makeMemoryStorage();
  globalThis.window = globalThis.window ?? globalThis;
  return globalThis.sessionStorage._store;
}

describe("Ask Leafy session persistence", () => {
  beforeEach(() => {
    installMemorySessionStorage();
  });

  it("saves and loads a vision match snapshot within TTL", async () => {
    const {
      saveAskLeafySession,
      loadAskLeafySession,
      clearAskLeafySession,
      visionFromPersisted,
      serializePicks,
      ASK_LEAFY_SESSION_KEY,
    } = await import("@/lib/ask-leafy-session");
    const { craftVisionPicks, productsByIds } = await import(
      "@/lib/vision/catalog-match"
    );

    const products = productsByIds(["1", "4"]);
    assert.ok(products.length >= 1);
    const picks = craftVisionPicks(
      products,
      [{ label: "tote", confidence: 0.8 }],
      "Accessories"
    );

    const ok = saveAskLeafySession({
      mode: "vision",
      summary: "I spotted a tote",
      labels: [{ label: "tote", confidence: 0.8 }],
      categoryHint: "Accessories",
      productIds: products.map((p) => p.id),
      picks: serializePicks(picks),
      engine: "mock",
      sourceName: "tote.jpg",
      locationId: "london",
      maxMiles: 25,
      storeFilter: "zero-waste",
      showLocal: true,
      nearbyStores: [
        {
          id: "s1",
          name: "Test Store",
          city: "London",
          distanceMi: 1.2,
          lat: 51.5,
          lng: -0.1,
          blurb: "Eco shop",
          source: "forest-buddies",
          availabilityHint: "Call ahead",
          matchingProductNames: ["Tote"],
          mapsUrl: "https://maps.example/s1",
          directionsUrl: "https://maps.example/dir/s1",
        },
      ],
      previewDataUrl: null,
      sharedWithoutPhoto: false,
    });
    assert.equal(ok, true);
    assert.ok(sessionStorage.getItem(ASK_LEAFY_SESSION_KEY));

    const loaded = loadAskLeafySession();
    assert.ok(loaded);
    assert.equal(loaded.summary, "I spotted a tote");
    assert.equal(loaded.locationId, "london");
    assert.equal(loaded.storeFilter, "zero-waste");
    assert.equal(loaded.nearbyStores?.[0]?.name, "Test Store");

    const vision = visionFromPersisted(loaded);
    assert.ok(vision.picks.length >= 1);
    assert.equal(vision.productIds[0], products[0].id);
    // serializePicks omits imageUrl — revive must re-attach catalog artwork.
    assert.ok(
      loaded.picks.every(
        (row) => !("imageUrl" in row) || row.imageUrl == null
      )
    );
    for (const pick of vision.picks) {
      assert.ok(
        pick.product.imageUrl && String(pick.product.imageUrl).trim(),
        `revived pick ${pick.product.id} missing catalog imageUrl`
      );
    }

    clearAskLeafySession();
    assert.equal(loadAskLeafySession(), null);
  });

  it("revivePicks restores catalog images when stored product rows lack them", async () => {
    const { revivePicks } = await import("@/lib/ask-leafy-session");
    const { productsByIds } = await import("@/lib/vision/catalog-match");
    const [full] = productsByIds(["9"]);
    assert.ok(full?.imageUrl);

    const revived = revivePicks([
      {
        id: "9",
        score: 88,
        reason: "Shared Ask Leafy match.",
        matchTags: ["vision match"],
      },
    ]);
    assert.equal(revived.length, 1);
    assert.equal(revived[0].product.imageUrl, full.imageUrl);
  });

  it("rejects stale snapshots past TTL", async () => {
    const {
      saveAskLeafySession,
      loadAskLeafySession,
      ASK_LEAFY_SESSION_TTL_MS,
    } = await import("@/lib/ask-leafy-session");

    saveAskLeafySession({
      mode: "vision",
      savedAt: Date.now() - ASK_LEAFY_SESSION_TTL_MS - 1000,
      summary: "old",
      labels: [],
      categoryHint: null,
      productIds: ["1"],
      picks: [{ id: "1", score: 80, reason: "x", matchTags: [] }],
      engine: "mock",
      sourceName: "old.jpg",
      locationId: "london",
      maxMiles: 50,
      showLocal: false,
    });

    assert.equal(loadAskLeafySession(), null);
  });

  it("falls back to localStorage when sessionStorage is empty", async () => {
    const {
      saveAskLeafySession,
      loadAskLeafySession,
      clearAskLeafySession,
      ASK_LEAFY_SESSION_KEY,
      ASK_LEAFY_SESSION_LOCAL_KEY,
    } = await import("@/lib/ask-leafy-session");

    saveAskLeafySession({
      mode: "vision",
      summary: "local fallback",
      labels: [],
      categoryHint: null,
      productIds: ["1"],
      picks: [{ id: "1", score: 80, reason: "x", matchTags: [] }],
      engine: "mock",
      sourceName: "tote.jpg",
      locationId: "london",
      maxMiles: 25,
      showLocal: false,
      previewDataUrl: "data:image/jpeg;base64,abc",
      sharedWithoutPhoto: false,
    });

    assert.ok(sessionStorage.getItem(ASK_LEAFY_SESSION_KEY));
    assert.ok(localStorage.getItem(ASK_LEAFY_SESSION_LOCAL_KEY));

    sessionStorage.removeItem(ASK_LEAFY_SESSION_KEY);
    const loaded = loadAskLeafySession();
    assert.ok(loaded);
    assert.equal(loaded.summary, "local fallback");
    assert.ok(loaded.previewDataUrl);
    // Re-seeds sessionStorage from local
    assert.ok(sessionStorage.getItem(ASK_LEAFY_SESSION_KEY));

    clearAskLeafySession();
    assert.equal(sessionStorage.getItem(ASK_LEAFY_SESSION_KEY), null);
    assert.equal(localStorage.getItem(ASK_LEAFY_SESSION_LOCAL_KEY), null);
  });

  it("does not let shared-link saves overwrite an owner photo session", async () => {
    const {
      saveAskLeafySession,
      loadAskLeafySession,
      shouldPreserveOwnerPhotoSession,
    } = await import("@/lib/ask-leafy-session");

    saveAskLeafySession({
      mode: "vision",
      summary: "owner tote",
      labels: [{ label: "tote", confidence: 0.9 }],
      categoryHint: "Accessories",
      productIds: ["1"],
      picks: [{ id: "1", score: 90, reason: "mine", matchTags: [] }],
      engine: "mock",
      sourceName: "mine.jpg",
      locationId: "london",
      maxMiles: 25,
      showLocal: true,
      previewDataUrl: "data:image/jpeg;base64,owner",
      sharedWithoutPhoto: false,
    });

    const existing = loadAskLeafySession();
    assert.equal(
      shouldPreserveOwnerPhotoSession(
        { sharedWithoutPhoto: true, previewDataUrl: null },
        existing
      ),
      true
    );

    const ok = saveAskLeafySession({
      mode: "vision",
      summary: "shared view",
      labels: [],
      categoryHint: null,
      productIds: ["4"],
      picks: [{ id: "4", score: 70, reason: "shared", matchTags: [] }],
      engine: "mock",
      sourceName: "shared match",
      locationId: "london",
      maxMiles: 25,
      showLocal: false,
      previewDataUrl: null,
      sharedWithoutPhoto: true,
    });
    assert.equal(ok, true);

    const stillOwner = loadAskLeafySession();
    assert.equal(stillOwner?.summary, "owner tote");
    assert.equal(stillOwner?.previewDataUrl, "data:image/jpeg;base64,owner");
    assert.equal(stillOwner?.sharedWithoutPhoto, false);
  });

  it("page clears session on Remove photo / Start over and restores on mount", async () => {
    const { readFileSync } = await import("node:fs");
    const pageSource = readFileSync(
      join(root, "src/app/(marketing)/recommend/page.tsx"),
      "utf8"
    );
    assert.match(pageSource, /clearAskLeafySession/);
    assert.match(pageSource, /loadAskLeafySession/);
    assert.match(pageSource, /saveAskLeafySession/);
    assert.match(pageSource, /compressAskLeafyPreview/);
    assert.match(pageSource, /hydrateVisionFromShare/);
    assert.match(pageSource, /parseAskLeafyShareParams/);
    assert.match(pageSource, /sharedWithoutPhoto/);
    assert.match(pageSource, /AskLeafySharePrivacyNote/);
    assert.match(pageSource, /pagehide/);
    assert.match(pageSource, /visibilitychange/);
    assert.match(pageSource, /pageshow/);
    assert.match(pageSource, /allowPersistRef/);
    assert.match(pageSource, /showGiftGuidance=\{sharedWithoutPhoto\}/);
    assert.match(pageSource, /event\.persisted/);
    assert.match(pageSource, /nearbyStores && \(!nearbyStores/);

    const clearFn = pageSource.slice(
      pageSource.indexOf("function clearPhoto"),
      pageSource.indexOf("function onFileChosen")
    );
    assert.match(clearFn, /clearAskLeafySession/);
    assert.match(clearFn, /setSharedWithoutPhoto\(false\)/);
    assert.match(clearFn, /setSenderNote\(null\)/);
    assert.match(clearFn, /allowPersistRef\.current = false/);
  });
});
