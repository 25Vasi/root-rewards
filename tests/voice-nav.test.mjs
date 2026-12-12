/**
 * Site voice help: greetings, search, Ask Leafy, command parsing, warmer copy.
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
  isAskLeafyIntent,
  isBuyLocalIntent,
  extractMarketplaceSearchQuery,
  cleanMarketplaceSearchTerm,
  marketplaceSearchHref,
  VOICE_NAV_GREETING_STATUS,
  VOICE_NAV_GREETING_SPOKEN,
  VOICE_NAV_HELP_LINES,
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
    assert.equal(parseVoiceNavCommand("search for bamboo").type, "search_marketplace");
    assert.equal(parseVoiceNavCommand("ask leafy").type, "open");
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

  it("lists Buy Local, Ask Leafy, snap search, and marketplace examples in help", () => {
    assert.ok(
      VOICE_NAV_HELP_LINES.some((line) => /buy local/i.test(line)),
      "help should mention Buy Local"
    );
    assert.ok(
      VOICE_NAV_HELP_LINES.some((line) => /shop local|local shops|find local/i.test(line)),
      "help should mention Buy Local / local store examples"
    );
    assert.ok(
      VOICE_NAV_HELP_LINES.some((line) => /ask leafy/i.test(line)),
      "help should mention Ask Leafy"
    );
    assert.ok(
      VOICE_NAV_HELP_LINES.some((line) => /snap search|photo search/i.test(line)),
      "help should mention Snap search / Photo search"
    );
    assert.ok(
      VOICE_NAV_HELP_LINES.some((line) => /search for/i.test(line)),
      "help should mention search"
    );
    assert.ok(
      VOICE_NAV_HELP_LINES.some((line) => /bamboo/i.test(line)),
      "help should include a search example"
    );
  });
});

describe("voice-nav Buy Local intents", () => {
  const openPhrases = [
    "Buy Local",
    "Open Buy Local",
    "shop local",
    "buy locally",
    "by local",
    "bye local",
    "shopping locally",
    "please open Buy Local",
    "can you go to buy local",
  ];

  for (const phrase of openPhrases) {
    it(`opens Buy Local (/local) for “${phrase}”`, () => {
      assert.equal(isBuyLocalIntent(phrase), true);
      const cmd = parseVoiceNavCommand(phrase);
      assert.equal(cmd.type, "open");
      assert.equal(cmd.href, "/local");
      assert.equal(cmd.label, "Buy Local");
      const action = resolveVoiceNavAction(cmd);
      assert.match(action.status, /Opening Buy Local/i);
      assert.equal(action.href, "/local");
      assert.equal(extractMarketplaceSearchQuery(phrase), null);
    });
  }

  const storePhrases = [
    "Find local stores",
    "Nearest store",
    "local stores near me",
    "local shops",
    "stores near me",
    "shops near me",
    "nearby stores",
  ];

  for (const phrase of storePhrases) {
    it(`routes “${phrase}” to Buy Local stores (not marketplace search)`, () => {
      const cmd = parseVoiceNavCommand(phrase);
      assert.equal(cmd.type, "find_local_stores");
      assert.equal(extractMarketplaceSearchQuery(phrase), null);
      const action = resolveVoiceNavAction(cmd);
      assert.match(action.href ?? "", /^\/local/);
    });
  }

  it("matches Buy Local before generic “buy …” product search", () => {
    assert.equal(parseVoiceNavCommand("buy locally").type, "open");
    assert.equal(parseVoiceNavCommand("buy locally").href, "/local");
    assert.equal(parseVoiceNavCommand("buy bamboo toothbrush").type, "search_marketplace");
    assert.equal(parseVoiceNavCommand("buy bamboo toothbrush").query, "bamboo toothbrush");
  });
});

describe("voice-nav Ask Leafy intents", () => {
  const phrases = [
    "Ask Leafy",
    "Open Ask Leafy",
    "Use Ask Leafy",
    "use leafy",
    "talk to Leafy",
    "speak to Leafy",
    "ask leafy a question",
    "Leafy",
    "leaf",
    "ask leaf",
    "please open Ask Leafy",
    "can you talk to leafy",
    "ask leafie",
    "open leafie",
    "talk to leafie",
    "Snap search",
    "snap and search",
    "snap & search",
    "snap n search",
    "photo search",
    "photo and search",
    "snap and match",
  ];

  for (const phrase of phrases) {
    it(`opens Ask Leafy (/recommend) for “${phrase}”`, () => {
      assert.equal(isAskLeafyIntent(phrase), true);
      const cmd = parseVoiceNavCommand(phrase);
      assert.equal(cmd.type, "open");
      assert.equal(cmd.href, "/recommend");
      assert.equal(cmd.label, "Ask Leafy");
      const action = resolveVoiceNavAction(cmd);
      assert.match(action.status, /Opening Ask Leafy/i);
      assert.equal(action.href, "/recommend");
    });
  }

  it("does not steal Leafy Kitchen or Parts", () => {
    const kitchen = parseVoiceNavCommand("Open Leafy Kitchen");
    assert.equal(kitchen.type, "open");
    assert.equal(kitchen.href, "/kitchen");

    const parts = parseVoiceNavCommand("Leafy Parts");
    assert.equal(parts.type, "open");
    assert.equal(parts.href, "/parts");
  });

  it("still allows product search for leaf items that are not Ask Leafy", () => {
    const cmd = parseVoiceNavCommand("find leaf blower");
    assert.equal(cmd.type, "search_marketplace");
    assert.equal(cmd.query, "leaf blower");
  });
});

describe("voice-nav marketplace search intents", () => {
  it("cleans filler words from search terms", () => {
    assert.equal(
      cleanMarketplaceSearchTerm("for me some bamboo products please"),
      "bamboo"
    );
    assert.equal(cleanMarketplaceSearchTerm("bamboo toothbrush"), "bamboo toothbrush");
  });

  it("builds the real marketplace ?q= search URL", () => {
    assert.equal(
      marketplaceSearchHref("bamboo toothbrush"),
      "/marketplace?q=bamboo%20toothbrush"
    );
  });

  const cases = [
    ["find bamboo toothbrush", "bamboo toothbrush"],
    ["search for bamboo toothbrush", "bamboo toothbrush"],
    ["show me bamboo products", "bamboo"],
    ["look for reusable bottles", "reusable bottles"],
    ["I want bamboo toothbrush", "bamboo toothbrush"],
    ["I need some soap please", "soap"],
    ["do you have bamboo products", "bamboo"],
    ["buy bamboo toothbrush", "bamboo toothbrush"],
    ["please search for eco towels", "eco towels"],
    ["can you find beeswax wraps", "beeswax wraps"],
  ];

  for (const [phrase, expectedQuery] of cases) {
    it(`searches marketplace for “${phrase}” → “${expectedQuery}”`, () => {
      assert.equal(extractMarketplaceSearchQuery(phrase), expectedQuery);
      const cmd = parseVoiceNavCommand(phrase);
      assert.equal(cmd.type, "search_marketplace");
      assert.equal(cmd.query, expectedQuery);
      const action = resolveVoiceNavAction(cmd);
      assert.equal(
        action.status,
        `Searching the marketplace for ${expectedQuery}`
      );
      assert.equal(action.speak, action.status);
      assert.equal(action.href, marketplaceSearchHref(expectedQuery));
    });
  }

  it("falls back to help list when search has no usable term", () => {
    const emptySearch = parseVoiceNavCommand("search for products please");
    assert.equal(emptySearch.type, "unknown");
    const action = resolveVoiceNavAction(emptySearch);
    assert.equal(action.showHelp, true);
  });

  it("does not hijack local-store or Buy Local phrases as product search", () => {
    assert.equal(parseVoiceNavCommand("find local stores").type, "find_local_stores");
    assert.equal(parseVoiceNavCommand("local stores near me").type, "find_local_stores");
    assert.equal(parseVoiceNavCommand("buy local").type, "open");
    assert.equal(parseVoiceNavCommand("buy locally").type, "open");
    assert.equal(parseVoiceNavCommand("shop local").type, "open");
    assert.equal(parseVoiceNavCommand("Where is Tesco near me?").type, "how_far");
    assert.equal(extractMarketplaceSearchQuery("find local stores"), null);
    assert.equal(extractMarketplaceSearchQuery("local stores near me"), null);
    assert.equal(extractMarketplaceSearchQuery("buy local"), null);
    assert.equal(extractMarketplaceSearchQuery("buy locally"), null);
    assert.equal(extractMarketplaceSearchQuery("shop local"), null);
    assert.equal(extractMarketplaceSearchQuery("snap search"), null);
  });

  it("prefers Ask Leafy over product search when both could apply", () => {
    const cmd = parseVoiceNavCommand("ask leafy about bamboo");
    assert.equal(cmd.type, "open");
    assert.equal(cmd.href, "/recommend");
  });
});

describe("voice-nav flexible recognition", () => {
  it("tolerates case, punctuation, and polite fillers on known commands", () => {
    const cart = parseVoiceNavCommand("PLEASE, can you open cart?");
    assert.equal(cart.type, "open");
    assert.equal(cart.href, "/cart");

    const market = parseVoiceNavCommand("Could you take me to the marketplace please");
    assert.equal(market.type, "open");
    assert.equal(market.href, "/marketplace");

    const help = parseVoiceNavCommand("What can I say?!");
    assert.equal(help.type, "help");
  });
});
