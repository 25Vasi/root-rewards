/**
 * Central TTS helper: unlock priming, speak() without cancel-before-speak,
 * greeting text, onEnd + safety for re-arm callers.
 *
 * Run: npm run test:voice-nav
 */

import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

const spoken = [];
/** True only when cancel() and speak() run in the same synchronous turn. */
let syncCancelBeforeSpeak = false;
let cancelInThisTurn = false;

class MockUtterance {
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

const synth = {
  speaking: false,
  pending: false,
  paused: false,
  voices: [
    {
      name: "Google US English",
      lang: "en-US",
      localService: true,
      default: true,
      voiceURI: "google-us",
    },
  ],
  getVoices() {
    return this.voices;
  },
  speak(utter) {
    if (cancelInThisTurn) syncCancelBeforeSpeak = true;
    spoken.push({
      text: utter.text,
      volume: utter.volume,
      syncCancelBeforeSpeak: cancelInThisTurn,
    });
    this.speaking = true;
    this.pending = false;
    queueMicrotask(() => {
      utter.onstart?.();
      queueMicrotask(() => {
        this.speaking = false;
        utter.onend?.();
      });
    });
  },
  cancel() {
    cancelInThisTurn = true;
    this.speaking = false;
    this.pending = false;
    this.paused = false;
    queueMicrotask(() => {
      cancelInThisTurn = false;
    });
  },
  resume() {
    this.paused = false;
  },
  pause() {
    this.paused = true;
  },
  addEventListener() {},
  removeEventListener() {},
  onvoiceschanged: null,
};

globalThis.window = {
  speechSynthesis: synth,
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
  setInterval: globalThis.setInterval.bind(globalThis),
  clearInterval: globalThis.clearInterval.bind(globalThis),
  SpeechSynthesisUtterance: MockUtterance,
};
globalThis.SpeechSynthesisUtterance = MockUtterance;
globalThis.speechSynthesis = synth;
// Ensure `in` checks and window lookups see the mock.
Object.defineProperty(globalThis, "speechSynthesis", {
  configurable: true,
  writable: true,
  value: synth,
});

const {
  unlockSpeechSynthesis,
  speakText,
  speakFeedback,
  isSpeechSynthesisSupported,
  stopSpeaking,
} = await import("../src/lib/leafy-voice.ts");

const {
  VOICE_NAV_GREETING_SPOKEN,
  confirmVoiceNav,
  resolveVoiceNavAction,
  parseVoiceNavCommand,
  handleSiteVoiceTranscript,
} = await import("../src/lib/voice-nav.ts");

function resetSynth() {
  // Re-bind mocks — later test files (jsdom) may replace globalThis.window.
  globalThis.window = {
    speechSynthesis: synth,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    SpeechSynthesisUtterance: MockUtterance,
  };
  globalThis.SpeechSynthesisUtterance = MockUtterance;
  globalThis.speechSynthesis = synth;

  spoken.length = 0;
  syncCancelBeforeSpeak = false;
  cancelInThisTurn = false;
  synth.speaking = false;
  synth.pending = false;
  synth.paused = false;
  stopSpeaking();
  cancelInThisTurn = false;
  syncCancelBeforeSpeak = false;
  spoken.length = 0;
}

async function flush() {
  await new Promise((r) => setTimeout(r, 30));
  await new Promise((r) => setTimeout(r, 30));
}

describe("speechSynthesis helper", () => {
  let previousWindow;

  beforeEach(() => {
    previousWindow = globalThis.window;
    resetSynth();
  });

  afterEach(() => {
    if (previousWindow) globalThis.window = previousWindow;
  });

  it("reports synthesis support when speechSynthesis exists", () => {
    assert.equal(isSpeechSynthesisSupported(), true);
  });

  it("unlockSpeechSynthesis primes with a silent utterance on the user gesture", () => {
    const ok = unlockSpeechSynthesis();
    assert.equal(ok, true);
    assert.ok(spoken.length >= 1, "prime speak() called");
    assert.equal(spoken[0].volume, 0);
    assert.match(spoken[0].text, /^\s*$/);
  });

  it("speakFeedback speaks the greeting text without cancel immediately before speak", async () => {
    // Ensure synth is idle so greeting speak does not need a cancel+delay.
    synth.speaking = false;
    synth.pending = false;
    spoken.length = 0;
    syncCancelBeforeSpeak = false;
    cancelInThisTurn = false;

    let ended = false;
    const started = speakFeedback(VOICE_NAV_GREETING_SPOKEN, {
      onEnd: () => {
        ended = true;
      },
    });
    assert.equal(started, true);
    await flush();

    const audible = spoken.filter((s) => s.volume !== 0 && s.text.trim());
    assert.ok(audible.length >= 1, "audible speak() occurred");
    assert.equal(audible[0].text, "Hi! How can I help you today?");
    assert.equal(
      audible.some((s) => s.syncCancelBeforeSpeak),
      false,
      "must not cancel() in the same synchronous turn as speak()"
    );
    assert.equal(syncCancelBeforeSpeak, false);
    assert.equal(ended, true);
  });

  it("confirmVoiceNav / greeting action speaks exact welcome line", async () => {
    const action = resolveVoiceNavAction(parseVoiceNavCommand("Hi"));
    assert.equal(action.speak, "Hi! How can I help you today?");
    assert.equal(action.showHelp, false);

    synth.speaking = false;
    synth.pending = false;
    spoken.length = 0;

    let ended = false;
    confirmVoiceNav(action.speak, { onEnd: () => { ended = true; } });
    await flush();

    const audible = spoken.filter((s) => (s.volume ?? 1) > 0 && s.text.trim());
    assert.ok(audible.some((s) => s.text === "Hi! How can I help you today?"));
    assert.equal(ended, true);
  });

  it("handleSiteVoiceTranscript invokes onSpeakEnd after TTS", async () => {
    synth.speaking = false;
    synth.pending = false;
    spoken.length = 0;
    let ended = false;
    handleSiteVoiceTranscript("Hi", {
      pathname: "/",
      navigate: () => {},
      onSpeakEnd: () => {
        ended = true;
      },
    });
    await flush();
    assert.equal(ended, true);
    assert.ok(
      spoken.some((s) => s.text === "Hi! How can I help you today?"),
      "greeting spoken"
    );
  });

  it("speakText still calls onEnd when synthesis is busy then cleared", async () => {
    synth.speaking = true;
    let ended = false;
    speakText("Opening Buy Local for you.", {
      onEnd: () => {
        ended = true;
      },
    });
    // clearSynthThen waits ~80ms after cancel when busy
    await new Promise((r) => setTimeout(r, 150));
    await flush();
    assert.equal(ended, true);
    assert.ok(spoken.some((s) => /Opening Buy Local/i.test(s.text)));
  });
});
