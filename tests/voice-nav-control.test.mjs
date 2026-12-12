/**
 * VoiceNavControl UI: greeting TTS, no Friendly examples, re-arm after onend
 * (and safety timeout), unlock priming on mic gesture.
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
  }

  emitError(code) {
    this.onerror?.({ error: code });
  }
}

class MockSpeechSynthesisUtterance {
  constructor(text) {
    this.text = text;
    this.lang = "en-US";
    this.rate = 1;
    this.pitch = 1;
    this.volume = 1;
    this.voice = null;
    this.onstart = null;
    this.onend = null;
    this.onerror = null;
  }
}

const uttered = [];
/** Pending utterances waiting for manual end (when autoEnd is false). */
const pendingUtters = [];
let autoEndSpeech = true;
let cancelCount = 0;

window.SpeechRecognition = MockSpeechRecognition;
window.webkitSpeechRecognition = MockSpeechRecognition;
window.SpeechSynthesisUtterance = MockSpeechSynthesisUtterance;
globalThis.SpeechSynthesisUtterance = MockSpeechSynthesisUtterance;

window.speechSynthesis = {
  speaking: false,
  pending: false,
  paused: false,
  getVoices() {
    return [
      {
        name: "Google US English",
        lang: "en-US",
        localService: true,
        default: true,
        voiceURI: "google-us",
      },
    ];
  },
  speak(utter) {
    uttered.push({
      text: utter.text,
      volume: utter.volume,
      cancelCountAtSpeak: cancelCount,
    });
    this.speaking = true;
    this.pending = false;
    if (autoEndSpeech) {
      queueMicrotask(() => {
        utter.onstart?.();
        queueMicrotask(() => {
          this.speaking = false;
          utter.onend?.();
        });
      });
    } else {
      pendingUtters.push(utter);
    }
  },
  cancel() {
    cancelCount += 1;
    this.speaking = false;
    this.pending = false;
    this.paused = false;
  },
  resume() {
    this.paused = false;
  },
  addEventListener() {},
  removeEventListener() {},
  onvoiceschanged: null,
};

function endPendingSpeech() {
  const queue = pendingUtters.splice(0, pendingUtters.length);
  for (const utter of queue) {
    utter.onstart?.();
    window.speechSynthesis.speaking = false;
    utter.onend?.();
  }
}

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

function audibleUtterances() {
  return uttered.filter((u) => (u.volume ?? 1) > 0 && String(u.text).trim());
}

async function flushTimers(ms = 0) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

describe("VoiceNavControl UI — greeting does not show examples", () => {
  beforeEach(() => {
    // Other speech unit tests may replace globalThis.window — restore jsdom.
    globalThis.window = window;
    globalThis.document = window.document;
    window.SpeechRecognition = MockSpeechRecognition;
    window.webkitSpeechRecognition = MockSpeechRecognition;
    window.SpeechSynthesisUtterance = MockSpeechSynthesisUtterance;
    globalThis.SpeechSynthesisUtterance = MockSpeechSynthesisUtterance;

    MockSpeechRecognition.reset();
    uttered.length = 0;
    pendingUtters.length = 0;
    autoEndSpeech = true;
    cancelCount = 0;
    window.speechSynthesis.speaking = false;
    window.speechSynthesis.pending = false;
    window.speechSynthesis.paused = false;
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
      await flushTimers(40);

      assert.equal(hasWelcome(container), true, "welcome status visible");
      assert.equal(
        hasFriendlyExamples(container),
        false,
        "examples must not render after greeting"
      );

      await flushTimers(500);
      const followUp = MockSpeechRecognition.latest();
      if (followUp && followUp !== rec && followUp._started) {
        act(() => {
          followUp.emitError("no-speech");
        });
        await flushTimers(50);
      } else {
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

    it(`variant=${variant}: speaks greeting via speechSynthesis`, async () => {
      const { container, unmount } = render(
        React.createElement(VoiceNavControl, { variant })
      );

      clickMic(container);
      // Let unlock priming settle so greeting speak does not wait on cancel+delay.
      await flushTimers(30);
      window.speechSynthesis.speaking = false;
      window.speechSynthesis.pending = false;

      act(() => {
        MockSpeechRecognition.latest().emitFinal("Hi");
      });
      // clearSynthThen may delay ~80ms when synth was busy after unlock.
      await flushTimers(150);

      const spoken = audibleUtterances();
      assert.ok(
        spoken.some((u) => u.text === "Hi! How can I help you today?"),
        `expected greeting speak(), got ${JSON.stringify(spoken)}`
      );
      assert.equal(hasFriendlyExamples(container), false);
      unmount();
    });

    it(`variant=${variant}: unlock/priming speak occurs on mic gesture`, () => {
      const before = uttered.length;
      const { container, unmount } = render(
        React.createElement(VoiceNavControl, { variant })
      );
      clickMic(container);
      const primed = uttered.slice(before);
      assert.ok(
        primed.some((u) => (u.volume === 0 || !String(u.text).trim())),
        "silent/empty unlock utterance on click"
      );
      unmount();
    });

    it(`variant=${variant}: re-arms recognition after utterance onend`, async () => {
      autoEndSpeech = false;
      const { container, unmount } = render(
        React.createElement(VoiceNavControl, { variant })
      );

      clickMic(container);
      // Finish unlock priming so greeting speak is queued without cancel delay.
      act(() => {
        endPendingSpeech();
      });
      await flushTimers(20);
      window.speechSynthesis.speaking = false;

      const first = MockSpeechRecognition.latest();
      const countBefore = MockSpeechRecognition.instances.length;

      act(() => {
        first.emitFinal("Hi");
      });
      await flushTimers(120);

      assert.ok(
        pendingUtters.some((u) => u.text === "Hi! How can I help you today?"),
        "greeting utterance should be pending"
      );

      // Still speaking — must not have re-armed yet.
      assert.equal(
        MockSpeechRecognition.instances.length,
        countBefore,
        "must not re-arm while TTS still running"
      );

      act(() => {
        endPendingSpeech();
      });
      // onend → cushion 400ms
      await flushTimers(500);

      const followUp = MockSpeechRecognition.latest();
      assert.ok(followUp, "follow-up recognition exists");
      assert.notEqual(followUp, first, "new recognition after speak end");
      assert.equal(followUp._started, true);
      assert.equal(hasFriendlyExamples(container), false);
      unmount();
    });

    it(`variant=${variant}: re-arms via safety timeout if onend never fires`, async () => {
      autoEndSpeech = false;
      const { container, unmount } = render(
        React.createElement(VoiceNavControl, { variant })
      );

      clickMic(container);
      const first = MockSpeechRecognition.latest();
      act(() => {
        first.emitFinal("Hi");
      });
      await flushTimers(40);

      const countMid = MockSpeechRecognition.instances.length;
      // Do not end utterance — wait past SPEAK_REARM_SAFETY_MS (9000) + cushion.
      await flushTimers(9500);

      assert.ok(
        MockSpeechRecognition.instances.length > countMid,
        "safety timeout must re-arm listening"
      );
      assert.equal(hasWelcome(container), true);
      assert.equal(hasFriendlyExamples(container), false);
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
