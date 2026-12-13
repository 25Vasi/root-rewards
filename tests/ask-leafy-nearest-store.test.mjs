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
  types: ["supermarket", "store"],
  googleMapsUri: "https://maps.google.com/?cid=demo",
  websiteUri: "https://example.com",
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

describe("searchNearbyGooglePlaces (mocked fetch)", () => {
  it("success: maps Places (New) fields into NearbyStore cards", async () => {
    const prev = process.env.GOOGLE_MAPS_API_KEY;
    process.env.GOOGLE_MAPS_API_KEY = "unit-test-maps-key";
    const restore = mockPlacesFetch(async (url) => {
      assert.match(url, /places\.googleapis\.com\/v1\/places:search(Text|Nearby)/);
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
