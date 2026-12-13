/**
 * Ask Leafy vision model + error-handling regressions.
 *
 * Run: npx mocha tests/ask-leafy-vision.test.mjs --timeout 10000
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { register } from "node:module";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const grokSource = readFileSync(join(root, "src/lib/vision/grok.ts"), "utf8");
const routeSource = readFileSync(
  join(root, "src/app/api/vision/analyze/route.ts"),
  "utf8"
);
const clientSource = readFileSync(
  join(root, "src/lib/vision-agent.ts"),
  "utf8"
);
const pageSource = readFileSync(
  join(root, "src/app/(marketing)/recommend/page.tsx"),
  "utf8"
);
const envExample = readFileSync(join(root, ".env.local.example"), "utf8");
const readme = readFileSync(join(root, "README.md"), "utf8");

describe("Ask Leafy vision model config", () => {
  it("defaults to grok-4.7 and never hard-codes retired grok-2-vision", async () => {
    const {
      DEFAULT_XAI_VISION_MODEL,
      resolveXaiVisionModel,
    } = await import("@/lib/vision/grok");

    assert.equal(DEFAULT_XAI_VISION_MODEL, "grok-4.7");
    assert.doesNotMatch(grokSource, /grok-2-vision/);
    assert.doesNotMatch(routeSource, /grok-2-vision/);

    const prev = process.env.XAI_VISION_MODEL;
    try {
      delete process.env.XAI_VISION_MODEL;
      assert.equal(resolveXaiVisionModel(), "grok-4.7");

      process.env.XAI_VISION_MODEL = "  grok-4.5  ";
      assert.equal(resolveXaiVisionModel(), "grok-4.5");
    } finally {
      if (prev === undefined) delete process.env.XAI_VISION_MODEL;
      else process.env.XAI_VISION_MODEL = prev;
    }
  });

  it("reads XAI_API_KEY for configuration checks", async () => {
    const { isGrokVisionConfigured } = await import("@/lib/vision/grok");
    const prev = process.env.XAI_API_KEY;
    try {
      delete process.env.XAI_API_KEY;
      assert.equal(isGrokVisionConfigured(), false);
      process.env.XAI_API_KEY = "  test-key  ";
      assert.equal(isGrokVisionConfigured(), true);
    } finally {
      if (prev === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = prev;
    }
  });

  it("documents XAI_API_KEY and optional XAI_VISION_MODEL", () => {
    assert.match(envExample, /^XAI_API_KEY=/m);
    assert.match(envExample, /XAI_VISION_MODEL/);
    assert.match(envExample, /grok-4\.7/);
    assert.match(readme, /XAI_API_KEY/);
    assert.match(readme, /XAI_VISION_MODEL/);
    assert.match(readme, /grok-4\.7/);
  });
});

describe("Ask Leafy vision error handling", () => {
  it("maps upstream model failures to friendly copy", async () => {
    const { friendlyVisionErrorMessage } = await import("@/lib/vision/grok");
    assert.match(
      friendlyVisionErrorMessage(
        "Grok Vision error 404: The model grok-2-vision-1212 does not exist"
      ),
      /vision model is unavailable/i
    );
    assert.match(
      friendlyVisionErrorMessage("401 unauthorized"),
      /temporarily unavailable/i
    );
    assert.match(
      friendlyVisionErrorMessage("rate limit 429"),
      /short rest|wait/i
    );
  });

  it("API route returns error JSON on live failures (no silent mock)", () => {
    assert.match(routeSource, /status: 502/);
    assert.match(routeSource, /vision_upstream_error/);
    assert.match(routeSource, /friendlyVisionErrorMessage/);
    assert.match(routeSource, /console\.error\("\[vision\/analyze\]/);
    assert.doesNotMatch(
      routeSource,
      /catch\s*\([^)]*\)\s*\{[\s\S]*mockFallback|demoMock\([\s\S]*Grok Vision hiccup/
    );
    // Demo mock only when key is missing
    assert.match(routeSource, /if \(!isGrokVisionConfigured\(\)\)/);
    assert.match(routeSource, /Demo vision \(no XAI_API_KEY\)/);
  });

  it("client helper throws on API errors instead of silent mock fallback", () => {
    assert.match(clientSource, /throw new Error/);
    assert.match(
      clientSource,
      /Demo match from filename cues/
    );
    assert.doesNotMatch(
      clientSource,
      /Vision API unavailable — using Leafy’s forest instincts/
    );
  });

  it("recommend page surfaces vision errors in the UI", () => {
    assert.match(pageSource, /role="alert"/);
    assert.match(pageSource, /setVisionError\(message\)/);
    assert.match(pageSource, /setVision\(null\)/);
    assert.match(pageSource, /catch \(err\)/);
  });
});

describe("Ask Leafy vision analyze route (integration)", () => {
  it("returns labelled demo mock when XAI_API_KEY is unset", async () => {
    const prev = process.env.XAI_API_KEY;
    try {
      delete process.env.XAI_API_KEY;
      const { POST } = await import("@/app/api/vision/analyze/route");
      const tinyPng =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
      const res = await POST(
        new Request("http://localhost/api/vision/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageDataUrl: tinyPng,
            fileName: "reusable-water-bottle.jpg",
            limit: 3,
          }),
        })
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.engine, "mock");
      assert.equal(data.fallback, true);
      assert.match(String(data.fallbackReason), /Demo vision/i);
      assert.ok(Array.isArray(data.picks));
    } finally {
      if (prev === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = prev;
    }
  });

  it("GET reports configured engine and model without exposing the key", async () => {
    const prevKey = process.env.XAI_API_KEY;
    const prevModel = process.env.XAI_VISION_MODEL;
    try {
      process.env.XAI_API_KEY = "unit-test-key";
      delete process.env.XAI_VISION_MODEL;
      const { GET } = await import("@/app/api/vision/analyze/route");
      const res = await GET();
      const data = await res.json();
      assert.equal(data.configured, true);
      assert.equal(data.engine, "grok-vision");
      assert.equal(data.model, "grok-4.7");
      assert.equal(JSON.stringify(data).includes("unit-test-key"), false);
    } finally {
      if (prevKey === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = prevKey;
      if (prevModel === undefined) delete process.env.XAI_VISION_MODEL;
      else process.env.XAI_VISION_MODEL = prevModel;
    }
  });
});
