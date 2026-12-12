/**
 * Site voice help: greetings, command parsing, and warmer action copy.
 *
 * Run: npm run test:voice-nav
 */

import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("./helpers/ts-alias-hooks.mjs", import.meta.url));

const {
  parseVoiceNavCommand,
  resolveVoiceNavAction,
  isGreetingUtterance,
  isSiteNavigationCommand,
  VOICE_NAV_GREETING_STATUS,
  VOICE_NAV_GREETING_SPOKEN,
  setVoiceNavPlaces,
} = await import("../src/lib/voice-nav.ts");

const samplePlaces = [
  {
    id: "tesco-1",
    name: "Tesco Express",
    kind: "store",
    distanceMi: 0.4,
    distanceLabel: "0.4 mi",
    directionsUrl: "https://maps.example/tesco",
  },
  {
    id: "sains-1",
    name: "Sainsbury’s Local",
    kind: "store",
    distanceMi: 0.9,
    distanceLabel: "0.9 mi",
    directionsUrl: "https://maps.example/sains",
  },
];

before(() => {
  setVoiceNavPlaces(samplePlaces);
});

describe("voice-nav greetings", () => {
  const greetings = [
    "Hi",
    "Hello",
    "Hey",
    "hiya",
    "Howdy!",
    "Greetings",
    "yo",
    "Good morning",
    "good afternoon!",
    "GOOD EVENING",
    "hi there",
    "hello forest buddies",
    "Hey Leafy",
    "hiya buddy",
  ];

  for (const phrase of greetings) {
    it(`treats “${phrase}” as a greeting`, () => {
      assert.equal(isGreetingUtterance(phrase), true);
      assert.equal(parseVoiceNavCommand(phrase).type, "greeting");
      assert.equal(isSiteNavigationCommand(phrase), true);
      const action = resolveVoiceNavAction(parseVoiceNavCommand(phrase));
      assert.equal(action.status, VOICE_NAV_GREETING_STATUS);
      assert.equal(action.speak, VOICE_NAV_GREETING_SPOKEN);
      assert.equal(action.showHelp, true);
    });
  }

  it("does not treat non-greeting words with hi substring as greetings", () => {
    assert.equal(isGreetingUtterance("this"), false);
    assert.equal(parseVoiceNavCommand("this").type, "unknown");
    assert.equal(isGreetingUtterance("which store"), false);
    assert.equal(isGreetingUtterance("high street"), false);
  });

  it("does not let greetings hijack real commands", () => {
    assert.equal(parseVoiceNavCommand("open buy local").type, "open");
    assert.equal(parseVoiceNavCommand("hey open cart").type, "open");
    assert.equal(parseVoiceNavCommand("find local stores").type, "find_local_stores");
    assert.equal(parseVoiceNavCommand("help").type, "help");
    assert.equal(parseVoiceNavCommand("what can I say?").type, "help");
  });
});

describe("voice-nav existing commands still work", () => {
  it("opens known pages", () => {
    const cmd = parseVoiceNavCommand("Open Ask Leafy");
    assert.equal(cmd.type, "open");
    assert.equal(cmd.href, "/recommend");
    const action = resolveVoiceNavAction(cmd);
    assert.match(action.status, /Opening Ask Leafy/i);
    assert.equal(action.href, "/recommend");
  });

  it("finds local stores and nearest distance", () => {
    assert.equal(parseVoiceNavCommand("Find local stores").type, "find_local_stores");
    assert.equal(parseVoiceNavCommand("Nearest store").type, "find_local_stores");
    assert.equal(
      parseVoiceNavCommand("How far is the nearest store?").type,
      "nearest_distance"
    );
  });

  it("matches named stores for how-far and directions", () => {
    const howFar = parseVoiceNavCommand("Where is Tesco near me?");
    assert.equal(howFar.type, "how_far");
    assert.equal(howFar.place.name, "Tesco Express");

    const directions = parseVoiceNavCommand("Directions to Sainsbury’s");
    assert.equal(directions.type, "directions_to");
    assert.match(directions.place.name, /Sainsbury/i);
  });

  it("keeps help and unknown warmer copy", () => {
    const help = resolveVoiceNavAction(parseVoiceNavCommand("help"));
    assert.match(help.status, /handy voice commands/i);
    assert.equal(help.showHelp, true);

    const unknown = resolveVoiceNavAction(
      parseVoiceNavCommand("fly me to the moon")
    );
    assert.match(unknown.status, /didn’t quite catch/i);
    assert.equal(unknown.showHelp, true);
    assert.match(unknown.speak ?? "", /Help for examples/i);
  });
});
