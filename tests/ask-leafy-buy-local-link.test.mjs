/**
 * Ask Leafy ↔ Buy Local bridge regressions.
 *
 * Run: npx mocha tests/ask-leafy-buy-local-link.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { register } from "node:module";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("Ask Leafy → Buy Local filter param mapping", () => {
  it("maps glass jar / filter tips to zero-waste + refill", async () => {
    const {
      mapVisionToLocalCategories,
      buildAskLeafyBuyLocalHref,
      parseLocalCategoryFilters,
      serializeLocalCategoryFilters,
    } = await import("@/lib/ask-leafy-local-bridge");

    const cats = mapVisionToLocalCategories({
      labels: ["glass jar", "filter tips"],
      categoryHint: "Kitchen",
    });
    assert.ok(cats.includes("zero-waste"));
    assert.ok(cats.includes("refill"));
    assert.ok(cats.includes("kitchen"));

    const href = buildAskLeafyBuyLocalHref({
      cityId: "london",
      maxMiles: 25,
      labels: ["glass jar", "filter tips"],
      categoryHint: "Kitchen",
      productId: "5",
    });
    assert.match(href, /^\/local\?/);
    assert.match(href, /from=ask-leafy/);
    assert.match(href, /city=london/);
    assert.match(href, /radius=25/);
    assert.match(href, /categories=/);
    assert.match(href, /zero-waste/);
    assert.match(href, /refill/);
    assert.match(href, /product=5/);

    const parsed = parseLocalCategoryFilters("zero-waste,refill,kitchen");
    assert.deepEqual(parsed, ["zero-waste", "refill", "kitchen"]);
    assert.equal(
      serializeLocalCategoryFilters(parsed),
      "zero-waste,refill,kitchen"
    );
    assert.deepEqual(parseLocalCategoryFilters("nope,zero-waste"), [
      "zero-waste",
    ]);
  });

  it("Buy Local page reads categories + removable chip wiring", () => {
    const localPage = readFileSync(
      join(root, "src/app/(marketing)/local/page.tsx"),
      "utf8"
    );
    const bridge = readFileSync(
      join(root, "src/lib/ask-leafy-local-bridge.ts"),
      "utf8"
    );
    assert.match(bridge, /mapVisionToLocalCategories/);
    assert.match(bridge, /buildAskLeafyBuyLocalHref/);
    assert.match(localPage, /parseLocalCategoryFilters/);
    assert.match(localPage, /removeCategoryFilter/);
    assert.match(localPage, /Active Ask Leafy category filters/);
    assert.match(localPage, /categoriesParam/);
    assert.match(localPage, /radiusParam/);
  });
});

describe("Eco nearest-store ranking heuristic", () => {
  it("ranks zero-waste and makers above supermarket chains", async () => {
    const {
      rankNearbyStoresForEco,
      ecoStoreRankScore,
      isEcoProductVision,
      isZeroWastePick,
    } = await import("@/lib/ask-leafy-local-bridge");

    assert.equal(
      isEcoProductVision({ labels: ["glass jar", "filter tips"] }),
      true
    );
    assert.equal(isEcoProductVision({ labels: ["receipt paper"] }), false);

    const stores = [
      {
        id: "tesco",
        name: "Tesco Extra",
        city: "London",
        distanceMi: 0.4,
        lat: 51.5,
        lng: -0.1,
        blurb: "supermarket",
        source: "google",
        placeTypes: ["supermarket"],
        availabilityHint: "check stock",
        matchingProductNames: [],
        mapsUrl: "https://maps.example/t",
        directionsUrl: "https://maps.example/td",
      },
      {
        id: "refill",
        name: "Brick Lane Refill Co.",
        city: "London",
        distanceMi: 1.2,
        lat: 51.52,
        lng: -0.07,
        blurb: "Zero-waste kitchen kits and refill bar",
        source: "google",
        placeTypes: ["store"],
        availabilityHint: "BYO jar",
        matchingProductNames: [],
        mapsUrl: "https://maps.example/r",
        directionsUrl: "https://maps.example/rd",
      },
      {
        id: "maker",
        name: "Hackney Botanical Apothecary",
        city: "London",
        distanceMi: 2.0,
        lat: 51.55,
        lng: -0.04,
        blurb: "Organic balms from East London makers",
        source: "forest-buddies",
        availabilityHint: "demo",
        matchingProductNames: ["Balm"],
        mapsUrl: "https://maps.example/m",
        directionsUrl: "https://maps.example/md",
      },
    ];

    assert.ok(ecoStoreRankScore(stores[1]) > ecoStoreRankScore(stores[0]));
    assert.ok(ecoStoreRankScore(stores[2]) > ecoStoreRankScore(stores[0]));

    const ranked = rankNearbyStoresForEco(stores, true);
    assert.equal(ranked[0].id, "refill");
    assert.notEqual(ranked[ranked.length - 1].id, "refill");

    const unchanged = rankNearbyStoresForEco(stores, false);
    assert.equal(unchanged[0].id, "tesco");

    assert.equal(isZeroWastePick(stores[1], true), true);
    assert.equal(isZeroWastePick(stores[0], true), false);
    assert.equal(isZeroWastePick(stores[1], false), false);
  });

  it("documents ranking heuristic in bridge module", () => {
    const bridge = readFileSync(
      join(root, "src/lib/ask-leafy-local-bridge.ts"),
      "utf8"
    );
    assert.match(bridge, /Eco nearest-store ranking heuristic/);
    assert.match(bridge, /\+100/);
    assert.match(bridge, /\+80/);
    assert.match(bridge, /−50|-\s*50/);
  });
});

describe("Favourites sync Ask Leafy ↔ Buy Local", () => {
  it("Ask Leafy cards reuse local-favourites storage", () => {
    const page = readFileSync(
      join(root, "src/app/(marketing)/recommend/page.tsx"),
      "utf8"
    );
    const card = readFileSync(
      join(root, "src/components/local/nearby-places-store-card.tsx"),
      "utf8"
    );
    assert.match(page, /toggleLocalFavourite/);
    assert.match(page, /subscribeLocalFavourites/);
    assert.match(page, /favouriteStoreIds/);
    assert.match(card, /LocalFavouriteButton/);
    assert.match(card, /Save .* Buy Local favourites|Buy Local favourites/);
    assert.match(card, /aria-label|favouriteLabel/);
  });

  it("toggleLocalFavourite round-trips in storage (mocked window)", async () => {
    const store = new Map();
    globalThis.window = {
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    const {
      toggleLocalFavourite,
      isLocalFavourite,
      getLocalFavourites,
      LOCAL_FAVOURITES_KEY,
    } = await import("@/lib/local-favourites");

    const first = toggleLocalFavourite({
      kind: "store",
      id: "places/ChIJ_refill",
      name: "Refill Hub",
    });
    assert.equal(first.saved, true);
    assert.equal(isLocalFavourite("store", "places/ChIJ_refill"), true);
    assert.equal(getLocalFavourites().length, 1);
    assert.ok(store.get(LOCAL_FAVOURITES_KEY));

    const second = toggleLocalFavourite({
      kind: "store",
      id: "places/ChIJ_refill",
      name: "Refill Hub",
    });
    assert.equal(second.saved, false);
    assert.equal(isLocalFavourite("store", "places/ChIJ_refill"), false);

    delete globalThis.window;
  });
});

describe("Empty-state zero-waste suggestions", () => {
  it("suggestClosestZeroWasteShops picks refill / eco shops by distance", async () => {
    const { suggestClosestZeroWasteShops } = await import(
      "@/lib/ask-leafy-local-bridge"
    );
    const stores = [
      {
        id: "far",
        name: "Far Refill Barn",
        city: "London",
        distanceMi: 8,
        lat: 51.6,
        lng: -0.2,
        blurb: "zero waste bulk",
        source: "google",
        placeTypes: ["store"],
        availabilityHint: "",
        matchingProductNames: [],
        mapsUrl: "#",
        directionsUrl: "#",
      },
      {
        id: "near",
        name: "Near Zero Waste",
        city: "London",
        distanceMi: 1.1,
        lat: 51.51,
        lng: -0.12,
        blurb: "package-free shop",
        source: "google",
        placeTypes: ["store"],
        availabilityHint: "",
        matchingProductNames: [],
        mapsUrl: "#",
        directionsUrl: "#",
      },
      {
        id: "chain",
        name: "Sainsbury’s",
        city: "London",
        distanceMi: 0.5,
        lat: 51.5,
        lng: -0.1,
        blurb: "supermarket",
        source: "google",
        placeTypes: ["supermarket"],
        availabilityHint: "",
        matchingProductNames: [],
        mapsUrl: "#",
        directionsUrl: "#",
      },
    ];
    const tips = suggestClosestZeroWasteShops(stores, 2);
    assert.equal(tips.length, 2);
    assert.equal(tips[0].id, "near");
    assert.equal(tips[1].id, "far");
    assert.ok(!tips.some((s) => s.id === "chain"));
  });

  it("Buy Local empty products UI suggests zero-waste shops + expand radius", () => {
    const localPage = readFileSync(
      join(root, "src/app/(marketing)/local/page.tsx"),
      "utf8"
    );
    assert.match(localPage, /suggestClosestZeroWasteShops/);
    assert.match(localPage, /Closest zero-waste shops/);
    assert.match(localPage, /Expand to/);
    assert.match(localPage, /No local products in range/);
    assert.match(localPage, /makerHints|forest-buddies/);
    assert.match(localPage, /askLeafyScrollDoneRef/);
  });
});

describe("Wiring preserves Places + vision paths", () => {
  it("recommend page still calls /api/places/nearby and Grok vision flow", () => {
    const page = readFileSync(
      join(root, "src/app/(marketing)/recommend/page.tsx"),
      "utf8"
    );
    assert.match(page, /\/api\/places\/nearby/);
    assert.match(page, /classifyPhotoAsync|\/api\/vision\/analyze/);
    assert.match(page, /STORE_FILTER_OPTIONS/);
    assert.match(page, /rankNearbyStoresForEco/);
    assert.match(page, /buildAskLeafyBuyLocalHref/);
    assert.match(page, /Zero-waste pick|zeroWastePick/);
  });
});
