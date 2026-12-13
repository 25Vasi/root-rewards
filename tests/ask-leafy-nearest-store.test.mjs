/**
 * Ask Leafy nearest-store (Google Places) regressions.
 *
 * Run: npm run test:ask-leafy-nearest-store
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { register } from "node:module";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const placesLibSource = readFileSync(
  join(root, "src/lib/google-places.ts"),
  "utf8"
);
const routeSource = readFileSync(
  join(root, "src/app/api/places/nearby/route.ts"),
  "utf8"
);
const pageSource = readFileSync(
  join(root, "src/app/(marketing)/recommend/page.tsx"),
  "utf8"
);
const envExample = readFileSync(join(root, ".env.local.example"), "utf8");
const readme = readFileSync(join(root, "README.md"), "utf8");

const SAMPLE_PLACE = {
  id: "places/ChIJ_test_place",
  displayName: { text: "Green Grove Market" },
  formattedAddress: "12 High Street, London, UK",
  location: { latitude: 51.5074, longitude: -0.1278 },
  rating: 4.6,
  userRatingCount: 120,
  currentOpeningHours: { openNow: true },
  regularOpeningHours: {
    openNow: true,
    weekdayDescriptions: [
      "Monday: 9:00 AM – 6:00 PM",
      "Tuesday: 9:00 AM – 6:00 PM",
      "Wednesday: 9:00 AM – 6:00 PM",
      "Thursday: 9:00 AM – 6:00 PM",
      "Friday: 9:00 AM – 7:00 PM",
      "Saturday: 10:00 AM – 5:00 PM",
      "Sunday: Closed",
    ],
  },
  types: ["supermarket", "store"],
  googleMapsUri: "https://maps.google.com/?cid=demo",
  websiteUri: "https://example.com",
  nationalPhoneNumber: "020 7946 0958",
};

const SAMPLE_PLACE_MINIMAL = {
  id: "places/ChIJ_minimal",
  displayName: { text: "Bare Bones Shop" },
  formattedAddress: "1 Side Street, London, UK",
  location: { latitude: 51.51, longitude: -0.13 },
  types: ["store"],
  googleMapsUri: "https://maps.google.com/?cid=minimal",
};

const SAMPLE_ZERO_WASTE = {
  id: "places/ChIJ_zerowaste",
  displayName: { text: "Refill & Zero Waste Co" },
  formattedAddress: "8 Green Lane, London, UK",
  location: { latitude: 51.508, longitude: -0.128 },
  rating: 4.8,
  currentOpeningHours: { openNow: false },
  types: ["home_goods_store", "store"],
  googleMapsUri: "https://maps.google.com/?cid=zw",
  websiteUri: "https://refill.example",
  nationalPhoneNumber: "020 1111 2222",
};

const SAMPLE_FARMERS_MARKET = {
  id: "places/ChIJ_market",
  displayName: { text: "Borough Farmers Market" },
  formattedAddress: "8 Southwark St, London, UK",
  location: { latitude: 51.5055, longitude: -0.091 },
  types: ["farmers_market", "food_market"],
  googleMapsUri: "https://maps.google.com/?cid=mkt",
};

function mockPlacesFetch(handler) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => handler(String(input), init);
  return () => {
    globalThis.fetch = original;
  };
}

describe("Ask Leafy nearest-store docs & guardrails", () => {
  it("documents GOOGLE_MAPS_API_KEY and Places API (New)", () => {
    assert.match(envExample, /GOOGLE_MAPS_API_KEY/);
    assert.match(envExample, /Places API \(New\)/);
    assert.match(readme, /GOOGLE_MAPS_API_KEY/);
    assert.match(readme, /Places API \(New\)/);
    assert.match(readme, /Vercel/);
    assert.doesNotMatch(envExample, /NEXT_PUBLIC_GOOGLE_MAPS/);
  });

  it("keeps Places calls server-only and never logs the raw key", () => {
    assert.match(placesLibSource, /import "server-only"/);
    assert.match(placesLibSource, /X-Goog-Api-Key/);
    assert.match(placesLibSource, /sanitizePlacesErrorDetail/);
    assert.match(placesLibSource, /\[redacted\]/);
    assert.doesNotMatch(placesLibSource, /console\.(log|error|info)\([^)]*GOOGLE_MAPS_API_KEY/);
    assert.match(routeSource, /googleStatus/);
    assert.match(routeSource, /googleMessage/);
    assert.match(pageSource, /googleMessage/);
    assert.match(pageSource, /photoPreviewUrl/);
    assert.match(pageSource, /Demo catalog makers/);
  });

  it("requests Enterprise phone + hours fields without wildcard mask", () => {
    assert.match(placesLibSource, /places\.nationalPhoneNumber/);
    assert.match(placesLibSource, /places\.regularOpeningHours/);
    assert.match(placesLibSource, /places\.websiteUri/);
    assert.doesNotMatch(placesLibSource, /X-Goog-FieldMask["'`:\s]*\*/);
    assert.match(placesLibSource, /Enterprise SKU|does not raise the SKU/i);
  });

  it("documents store filter heuristic and shared card usage", () => {
    const commerce = readFileSync(
      join(root, "src/lib/local-commerce.ts"),
      "utf8"
    );
    const localPage = readFileSync(
      join(root, "src/app/(marketing)/local/page.tsx"),
      "utf8"
    );
    assert.match(commerce, /deriveStoreFilterBucket/);
    assert.match(commerce, /buildMatchReason/);
    assert.match(commerce, /zero-waste/);
    assert.match(commerce, /farmers_market/);
    assert.match(pageSource, /STORE_FILTER_OPTIONS/);
    assert.match(pageSource, /NearbyPlacesStoreCard/);
    assert.match(localPage, /usingStaticFallback/);
    assert.match(localPage, /placesGoogleStatus/);
  });
});

