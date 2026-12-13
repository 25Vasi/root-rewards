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
const partsSource = readFileSync(
  join(root, "src/lib/leafy-parts-vision-grok.ts"),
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
  it("defaults to grok-4.7 and never hard-codes retired models as the default", async () => {
    const {
      DEFAULT_XAI_VISION_MODEL,
      resolveXaiVisionModel,
    } = await import("@/lib/vision/grok");

    assert.equal(DEFAULT_XAI_VISION_MODEL, "grok-4.7");
    // Default constant must not be a retired id; denylist may mention them.
    assert.match(
      grokSource,
      /DEFAULT_XAI_VISION_MODEL\s*=\s*"grok-4\.7"/
    );
    assert.doesNotMatch(
      grokSource,
      /DEFAULT_XAI_VISION_MODEL\s*=\s*"grok-2-vision/
    );
    assert.doesNotMatch(routeSource, /grok-2-vision/);
    assert.match(grokSource, /isDeprecatedXaiVisionModel/);
    assert.match(partsSource, /resolveXaiVisionModel/);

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

  it("ignores stale deprecated XAI_VISION_MODEL values", async () => {
    const {
      DEFAULT_XAI_VISION_MODEL,
      isDeprecatedXaiVisionModel,
      resolveXaiVisionModel,
    } = await import("@/lib/vision/grok");

    assert.equal(isDeprecatedXaiVisionModel("grok-2-vision-1212"), true);
    assert.equal(isDeprecatedXaiVisionModel("grok-2-vision"), true);
    assert.equal(isDeprecatedXaiVisionModel("GROK-2-VISION-1212"), true);
    assert.equal(isDeprecatedXaiVisionModel("grok-4.7"), false);
    assert.equal(isDeprecatedXaiVisionModel("grok-4.5"), false);

    const prev = process.env.XAI_VISION_MODEL;
    const warnings = [];
    const originalWarn = console.warn;
    console.warn = (...args) => {
      warnings.push(args.map(String).join(" "));
    };
    try {
      process.env.XAI_VISION_MODEL = "grok-2-vision-1212";
      assert.equal(resolveXaiVisionModel(), DEFAULT_XAI_VISION_MODEL);
      assert.ok(
        warnings.some((w) =>
          /ignoring deprecated XAI_VISION_MODEL=grok-2-vision-1212/.test(w)
        ),
        "expected deprecate warning"
      );

      warnings.length = 0;
      process.env.XAI_VISION_MODEL = "grok-2-vision-preview";
      assert.equal(resolveXaiVisionModel(), DEFAULT_XAI_VISION_MODEL);
      assert.ok(warnings.length >= 1);
    } finally {
      console.warn = originalWarn;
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

  it("documents XAI_API_KEY and optional XAI_VISION_MODEL with stale-env note", () => {
    assert.match(envExample, /^XAI_API_KEY=/m);
    assert.match(envExample, /XAI_VISION_MODEL/);
    assert.match(envExample, /grok-4\.7/);
    assert.match(envExample, /stale Vercel|ignored automatically/i);
    assert.match(readme, /XAI_API_KEY/);
    assert.match(readme, /XAI_VISION_MODEL/);
    assert.match(readme, /grok-4\.7/);
    assert.match(readme, /resolveXaiVisionModel|deprecated.*grok-2-vision/i);
  });

  it("logs model id on match (never the API key)", () => {
    assert.match(
      grokSource,
      /console\.info\(`\[ask-leafy\] vision match using model=\$\{model\}`\)/
    );
    assert.match(routeSource, /\[ask-leafy\] vision match failed/);
    assert.match(routeSource, /model,/);
    assert.doesNotMatch(grokSource, /console\.(?:info|error|warn).*apiKey/i);
    assert.doesNotMatch(routeSource, /console\.(?:info|error|warn).*apiKey/i);
  });
});

describe("Ask Leafy vision error handling", () => {
  it("maps upstream model failures to friendly copy", async () => {
    const { friendlyVisionErrorMessage } = await import("@/lib/vision/grok");
    assert.match(
      friendlyVisionErrorMessage(
        "Grok Vision error 404 model=grok-4.7: The model grok-2-vision-1212 does not exist"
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
    assert.match(routeSource, /console\.error\("\[ask-leafy\] vision match failed"/);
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

  it("GET reports default model even when env is a retired grok-2-vision id", async () => {
    const prevKey = process.env.XAI_API_KEY;
    const prevModel = process.env.XAI_VISION_MODEL;
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      process.env.XAI_API_KEY = "unit-test-key";
      process.env.XAI_VISION_MODEL = "grok-2-vision-1212";
      const { GET } = await import("@/app/api/vision/analyze/route");
      const res = await GET();
      const data = await res.json();
      assert.equal(data.model, "grok-4.7");
    } finally {
      console.warn = originalWarn;
      if (prevKey === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = prevKey;
      if (prevModel === undefined) delete process.env.XAI_VISION_MODEL;
      else process.env.XAI_VISION_MODEL = prevModel;
    }
  });
});

describe("Ask Leafy analyzeWithGrokVision (mocked fetch)", () => {
  const tinyPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

  it("sends resolved default model when env is unset", async () => {
    const prevKey = process.env.XAI_API_KEY;
    const prevModel = process.env.XAI_VISION_MODEL;
    const originalFetch = globalThis.fetch;
    const originalInfo = console.info;
    const infoLogs = [];
    let requestBody = null;

    console.info = (...args) => {
      infoLogs.push(args.map(String).join(" "));
    };
    globalThis.fetch = async (_url, init) => {
      requestBody = JSON.parse(String(init?.body ?? "{}"));
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            output_text: JSON.stringify({
              summary: "A tiny eco bottle twin.",
              categoryHint: "Kitchen",
              confidence: 0.9,
              labels: [{ label: "bottle", confidence: 0.9 }],
              keywords: ["bottle", "reusable"],
              suggestedProductIds: [],
              matchScores: [],
            }),
          };
        },
        async text() {
          return "";
        },
      };
    };

    try {
      process.env.XAI_API_KEY = "unit-test-key";
      delete process.env.XAI_VISION_MODEL;
      const { analyzeWithGrokVision } = await import("@/lib/vision/grok");
      const result = await analyzeWithGrokVision({
        imageDataUrl: tinyPng,
        fileName: "bottle.png",
        limit: 3,
      });
      assert.equal(requestBody?.model, "grok-4.7");
      assert.equal(result.engine, "grok-vision");
      assert.ok(
        infoLogs.some((l) =>
          /\[ask-leafy\] vision match using model=grok-4\.7/.test(l)
        )
      );
      assert.equal(result.fallback, undefined);
    } finally {
      globalThis.fetch = originalFetch;
      console.info = originalInfo;
      if (prevKey === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = prevKey;
      if (prevModel === undefined) delete process.env.XAI_VISION_MODEL;
      else process.env.XAI_VISION_MODEL = prevModel;
    }
  });

  it("does not send grok-2-vision-1212 when env is stale", async () => {
    const prevKey = process.env.XAI_API_KEY;
    const prevModel = process.env.XAI_VISION_MODEL;
    const originalFetch = globalThis.fetch;
    const originalWarn = console.warn;
    const originalInfo = console.info;
    let requestBody = null;

    console.warn = () => {};
    console.info = () => {};
    globalThis.fetch = async (_url, init) => {
      requestBody = JSON.parse(String(init?.body ?? "{}"));
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            output_text: JSON.stringify({
              summary: "Matched without the retired model.",
              confidence: 0.8,
              labels: [{ label: "cup", confidence: 0.8 }],
              keywords: ["cup"],
              suggestedProductIds: [],
            }),
          };
        },
        async text() {
          return "";
        },
      };
    };

    try {
      process.env.XAI_API_KEY = "unit-test-key";
      process.env.XAI_VISION_MODEL = "grok-2-vision-1212";
      const { analyzeWithGrokVision } = await import("@/lib/vision/grok");
      await analyzeWithGrokVision({
        imageDataUrl: tinyPng,
        fileName: "cup.png",
        limit: 3,
      });
      assert.equal(requestBody?.model, "grok-4.7");
      assert.notEqual(requestBody?.model, "grok-2-vision-1212");
    } finally {
      globalThis.fetch = originalFetch;
      console.warn = originalWarn;
      console.info = originalInfo;
      if (prevKey === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = prevKey;
      if (prevModel === undefined) delete process.env.XAI_VISION_MODEL;
      else process.env.XAI_VISION_MODEL = prevModel;
    }
  });

  it("includes model in upstream error messages (not the key)", async () => {
    const prevKey = process.env.XAI_API_KEY;
    const prevModel = process.env.XAI_VISION_MODEL;
    const originalFetch = globalThis.fetch;
    const originalInfo = console.info;

    console.info = () => {};
    globalThis.fetch = async () => ({
      ok: false,
      status: 404,
      statusText: "Not Found",
      async text() {
        return "The model does not exist or your team does not have access.";
      },
      async json() {
        return {};
      },
    });

    try {
      process.env.XAI_API_KEY = "unit-test-secret-key";
      delete process.env.XAI_VISION_MODEL;
      const { analyzeWithGrokVision } = await import("@/lib/vision/grok");
      await assert.rejects(
        () =>
          analyzeWithGrokVision({
            imageDataUrl: tinyPng,
            fileName: "x.png",
          }),
        (err) => {
          assert.ok(err instanceof Error);
          assert.match(err.message, /model=grok-4\.7/);
          assert.doesNotMatch(err.message, /unit-test-secret-key/);
          return true;
        }
      );
    } finally {
      globalThis.fetch = originalFetch;
      console.info = originalInfo;
      if (prevKey === undefined) delete process.env.XAI_API_KEY;
      else process.env.XAI_API_KEY = prevKey;
      if (prevModel === undefined) delete process.env.XAI_VISION_MODEL;
      else process.env.XAI_VISION_MODEL = prevModel;
    }
  });
});
