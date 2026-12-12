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
  isGiftShoppingIntent,
  isEcoShoppingHelpIntent,
  isOpenEndedShoppingIntent,
  matchShoppingHelpIntent,
  extractMarketplaceSearchQuery,
  cleanMarketplaceSearchTerm,
  marketplaceSearchHref,
  marketplaceSectionHref,
  isMarketplaceServicesIntent,
  isMarketplaceRentalsIntent,
  isLocalStoreFindIntent,
  matchExplainIntent,
  VOICE_FEATURES,
  VOICE_SITE_OVERVIEW,
  VOICE_NAV_GREETING_STATUS,
  VOICE_NAV_GREETING_SPOKEN,
  VOICE_NAV_GIFT_HELP_STATUS,
  VOICE_NAV_GIFT_HELP_SPOKEN,
  VOICE_NAV_ECO_HELP_STATUS,
  VOICE_NAV_RECOMMEND_HELP_STATUS,
  VOICE_NAV_HELP_LINES,
  isLikelyVoiceGreetingEcho,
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
    it(`treats “${phrase}” as a greeting with welcome only (no examples)`, () => {
      assert.equal(isGreetingUtterance(phrase), true);
      assert.equal(parseVoiceNavCommand(phrase).type, "greeting");
      assert.equal(isSiteNavigationCommand(phrase), true);
      const action = resolveVoiceNavAction(parseVoiceNavCommand(phrase));
      assert.equal(action.status, VOICE_NAV_GREETING_STATUS);
      assert.equal(action.speak, VOICE_NAV_GREETING_SPOKEN);
      assert.equal(action.status, "Hi! How can I help you today?");
      assert.equal(action.speak, "Hi! How can I help you today?");
      assert.equal(action.showHelp, false);
      assert.equal(action.keepListening, true);
      assert.doesNotMatch(action.status, /here are|things you can say|examples/i);
      assert.doesNotMatch(action.speak ?? "", /open buy local|help for more|examples/i);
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

  it("keeps help and unknown warmer copy with examples", () => {
    const help = resolveVoiceNavAction(parseVoiceNavCommand("help"));
    assert.match(help.status, /handy voice commands/i);
    assert.equal(help.showHelp, true);
    assert.equal(help.keepListening, undefined);

    const unknown = resolveVoiceNavAction(
      parseVoiceNavCommand("fly me to the moon")
    );
    assert.match(unknown.status, /didn’t quite catch/i);
    assert.equal(unknown.showHelp, true);
    assert.equal(unknown.keepListening, undefined);
    assert.match(unknown.speak ?? "", /Help for examples/i);
  });

  it("shows examples for help aliases like show commands / examples", () => {
    for (const phrase of [
      "show commands",
      "show me the commands",
      "examples",
      "show examples",
      "list commands",
      "what can I say",
    ]) {
      const cmd = parseVoiceNavCommand(phrase);
      assert.equal(cmd.type, "help", phrase);
      const action = resolveVoiceNavAction(cmd);
      assert.equal(action.showHelp, true, phrase);
    }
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

describe("voice-nav natural navigation phrases", () => {
  const cases = [
    ["Take me to Leafy Parts", "/parts", "Leafy Parts"],
    ["Open Leafy Kitchen", "/kitchen", "Leafy Kitchen"],
    ["Go to Buy Local", "/local", "Buy Local"],
    ["Show me Ask Leafy", "/recommend", "Ask Leafy"],
    ["Open the marketplace", "/marketplace", "Marketplace"],
    ["Go to my dashboard", "/dashboard", "Dashboard"],
    ["Open the cart", "/cart", "Cart"],
    ["Take me to Sell", "/seller", "Sell"],
    ["Open membership", "/membership", "Membership"],
    ["Show my impact", "/dashboard/impact", "Your impact"],
    ["Open My Forest", "/dashboard/my-forest", "My Forest"],
  ];

  for (const [phrase, href, label] of cases) {
    it(`navigates “${phrase}” → ${href}`, () => {
      const cmd = parseVoiceNavCommand(phrase);
      assert.equal(cmd.type, "open");
      assert.equal(cmd.href, href);
      assert.equal(cmd.label, label);
      const action = resolveVoiceNavAction(cmd);
      assert.equal(action.href, href);
      assert.match(action.status, new RegExp(`Opening ${label}`, "i"));
      assert.equal(action.offerOpen, undefined);
    });
  }

  const variants = [
    ["visit Leafy Kitchen", "/kitchen"],
    ["bring up Ask Leafy", "/recommend"],
    ["please take me to the cart", "/cart"],
    ["show me the marketplace", "/marketplace"],
    ["open my membership please", "/membership"],
    ["go to sell", "/seller"],
    ["take me to my forest", "/dashboard/my-forest"],
    ["visit my dashboard", "/dashboard"],
    ["bring up buy local", "/local"],
    ["show me leafy parts", "/parts"],
  ];

  for (const [phrase, href] of variants) {
    it(`handles close variant “${phrase}”`, () => {
      const cmd = parseVoiceNavCommand(phrase);
      assert.equal(cmd.type, "open");
      assert.equal(cmd.href, href);
    });
  }

  it("keeps Show me Ask Leafy as navigation, not product search", () => {
    assert.equal(extractMarketplaceSearchQuery("Show me Ask Leafy"), null);
    const cmd = parseVoiceNavCommand("Show me Ask Leafy");
    assert.equal(cmd.type, "open");
    assert.equal(cmd.href, "/recommend");
  });
});

describe("voice-nav feature explanations", () => {
  const cases = [
    ["What does Leafy Kitchen do?", "/kitchen", "Leafy Kitchen", /recipe/i],
    ["What is Buy Local?", "/local", "Buy Local", /nearby stores/i],
    ["How does Ask Leafy work?", "/recommend", "Ask Leafy", /snap|eco|question/i],
    ["What is Leafy Parts for?", "/parts", "Leafy Parts", /parts/i],
    ["Explain the marketplace", "/marketplace", "Marketplace", /sustainable|marketplace/i],
    ["How do I sell something?", "/seller", "Sell", /list|seller|marketplace/i],
    ["How do I fund a cause?", "/donate", "Support a cause", /cause|fund|donat/i],
  ];

  for (const [phrase, href, label, descRe] of cases) {
    it(`explains “${phrase}” without navigating`, () => {
      const matched = matchExplainIntent(phrase);
      assert.ok(matched);
      assert.equal(matched.type, "explain");

      const cmd = parseVoiceNavCommand(phrase);
      assert.equal(cmd.type, "explain");
      assert.equal(cmd.href, href);
      assert.equal(cmd.label, label);
      assert.match(cmd.description, descRe);

      const action = resolveVoiceNavAction(cmd);
      assert.equal(action.href, undefined, "explanations must not auto-navigate");
      assert.ok(action.offerOpen);
      assert.equal(action.offerOpen.href, href);
      assert.match(action.offerOpen.label, /Open/i);
      assert.match(action.status, descRe);
      assert.match(action.status, /Want me to open/i);
      assert.match(action.speak ?? "", /Want me to open/i);
    });
  }

  it("explains Tell me about My Forest", () => {
    const cmd = parseVoiceNavCommand("Tell me about My Forest");
    assert.equal(cmd.type, "explain");
    assert.equal(cmd.href, "/dashboard/my-forest");
  });

  it("answers What can I do here? with context when pathname is known", () => {
    const cmd = parseVoiceNavCommand("What can I do here?");
    assert.equal(cmd.type, "explain_here");

    const onKitchen = resolveVoiceNavAction(cmd, samplePlaces, {
      pathname: "/kitchen",
    });
    assert.equal(onKitchen.href, undefined);
    assert.match(onKitchen.status, /Leafy Kitchen/i);
    assert.ok(onKitchen.offerOpen);
    assert.equal(onKitchen.offerOpen.href, "/kitchen");

    const overview = resolveVoiceNavAction(cmd, samplePlaces, {
      pathname: "/",
    });
    assert.equal(overview.href, undefined);
    assert.equal(overview.status, VOICE_SITE_OVERVIEW);
    assert.equal(overview.offerOpen, undefined);
  });

  it("prefers explanation over navigation and product search", () => {
    const buyLocal = parseVoiceNavCommand("What is Buy Local?");
    assert.equal(buyLocal.type, "explain");
    assert.notEqual(buyLocal.type, "open");

    const fund = parseVoiceNavCommand("How do I fund a cause?");
    assert.equal(fund.type, "explain");
    assert.equal(fund.href, "/donate");

    // Without how-do-I, fund a cause still navigates
    const openFund = parseVoiceNavCommand("Fund a cause");
    assert.equal(openFund.type, "open");
    assert.equal(openFund.href, "/donate");
  });

  it("keeps what can you do as help, not explain_here", () => {
    assert.equal(parseVoiceNavCommand("what can you do").type, "help");
    assert.equal(parseVoiceNavCommand("what can I do here").type, "explain_here");
  });
});

describe("voice-nav feature registry sync", () => {
  it("exposes a registry used for both nav routes and explanations", () => {
    assert.ok(VOICE_FEATURES.length >= 10);
    const byId = Object.fromEntries(VOICE_FEATURES.map((f) => [f.id, f]));
    assert.equal(byId["buy-local"].href, "/local");
    assert.equal(byId.kitchen.href, "/kitchen");
    assert.equal(byId.parts.href, "/parts");
    assert.equal(byId["ask-leafy"].href, "/recommend");
    assert.equal(byId.marketplace.href, "/marketplace");
    assert.equal(byId.dashboard.href, "/dashboard");
    assert.equal(byId.cart.href, "/cart");
    assert.equal(byId.sell.href, "/seller");
    assert.equal(byId.membership.href, "/membership");
    assert.equal(byId.impact.href, "/dashboard/impact");
    assert.equal(byId["my-forest"].href, "/dashboard/my-forest");
    assert.equal(byId.donate.href, "/donate");
  });
});

describe("voice-nav product search still works after expansions", () => {
  const searches = [
    ["Find bamboo toothbrush", "bamboo toothbrush"],
    ["Search for reusable bottles", "reusable bottles"],
    ["Show me eco products", "eco"],
  ];

  for (const [phrase, query] of searches) {
    it(`searches for “${phrase}”`, () => {
      const cmd = parseVoiceNavCommand(phrase);
      assert.equal(cmd.type, "search_marketplace");
      assert.equal(cmd.query, query);
      assert.equal(
        resolveVoiceNavAction(cmd).href,
        marketplaceSearchHref(query)
      );
    });
  }
});

describe("voice-nav gift and shopping help", () => {
  const giftPhrases = [
    "Can you help me buy a present for someone?",
    "Help me find a gift",
    "I need a present",
    "Show me gift ideas",
    "What can I buy as a gift?",
    "gift for my mum",
    "gift for my friend",
    "gift for birthday",
    "birthday present",
    "something for a friend",
    "Help me buy a present for someone",
    "looking for a gift",
    "I want a present for my mum",
    "find me a birthday present",
    "show me presents",
  ];

  for (const phrase of giftPhrases) {
    it(`routes gift help “${phrase}” to marketplace?q=gift`, () => {
      assert.equal(isGiftShoppingIntent(phrase), true);
      assert.equal(extractMarketplaceSearchQuery(phrase), null);
      assert.equal(matchExplainIntent(phrase), null);

      const matched = matchShoppingHelpIntent(phrase);
      assert.ok(matched);
      assert.equal(matched.type, "shopping_help");
      assert.equal(matched.kind, "gift");

      const cmd = parseVoiceNavCommand(phrase);
      assert.equal(cmd.type, "shopping_help");
      assert.equal(cmd.kind, "gift");
      assert.equal(cmd.href, marketplaceSearchHref("gift"));

      const action = resolveVoiceNavAction(cmd);
      assert.equal(action.href, marketplaceSearchHref("gift"));
      assert.equal(action.status, VOICE_NAV_GIFT_HELP_STATUS);
      assert.equal(action.speak, VOICE_NAV_GIFT_HELP_SPOKEN);
      assert.match(action.status, /Ask Leafy/i);
      assert.match(action.speak ?? "", /Ask Leafy/i);
      assert.equal(action.offerOpen, undefined);
    });
  }

  it("does not let product search hijack gift present phrasing", () => {
    const phrase = "Can you help me buy a present for someone?";
    const cmd = parseVoiceNavCommand(phrase);
    assert.notEqual(cmd.type, "search_marketplace");
    assert.equal(cmd.type, "shopping_help");
    assert.notEqual(cmd.href, marketplaceSearchHref("a present for someone"));
    assert.equal(cmd.href, marketplaceSearchHref("gift"));
  });

  it("does not treat What can I buy as a gift? as a feature explanation", () => {
    const phrase = "What can I buy as a gift?";
    assert.equal(matchExplainIntent(phrase), null);
    const cmd = parseVoiceNavCommand(phrase);
    assert.notEqual(cmd.type, "explain");
    assert.notEqual(cmd.type, "explain_here");
    assert.notEqual(cmd.type, "help");
    assert.equal(cmd.type, "shopping_help");
    assert.equal(cmd.kind, "gift");
  });

  const ecoPhrases = [
    "Help me find something eco-friendly",
    "help me find something eco friendly",
    "I need something eco-friendly",
    "looking for something eco-friendly",
    "help me shop eco-friendly",
  ];

  for (const phrase of ecoPhrases) {
    it(`routes eco shopping help “${phrase}” to marketplace eco search`, () => {
      assert.equal(isEcoShoppingHelpIntent(phrase), true);
      assert.equal(extractMarketplaceSearchQuery(phrase), null);

      const cmd = parseVoiceNavCommand(phrase);
      assert.equal(cmd.type, "shopping_help");
      assert.equal(cmd.kind, "eco");
      assert.equal(cmd.href, marketplaceSearchHref("eco-friendly"));

      const action = resolveVoiceNavAction(cmd);
      assert.equal(action.href, marketplaceSearchHref("eco-friendly"));
      assert.equal(action.status, VOICE_NAV_ECO_HELP_STATUS);
      assert.match(action.status, /Ask Leafy/i);
    });
  }

  it("keeps Show me eco products as product search, not eco shopping help", () => {
    assert.equal(isEcoShoppingHelpIntent("Show me eco products"), false);
    const cmd = parseVoiceNavCommand("Show me eco products");
    assert.equal(cmd.type, "search_marketplace");
    assert.equal(cmd.query, "eco");
  });

  const recommendPhrases = [
    "What should I buy",
    "recommend something",
    "I want to buy something",
    "help me shop",
    "looking for ideas",
    "I'm looking for ideas",
    "suggest something",
    "help me choose",
    "any ideas",
    "what should I get",
  ];

  for (const phrase of recommendPhrases) {
    it(`opens Ask Leafy for open-ended “${phrase}”`, () => {
      assert.equal(isOpenEndedShoppingIntent(phrase), true);
      assert.equal(isGiftShoppingIntent(phrase), false);
      assert.equal(extractMarketplaceSearchQuery(phrase), null);

      const cmd = parseVoiceNavCommand(phrase);
      assert.equal(cmd.type, "shopping_help");
      assert.equal(cmd.kind, "recommend");
      assert.equal(cmd.href, "/recommend");

      const action = resolveVoiceNavAction(cmd);
      assert.equal(action.href, "/recommend");
      assert.equal(action.status, VOICE_NAV_RECOMMEND_HELP_STATUS);
      assert.match(action.status, /Ask Leafy/i);
    });
  }

  it("still opens Ask Leafy normally for Open Ask Leafy / bare recommend", () => {
    const open = parseVoiceNavCommand("Open Ask Leafy");
    assert.equal(open.type, "open");
    assert.equal(open.href, "/recommend");

    const bare = parseVoiceNavCommand("recommend");
    assert.equal(bare.type, "open");
    assert.equal(bare.href, "/recommend");
  });

  it("prefers gift help over generic want/need product search", () => {
    const cmd = parseVoiceNavCommand("I need a present");
    assert.equal(cmd.type, "shopping_help");
    assert.equal(cmd.kind, "gift");
    assert.notEqual(cmd.type, "search_marketplace");
    assert.notEqual(cmd.type, "unknown");
  });
});

describe("voice-nav help examples cover nav, explain, search, and gifts", () => {
  it("lists navigation, explanation, search, and gift help examples", () => {
    const blob = VOICE_NAV_HELP_LINES.join("\n");
    assert.match(blob, /Leafy Parts|Leafy Kitchen/i);
    assert.match(blob, /Buy Local|marketplace|Ask Leafy/i);
    assert.match(blob, /What is Buy Local|What does Leafy Kitchen/i);
    assert.match(blob, /How do I sell|How do I fund/i);
    assert.match(blob, /Search for|eco products|reusable/i);
    assert.match(blob, /What can I do here/i);
    assert.match(blob, /gift|present/i);
    assert.match(blob, /eco-friendly|Help me shop|Recommend something/i);
  });
});

describe("voice-nav unclear requests show examples", () => {
  it("shows the friendly examples list for unclear speech", () => {
    const action = resolveVoiceNavAction(
      parseVoiceNavCommand("blargle fizz buzz")
    );
    assert.equal(action.showHelp, true);
    assert.notEqual(action.keepListening, true);
    assert.match(action.status, /didn’t quite catch/i);
  });

  it("does not auto-show examples after a greeting", () => {
    const action = resolveVoiceNavAction(parseVoiceNavCommand("Hi"));
    assert.equal(action.showHelp, false);
    assert.equal(action.keepListening, true);
    assert.equal(action.status, VOICE_NAV_GREETING_STATUS);
  });

  it("treats mic hearing the welcome TTS as greeting echo (not unclear help)", () => {
    for (const phrase of [
      "Hi! How can I help you today?",
      "Hi How can I help you today",
      "How can I help you today?",
    ]) {
      assert.equal(
        isLikelyVoiceGreetingEcho(phrase, VOICE_NAV_GREETING_SPOKEN),
        true,
        phrase
      );
      // Without the echo guard these parse as unknown and would open examples.
      assert.equal(parseVoiceNavCommand(phrase).type, "unknown", phrase);
      assert.equal(
        resolveVoiceNavAction(parseVoiceNavCommand(phrase)).showHelp,
        true,
        phrase
      );
    }
    assert.equal(isLikelyVoiceGreetingEcho("Open Buy Local"), false);
    assert.equal(isLikelyVoiceGreetingEcho("help"), false);
    assert.equal(isLikelyVoiceGreetingEcho("hi"), false);
  });

  it("includes gift help examples when showing the help list", () => {
    assert.ok(
      VOICE_NAV_HELP_LINES.some((line) => /gift|present/i.test(line)),
      "help should mention gift / present examples"
    );
  });
});

describe("voice-nav marketplace Services section", () => {
  const phrases = [
    "services",
    "service",
    "services only",
    "take me to services",
    "Take me to services",
    "show services",
    "show me services",
    "open services",
    "go to services",
    "open the services",
  ];

  for (const phrase of phrases) {
    it(`opens Marketplace Services for “${phrase}” (not Buy Local)`, () => {
      assert.equal(isMarketplaceServicesIntent(phrase), true, phrase);
      assert.equal(isLocalStoreFindIntent(phrase), false, phrase);
      const cmd = parseVoiceNavCommand(phrase);
      assert.equal(cmd.type, "open", phrase);
      assert.equal(cmd.href, marketplaceSectionHref("services"), phrase);
      assert.equal(cmd.label, "Services", phrase);
      const action = resolveVoiceNavAction(cmd);
      assert.equal(action.href, "/marketplace?section=services", phrase);
      assert.match(action.speak ?? "", /Opening Services/i, phrase);
      assert.equal(extractMarketplaceSearchQuery(phrase), null, phrase);
    });
  }

  it("does not let “local” steal services navigation", () => {
    const cmd = parseVoiceNavCommand("take me to services");
    assert.notEqual(cmd.type, "find_local_stores");
    assert.notEqual(cmd.href, "/local");
  });
});

describe("voice-nav marketplace Rentals section", () => {
  const phrases = [
    "rent",
    "renting",
    "rentals",
    "rental",
    "hire",
    "hiring",
    "take me to renting",
    "Take me to renting",
    "renting products",
    "take me to renting products",
    "show rentals",
    "open hire",
    "go to rentals",
  ];

  for (const phrase of phrases) {
    it(`opens Marketplace Rentals for “${phrase}” (not Buy Local)`, () => {
      assert.equal(isMarketplaceRentalsIntent(phrase), true, phrase);
      assert.equal(isLocalStoreFindIntent(phrase), false, phrase);
      const cmd = parseVoiceNavCommand(phrase);
      assert.equal(cmd.type, "open", phrase);
      assert.equal(cmd.href, marketplaceSectionHref("rentals"), phrase);
      assert.equal(cmd.label, "Rentals", phrase);
      const action = resolveVoiceNavAction(cmd);
      assert.equal(action.href, "/marketplace?section=rentals", phrase);
      assert.match(action.speak ?? "", /Opening Rentals/i, phrase);
      assert.equal(extractMarketplaceSearchQuery(phrase), null, phrase);
    });
  }
});

describe("voice-nav nearby store → Buy Local (not marketplace)", () => {
  const phrases = [
    "Find me a store nearby",
    "find a store nearby",
    "find me a store",
    "store near me",
    "stores nearby",
    "shops nearby",
    "nearby stores",
    "nearest store",
    "local stores",
    "buy local",
    "stores near me",
  ];

  for (const phrase of phrases) {
    it(`routes “${phrase}” to Buy Local, not Marketplace`, () => {
      const cmd = parseVoiceNavCommand(phrase);
      const action = resolveVoiceNavAction(cmd);
      if (phrase.toLowerCase() === "buy local") {
        assert.equal(cmd.type, "open", phrase);
        assert.equal(action.href, "/local", phrase);
      } else {
        assert.equal(cmd.type, "find_local_stores", phrase);
        assert.match(action.href ?? "", /^\/local/, phrase);
      }
      assert.doesNotMatch(action.href ?? "", /marketplace/i, phrase);
      assert.equal(extractMarketplaceSearchQuery(phrase), null, phrase);
    });
  }
});

describe("voice-nav section deep-link helpers", () => {
  it("builds section URLs for services and rentals", () => {
    assert.equal(marketplaceSectionHref("services"), "/marketplace?section=services");
    assert.equal(marketplaceSectionHref("rentals"), "/marketplace?section=rentals");
    assert.equal(marketplaceSectionHref("all"), "/marketplace");
  });

  it("keeps product search and Ask Leafy working beside section opens", () => {
    const search = parseVoiceNavCommand("Search for bamboo toothbrush");
    assert.equal(search.type, "search_marketplace");
    assert.equal(search.query, "bamboo toothbrush");

    const leafy = parseVoiceNavCommand("Ask Leafy");
    assert.equal(leafy.type, "open");
    assert.equal(leafy.href, "/recommend");

    const market = parseVoiceNavCommand("go to marketplace");
    assert.equal(market.type, "open");
    assert.equal(market.href, "/marketplace");
  });
});