describe("google-places helpers", () => {
  it("reports configured only when the env key is set", async () => {
    const { isGooglePlacesConfigured } = await import("@/lib/google-places");
    const prev = process.env.GOOGLE_MAPS_API_KEY;
    try {
      delete process.env.GOOGLE_MAPS_API_KEY;
      assert.equal(isGooglePlacesConfigured(), false);
      process.env.GOOGLE_MAPS_API_KEY = "  test-maps-key  ";
      assert.equal(isGooglePlacesConfigured(), true);
    } finally {
      if (prev === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
      else process.env.GOOGLE_MAPS_API_KEY = prev;
    }
  });

  it("sanitizes API keys out of error details", async () => {
    const { sanitizePlacesErrorDetail } = await import("@/lib/google-places");
    const prev = process.env.GOOGLE_MAPS_API_KEY;
    try {
      process.env.GOOGLE_MAPS_API_KEY = "super-secret-maps-key";
      const cleaned = sanitizePlacesErrorDetail(
        "boom super-secret-maps-key and key=abc123xyz"
      );
      assert.equal(cleaned.includes("super-secret-maps-key"), false);
      assert.match(cleaned, /\[redacted\]/);
    } finally {
      if (prev === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
      else process.env.GOOGLE_MAPS_API_KEY = prev;
    }
  });

  it("returns friendly copy for not_configured / error / zero_results", async () => {
    const { friendlyPlacesStatusMessage } = await import("@/lib/google-places");
    assert.match(
      friendlyPlacesStatusMessage("not_configured"),
      /isn.?t configured/i
    );
    assert.match(friendlyPlacesStatusMessage("error"), /couldn.?t reach/i);
    assert.match(friendlyPlacesStatusMessage("zero_results"), /no google maps/i);
  });
});

describe("match reason + store filter helpers", () => {
  it("buildMatchReason uses labels, then products, then category", async () => {
    const { buildMatchReason } = await import("@/lib/local-commerce");
    assert.equal(
      buildMatchReason({ labels: ["filter tips", "glass jar"] }),
      "Matches your filter tips / glass jar search"
    );
    assert.equal(
      buildMatchReason({ productNames: ["Bamboo Bottle"] }),
      "Matches your Bamboo Bottle search"
    );
    assert.equal(
      buildMatchReason({ categoryHint: "Kitchen" }),
      "Matches your Kitchen search"
    );
    assert.equal(buildMatchReason({}), null);
    assert.equal(buildMatchReason({ labels: ["  "] }), null);
  });

  it("deriveStoreFilterBucket classifies zero-waste / markets / other", async () => {
    const { deriveStoreFilterBucket, filterStoresByBucket } = await import(
      "@/lib/local-commerce"
    );
    assert.equal(
      deriveStoreFilterBucket({
        name: "Refill & Zero Waste Co",
        blurb: "eco shop",
        placeTypes: ["store"],
        source: "google",
      }),
      "zero-waste"
    );
    assert.equal(
      deriveStoreFilterBucket({
        name: "Borough Farmers Market",
        blurb: "outdoor",
        placeTypes: ["farmers_market"],
        source: "google",
      }),
      "markets"
    );
    assert.equal(
      deriveStoreFilterBucket({
        name: "Tesco Express",
        blurb: "supermarket",
        placeTypes: ["supermarket"],
        source: "google",
      }),
      "other"
    );
    // supermarket must not count as a market via substring
    assert.equal(
      deriveStoreFilterBucket({
        name: "Local Superstore",
        blurb: "grocery",
        placeTypes: ["supermarket", "food_store"],
        source: "google",
      }),
      "other"
    );

    const stores = [
      {
        id: "1",
        name: "Refill Hub",
        blurb: "zero waste",
        placeTypes: ["store"],
        source: "google",
      },
      {
        id: "2",
        name: "City Market",
        blurb: "food",
        placeTypes: ["farmers_market"],
        source: "google",
      },
      {
        id: "3",
        name: "Boots",
        blurb: "pharmacy",
        placeTypes: ["pharmacy"],
        source: "google",
      },
    ];
    assert.equal(filterStoresByBucket(stores, "all").length, 3);
    assert.equal(filterStoresByBucket(stores, "zero-waste").length, 1);
    assert.equal(filterStoresByBucket(stores, "markets").length, 1);
    assert.equal(filterStoresByBucket(stores, "other").length, 1);
  });

  it("storePhoneHref and formatStoreHoursHint tolerate missing fields", async () => {
    const { storePhoneHref, formatStoreHoursHint } = await import(
      "@/lib/local-commerce"
    );
    assert.equal(storePhoneHref(null), null);
    assert.equal(storePhoneHref("12"), null);
    assert.equal(storePhoneHref("020 7946 0958"), "tel:02079460958");
    assert.equal(formatStoreHoursHint(null, null), null);
    assert.equal(formatStoreHoursHint(null, "Daily 10–6"), "Daily 10–6");
    const weekly = [
      "Monday: 9:00 AM – 6:00 PM",
      "Sunday: Closed",
    ];
    const hint = formatStoreHoursHint(weekly, null);
    assert.ok(hint);
    assert.match(hint, /Monday|Sunday|Closed|9:00/);
  });
});

describe("searchNearbyGooglePlaces (mocked fetch)", () => {
  it("success: maps Places (New) fields into NearbyStore cards", async () => {
    const prev = process.env.GOOGLE_MAPS_API_KEY;
    process.env.GOOGLE_MAPS_API_KEY = "unit-test-maps-key";
    const restore = mockPlacesFetch(async (url, init) => {
      assert.match(url, /places\.googleapis\.com\/v1\/places:search(Text|Nearby)/);
      const mask = init?.headers?.["X-Goog-FieldMask"] ?? "";
      assert.match(String(mask), /nationalPhoneNumber/);
      assert.match(String(mask), /websiteUri/);
      return new Response(JSON.stringify({ places: [SAMPLE_PLACE] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    try {
      const { searchNearbyGooglePlaces } = await import("@/lib/google-places");
      const result = await searchNearbyGooglePlaces({
        user: { lat: 51.5, lng: -0.12 },
        maxMiles: 25,
        textQuery: "eco store near London UK",
        regionCode: "gb",
        limit: 5,
      });
      assert.equal(result.status, "ok");
      assert.equal(result.stores.length, 1);
      const store = result.stores[0];
      assert.equal(store.name, "Green Grove Market");
      assert.match(store.address ?? "", /High Street/);
      assert.equal(store.source, "google");
      assert.equal(store.openNow, true);
      assert.equal(store.rating, 4.6);
      assert.equal(store.phoneNumber, "020 7946 0958");
      assert.equal(store.websiteUrl, "https://example.com");
      assert.ok(Array.isArray(store.weeklyHours));
      assert.ok(store.weeklyHours.length >= 5);
      assert.ok(store.hoursHint);
      assert.ok(store.placeTypes?.includes("supermarket"));
      assert.ok(store.mapsUrl);
      assert.ok(store.directionsUrl);
      assert.equal(typeof store.distanceMi, "number");
      assert.equal(JSON.stringify(result).includes("unit-test-maps-key"), false);
    } finally {
      restore();
      if (prev === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
      else process.env.GOOGLE_MAPS_API_KEY = prev;
    }
  });

  it("optional fields missing: still maps a usable store card", async () => {
    const prev = process.env.GOOGLE_MAPS_API_KEY;
    process.env.GOOGLE_MAPS_API_KEY = "unit-test-maps-key";
    const restore = mockPlacesFetch(async () => {
      return new Response(JSON.stringify({ places: [SAMPLE_PLACE_MINIMAL] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    try {
      const { searchNearbyGooglePlaces } = await import("@/lib/google-places");
      const result = await searchNearbyGooglePlaces({
        user: { lat: 51.5, lng: -0.12 },
        maxMiles: 25,
        textQuery: "store",
        limit: 3,
      });
      assert.equal(result.status, "ok");
      const store = result.stores[0];
      assert.equal(store.name, "Bare Bones Shop");
      assert.equal(store.phoneNumber, undefined);
      assert.equal(store.websiteUrl, undefined);
      assert.equal(store.weeklyHours, undefined);
      assert.equal(store.rating, undefined);
      assert.ok(store.mapsUrl);
      assert.ok(store.directionsUrl);
    } finally {
      restore();
      if (prev === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
      else process.env.GOOGLE_MAPS_API_KEY = prev;
    }
  });

  it("missing key: not_configured without calling fetch", async () => {
    const prev = process.env.GOOGLE_MAPS_API_KEY;
    delete process.env.GOOGLE_MAPS_API_KEY;
    let called = false;
    const restore = mockPlacesFetch(async () => {
      called = true;
      return new Response("{}", { status: 500 });
    });
    try {
      const { searchNearbyGooglePlaces } = await import("@/lib/google-places");
      const result = await searchNearbyGooglePlaces({
        user: { lat: 51.5, lng: -0.12 },
        maxMiles: 10,
        textQuery: "store",
      });
      assert.equal(result.status, "not_configured");
      assert.deepEqual(result.stores, []);
      assert.equal(called, false);
    } finally {
      restore();
      if (prev === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
      else process.env.GOOGLE_MAPS_API_KEY = prev;
    }
  });

  it("API error: surfaces sanitized error status", async () => {
    const prev = process.env.GOOGLE_MAPS_API_KEY;
    process.env.GOOGLE_MAPS_API_KEY = "unit-test-maps-key";
    const restore = mockPlacesFetch(async () => {
      return new Response(
        JSON.stringify({
          error: { message: "API key not valid. unit-test-maps-key" },
        }),
        { status: 403, statusText: "Forbidden" }
      );
    });
    try {
      const { searchNearbyGooglePlaces } = await import("@/lib/google-places");
      const result = await searchNearbyGooglePlaces({
        user: { lat: 51.5, lng: -0.12 },
        maxMiles: 10,
        textQuery: "store",
      });
      assert.equal(result.status, "error");
      assert.deepEqual(result.stores, []);
      assert.ok(result.errorDetail);
      assert.equal(result.errorDetail.includes("unit-test-maps-key"), false);
    } finally {
      restore();
      if (prev === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
      else process.env.GOOGLE_MAPS_API_KEY = prev;
    }
  });

  it("ZERO_RESULTS: empty places array becomes zero_results", async () => {
    const prev = process.env.GOOGLE_MAPS_API_KEY;
    process.env.GOOGLE_MAPS_API_KEY = "unit-test-maps-key";
    const restore = mockPlacesFetch(async () => {
      return new Response(JSON.stringify({ places: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    try {
      const { searchNearbyGooglePlaces } = await import("@/lib/google-places");
      const result = await searchNearbyGooglePlaces({
        user: { lat: 51.5, lng: -0.12 },
        maxMiles: 5,
        textQuery: "impossible store query",
      });
      assert.equal(result.status, "zero_results");
      assert.deepEqual(result.stores, []);
    } finally {
      restore();
      if (prev === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
      else process.env.GOOGLE_MAPS_API_KEY = prev;
    }
  });
});

describe("POST /api/places/nearby status contract", () => {
  it("returns not_configured + friendly message when key missing", async () => {
    const prev = process.env.GOOGLE_MAPS_API_KEY;
    delete process.env.GOOGLE_MAPS_API_KEY;
    try {
      const { POST } = await import("@/app/api/places/nearby/route");
      const res = await POST(
        new Request("http://localhost/api/places/nearby", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            locationId: "london",
            maxMiles: 25,
            productNames: ["Bamboo Bottle"],
            labels: ["bottle"],
            limit: 4,
          }),
        })
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.googleConfigured, false);
      assert.equal(data.googleStatus, "not_configured");
      assert.equal(data.engine, "not_configured");
      assert.match(String(data.googleMessage), /isn.?t configured|GOOGLE_MAPS_API_KEY/i);
      assert.equal(JSON.stringify(data).includes("GOOGLE_MAPS_API_KEY="), false);
      // Demo makers may be present, but every store must be forest-buddies labelled
      for (const store of data.stores ?? []) {
        assert.equal(store.source, "forest-buddies");
      }
    } finally {
      if (prev === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
      else process.env.GOOGLE_MAPS_API_KEY = prev;
    }
  });

  it("returns error status when Places fetch fails", async () => {
    const prev = process.env.GOOGLE_MAPS_API_KEY;
    process.env.GOOGLE_MAPS_API_KEY = "unit-test-maps-key";
    const restore = mockPlacesFetch(async () => {
      return new Response("PERMISSION_DENIED unit-test-maps-key", {
        status: 403,
        statusText: "Forbidden",
      });
    });
    try {
      const { POST } = await import("@/app/api/places/nearby/route");
      const res = await POST(
        new Request("http://localhost/api/places/nearby", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            locationId: "london",
            maxMiles: 20,
            productNames: ["Tote"],
            limit: 3,
          }),
        })
      );
      const data = await res.json();
      assert.equal(data.googleConfigured, true);
      assert.equal(data.googleStatus, "error");
      assert.equal(data.engine, "error");
      assert.match(String(data.googleMessage), /couldn.?t reach|try again/i);
      assert.equal(JSON.stringify(data).includes("unit-test-maps-key"), false);
    } finally {
      restore();
      if (prev === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
      else process.env.GOOGLE_MAPS_API_KEY = prev;
    }
  });

  it("returns live google stores on successful Places response", async () => {
    const prev = process.env.GOOGLE_MAPS_API_KEY;
    process.env.GOOGLE_MAPS_API_KEY = "unit-test-maps-key";
    const restore = mockPlacesFetch(async () => {
      return new Response(JSON.stringify({ places: [SAMPLE_PLACE] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    try {
      const { POST } = await import("@/app/api/places/nearby/route");
      const res = await POST(
        new Request("http://localhost/api/places/nearby", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            locationId: "london",
            maxMiles: 50,
            productNames: ["Reusable bottle"],
            labels: ["bottle"],
            limit: 5,
          }),
        })
      );
      const data = await res.json();
      assert.equal(data.googleConfigured, true);
      assert.equal(data.googleStatus, "ok");
      assert.ok(data.googleCount >= 1);
      assert.ok(
        data.engine === "google-places" || data.engine === "hybrid"
      );
      const google = (data.stores ?? []).find((s) => s.source === "google");
      assert.ok(google);
      assert.equal(google.name, "Green Grove Market");
      assert.ok(google.mapsUrl);
      assert.equal(google.phoneNumber, "020 7946 0958");
      assert.match(String(google.matchReason ?? data.matchReason), /bottle/i);
    } finally {
      restore();
      if (prev === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
      else process.env.GOOGLE_MAPS_API_KEY = prev;
    }
  });

  it("attaches matchReason from vision labels and handles empty Places", async () => {
    const prev = process.env.GOOGLE_MAPS_API_KEY;
    process.env.GOOGLE_MAPS_API_KEY = "unit-test-maps-key";
    const restore = mockPlacesFetch(async () => {
      return new Response(JSON.stringify({ places: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    try {
      const { POST } = await import("@/app/api/places/nearby/route");
      const res = await POST(
        new Request("http://localhost/api/places/nearby", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            locationId: "london",
            maxMiles: 5,
            labels: ["filter tips", "glass jar"],
            productNames: [],
            productIds: [],
            limit: 4,
          }),
        })
      );
      const data = await res.json();
      assert.equal(data.googleStatus, "zero_results");
      assert.match(String(data.googleMessage), /no google maps|widen/i);
      assert.match(String(data.matchReason), /filter tips \/ glass jar/i);
      // Empty Places may still return forest makers; when none, stores is []
      if ((data.googleCount ?? 0) === 0 && (data.forestCount ?? 0) === 0) {
        assert.deepEqual(data.stores, []);
      }
    } finally {
      restore();
      if (prev === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
      else process.env.GOOGLE_MAPS_API_KEY = prev;
    }
  });

  it("maps zero-waste and market places with optional phone/website", async () => {
    const prev = process.env.GOOGLE_MAPS_API_KEY;
    process.env.GOOGLE_MAPS_API_KEY = "unit-test-maps-key";
    const restore = mockPlacesFetch(async () => {
      return new Response(
        JSON.stringify({
          places: [SAMPLE_ZERO_WASTE, SAMPLE_FARMERS_MARKET, SAMPLE_PLACE_MINIMAL],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });
    try {
      const { searchNearbyGooglePlaces } = await import("@/lib/google-places");
      const { deriveStoreFilterBucket } = await import("@/lib/local-commerce");
      const result = await searchNearbyGooglePlaces({
        user: { lat: 51.5, lng: -0.12 },
        maxMiles: 50,
        textQuery: "eco",
        limit: 5,
      });
      assert.equal(result.status, "ok");
      assert.ok(result.stores.length >= 2);
      const zw = result.stores.find((s) => s.name.includes("Zero Waste"));
      const mkt = result.stores.find((s) => s.name.includes("Farmers Market"));
      const bare = result.stores.find((s) => s.name.includes("Bare Bones"));
      assert.ok(zw);
      assert.equal(deriveStoreFilterBucket(zw), "zero-waste");
      assert.equal(zw.phoneNumber, "020 1111 2222");
      assert.ok(mkt);
      assert.equal(deriveStoreFilterBucket(mkt), "markets");
      assert.ok(bare);
      assert.equal(bare.phoneNumber, undefined);
    } finally {
      restore();
      if (prev === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
      else process.env.GOOGLE_MAPS_API_KEY = prev;
    }
  });

  it("GET reports configured without exposing the key", async () => {
    const prev = process.env.GOOGLE_MAPS_API_KEY;
    try {
      process.env.GOOGLE_MAPS_API_KEY = "unit-test-maps-key";
      const { GET } = await import("@/app/api/places/nearby/route");
      const res = await GET();
      const data = await res.json();
      assert.equal(data.configured, true);
      assert.equal(data.engine, "google-places");
      assert.equal(JSON.stringify(data).includes("unit-test-maps-key"), false);
    } finally {
      if (prev === undefined) delete process.env.GOOGLE_MAPS_API_KEY;
      else process.env.GOOGLE_MAPS_API_KEY = prev;
    }
  });
});
