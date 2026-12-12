/**
 * VoiceNavControl UI: greeting must not render Friendly examples.
 * Uses jsdom + Testing Library with a mocked SpeechRecognition.
 *
 * Run: npm run test:voice-nav
 */

import assert from "node:assert/strict";
import { register } from "node:module";
import { createRequire } from "node:module";

register(new URL("./helpers/voice-nav-control-hooks.mjs", import.meta.url));

const require = createRequire(import.meta.url);
const { JSDOM } = require("jsdom");

const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
  url: "http://localhost/",
  pretendToBeVisual: true,
});

const { window } = dom;
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.HTMLButtonElement = window.HTMLButtonElement;
globalThis.Node = window.Node;
globalThis.DocumentFragment = window.DocumentFragment;
globalThis.SVGElement = window.SVGElement;
globalThis.MutationObserver = window.MutationObserver;
globalThis.getComputedStyle = window.getComputedStyle.bind(window);
globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// matchMedia used by some UI primitives
window.matchMedia =
  window.matchMedia ||
  function matchMedia() {
    return {
      matches: false,
      media: "",
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false;
      },
    };
  };

/** Controllable SpeechRecognition mock — one instance at a time. */
class MockSpeechRecognition {
  static instances = [];

  constructor() {
    this.lang = "en-US";
    this.continuous = false;
    this.interimResults = false;
    this.maxAlternatives = 1;
    this.onresult = null;
    this.onerror = null;
    this.onend = null;
    this.onspeechstart = null;
    this.onspeechend = null;
    this._started = false;
    MockSpeechRecognition.instances.push(this);
  }

  static latest() {
    return MockSpeechRecognition.instances[
      MockSpeechRecognition.instances.length - 1
    ];
  }

  static reset() {
    MockSpeechRecognition.instances = [];
  }

  start() {
    this._started = true;
  }

  stop() {
    this._started = false;
    this.onend?.();
  }

  abort() {
    this._started = false;
    this.onend?.();
  }

  /** Emit a final transcript then end (one-shot). */
  emitFinal(transcript) {
    this.onspeechstart?.();
    this.onresult?.({
      resultIndex: 0,
      results: [
        {
          isFinal: true,
          length: 1,
          0: { transcript, confidence: 0.95 },
        },
      ],
    });
    // startListening calls recognition.stop() which fires onend
  }

  emitError(code) {
    this.onerror?.({ error: code });
  }
}

window.SpeechRecognition = MockSpeechRecognition;
window.webkitSpeechRecognition = MockSpeechRecognition;
window.speechSynthesis = {
  speaking: false,
  pending: false,
  cancelled: false,
  speak() {},
  cancel() {
    this.speaking = false;
    this.pending = false;
  },
  getVoices() {
    return [];
  },
  resume() {},
};

const React = await import("react");
const { createRoot } = await import("react-dom/client");
const { act } = await import("react");
const { VoiceNavControl } = await import("@/components/voice/voice-nav-control");

function render(ui) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
  });
  return {
    container,
    unmount() {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function clickMic(container) {
  const btn = container.querySelector(
    'button[aria-label*="Site voice help"], button[aria-label*="speak a command"]'
  );
  assert.ok(btn, "mic button present");
  act(() => {
    btn.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  });
}

function hasFriendlyExamples(container) {
  return /Friendly examples/i.test(container.textContent || "");
}

function hasWelcome(container) {
  return /Hi! How can I help you today\?/i.test(container.textContent || "");
}

async function flushTimers(ms = 0) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

describe("VoiceNavControl UI — greeting does not show examples", () => {
  beforeEach(() => {
    MockSpeechRecognition.reset();
    window.speechSynthesis.speaking = false;
    window.speechSynthesis.pending = false;
    document.body.innerHTML = "";
  });

  for (const variant of ["icon", "menu", "panel"]) {
    it(`variant=${variant}: greeting welcome only — no Friendly examples`, async () => {
      const { container, unmount } = render(
        React.createElement(VoiceNavControl, { variant })
      );

      clickMic(container);
      const rec = MockSpeechRecognition.latest();
      assert.ok(rec, "SpeechRecognition started");

      act(() => {
        rec.emitFinal("Hi");
      });

      assert.equal(hasWelcome(container), true, "welcome status visible");
      assert.equal(
        hasFriendlyExamples(container),
        false,
        "examples must not render after greeting"
      );

      // Advance past TTS wait + cushion; soft silence on follow-up must stay quiet.
      window.speechSynthesis.speaking = false;
      await flushTimers(500);
      const followUp = MockSpeechRecognition.latest();
      if (followUp && followUp !== rec && followUp._started) {
        act(() => {
          followUp.emitError("no-speech");
        });
        await flushTimers(50);
      } else {
        // Poll until re-arm starts (speech idle path).
        await flushTimers(600);
        const rearmed = MockSpeechRecognition.latest();
        if (rearmed && rearmed !== rec) {
          act(() => {
            rearmed.emitError("no-speech");
          });
          await flushTimers(50);
        }
      }

      assert.equal(hasWelcome(container), true, "welcome still visible");
      assert.equal(
        hasFriendlyExamples(container),
        false,
        "no-speech after greeting must not open examples"
      );

      unmount();
    });

    it(`variant=${variant}: TTS echo of welcome does not open examples`, async () => {
      const { container, unmount } = render(
        React.createElement(VoiceNavControl, { variant })
      );

      clickMic(container);
      act(() => {
        MockSpeechRecognition.latest().emitFinal("Hi");
      });
      assert.equal(hasFriendlyExamples(container), false);

      window.speechSynthesis.speaking = false;
      await flushTimers(1000);
      const followUp = MockSpeechRecognition.latest();
      assert.ok(followUp, "follow-up recognition exists");
      act(() => {
        followUp.emitFinal("Hi! How can I help you today?");
      });
      await flushTimers(50);

      assert.equal(hasWelcome(container), true);
      assert.equal(
        hasFriendlyExamples(container),
        false,
        "welcome TTS echo must not render Friendly examples"
      );

      unmount();
    });

    it(`variant=${variant}: Help still shows Friendly examples`, async () => {
      const { container, unmount } = render(
        React.createElement(VoiceNavControl, { variant })
      );

      clickMic(container);
      act(() => {
        MockSpeechRecognition.latest().emitFinal("Help");
      });
      await flushTimers(20);

      assert.equal(hasFriendlyExamples(container), true);
      unmount();
    });

    it(`variant=${variant}: unclear command still shows Friendly examples`, async () => {
      const { container, unmount } = render(
        React.createElement(VoiceNavControl, { variant })
      );

      clickMic(container);
      act(() => {
        MockSpeechRecognition.latest().emitFinal("blargle fizz buzz");
      });
      await flushTimers(20);

      assert.equal(hasFriendlyExamples(container), true);
      unmount();
    });
  }
});
