/**
 * Site-wide voice navigation — short, reliable commands.
 * Separate from Ask Leafy shopping voice and Kitchen recipe dictation.
 *
 * Parser order (after filler strip):
 * 1. Help (voice command list)
 * 2. Gift / general shopping help (before explain + product search)
 * 3. Feature explanations (“what is / how does / explain …”)
 * 4. Specific opens + local/store intents
 * 5. Ask Leafy / Buy Local flexible aliases
 * 6. Marketplace product search
 * 7. Greetings (whole-utterance only)
 * 8. Unknown → friendly examples
 */

import {
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  speakFeedback,
  startListening,
  unlockSpeechSynthesis,
  type SpeechListenErrorMeta,
  type SpeechRecognitionHandle,
} from "@/lib/leafy-voice";
import {
  VOICE_FEATURES,
  VOICE_SITE_OVERVIEW,
  findVoiceFeatureByPath,
  findVoiceFeatureBySubject,
  type VoiceFeatureInfo,
} from "@/lib/voice-feature-registry";

export type VoiceNavPlace = {
  id: string;
  name: string;
  kind: "store" | "maker";
  distanceMi: number;
  distanceLabel: string;
  directionsUrl: string;
};

export type VoiceNavCommand =
  | { type: "open"; href: string; label: string }
  | {
      type: "explain";
      href: string;
      label: string;
      description: string;
    }
  | { type: "explain_here" }
  | {
      /** Gift ideas or open-ended shopping help — warm reply + navigate. */
      type: "shopping_help";
      href: string;
      kind: "gift" | "eco" | "recommend";
      status: string;
      speak: string;
    }
  | { type: "search_marketplace"; query: string }
  | { type: "find_local_stores"; focusQuery?: string }
  | { type: "nearest_distance" }
  | { type: "directions_nearest" }
  | { type: "how_far"; place: VoiceNavPlace }
  | { type: "directions_to"; place: VoiceNavPlace }
  | { type: "help" }
  | { type: "greeting" }
  | { type: "unknown"; transcript: string };

export const VOICE_NAV_HELP_LINES = [
  "Take me to Leafy Parts / Open Leafy Kitchen",
  "Go to Buy Local / Open the marketplace",
  "Show me Ask Leafy / Open membership",
  "Go to my dashboard / Open the cart / Take me to Sell",
  "Show my impact / Open My Forest",
  "What is Buy Local? / What does Leafy Kitchen do?",
  "How does Ask Leafy work? / Explain the marketplace",
  "How do I sell something? / How do I fund a cause?",
  "What can I do here?",
  "Help me find a gift / Show me gift ideas",
  "What can I buy as a gift? / I need a present",
  "Help me find something eco-friendly",
  "What should I buy? / Recommend something / Help me shop",
  "Search for bamboo toothbrush / Find reusable bottles",
  "Show me eco products",
  "Show services / Take me to renting",
  "Find local stores / Find me a store nearby",
  "Snap search / Photo search",
  "Where is Sainsbury’s near me? / Directions",
  "Help / What can I say?",
] as const;

/** Short welcome only — examples stay for help / unclear, not greetings. */
export const VOICE_NAV_GREETING_STATUS = "Hi! How can I help you today?";

export const VOICE_NAV_GREETING_SPOKEN = "Hi! How can I help you today?";

export const VOICE_NAV_HELP_SPOKEN =
  "Happy to help. You can open pages like Buy Local, Leafy Kitchen, Ask Leafy, Marketplace, Sell, or My Forest. Ask what a feature does, search for products, ask for gift ideas, or try Find local stores. Say Help anytime.";

/** Warm gift-help reply — marketplace browse + Ask Leafy tip. */
export const VOICE_NAV_GIFT_HELP_STATUS =
  "Happy to help with a present — here’s the marketplace gift browse. You can also Ask Leafy for tailored ideas.";

export const VOICE_NAV_GIFT_HELP_SPOKEN =
  "Happy to help with a present. I’m opening gift ideas on the marketplace — or say Ask Leafy if you’d like a personal recommendation.";

/** General eco shopping help — eco search + Ask Leafy tip. */
export const VOICE_NAV_ECO_HELP_STATUS =
  "Let’s find something eco-friendly — browsing the marketplace now. Ask Leafy if you want a personal suggestion.";

export const VOICE_NAV_ECO_HELP_SPOKEN =
  "Sure — opening eco-friendly finds on the marketplace. You can also Ask Leafy for a tailored tip.";

/** Open-ended shopping / recommendation → Ask Leafy. */
export const VOICE_NAV_RECOMMEND_HELP_STATUS =
  "Happy to help you pick something — opening Ask Leafy for friendly recommendations.";

export const VOICE_NAV_RECOMMEND_HELP_SPOKEN =
  "Happy to help. I’m opening Ask Leafy so we can find a good fit — you can also browse the marketplace anytime.";

/** Re-export registry for callers / tests. */
export {
  VOICE_FEATURES,
  VOICE_SITE_OVERVIEW,
  findVoiceFeatureByPath,
  findVoiceFeatureBySubject,
};

/** Friendly welcome when the whole utterance is a greeting (not a command). */
export const VOICE_NAV_GREETING_WORDS =
  "hi|hello|hey|hiya|howdy|greetings|yo|good\\s+(?:morning|afternoon|evening)";

const GREETING_TRAILING =
  "there|folks|everyone|everybody|friend|friends|forest(?:\\s+buddies)?|buddy|buddies|leafy|all|ya|you(?:\\s+all)?|team|guys|mate|pal";

const GREETING_UTTERANCE = new RegExp(
  `^(?:${VOICE_NAV_GREETING_WORDS})(?:\\s+(?:${GREETING_TRAILING}))*$`
);

/**
 * Speech-recognition friendly Leafy name.
 * Covers leafy / leafie / leafi / leafey / bare “leaf”, plus common mis-hearings.
 */
const LEAFY_NAME = String.raw`leaf(?:ey|y|ie|i)?|leavy|levy`;

/** Buy / by / bye local(ly) — ASR often hears “by local”. */
const BUY_LOCAL_PHRASE = String.raw`(?:buy|by|bye)\s*local(?:ly)?`;

/**
 * Navigation verbs + optional “me” / articles.
 * “Show me Ask Leafy” and “Open the marketplace” both match.
 */
const NAV_VERB = String.raw`(?:open|go\s+to|take\s+me\s+to|show(?:\s+me)?|visit|bring\s+up|navigate\s+to|use)`;
const NAV_ARTICLE = String.raw`(?:(?:the|my|our)\s+)?`;

/** Marketplace listing-type section deep links (Services / Rentals tabs). */
export type MarketplaceSectionId = "services" | "rentals" | "products" | "all";

/** Spoken phrases that mean Marketplace → Services (not Buy Local, not product search). */
const SERVICES_SECTION_PHRASE = String.raw`services?(?:\s+only)?`;

/** Spoken phrases that mean Marketplace → Rentals / Hire. */
const RENTALS_SECTION_PHRASE = String.raw`(?:rentals?|renting(?:\s+products?)?|rent|hire|hiring)`;

export function marketplaceSectionHref(section: MarketplaceSectionId): string {
  if (section === "all") return "/marketplace";
  return `/marketplace?section=${encodeURIComponent(section)}`;
}

const KNOWN_CHAINS =
  /\b(sainsbury'?s?|tesco|waitrose|asda|aldi|lidl|whole\s*foods|boots|marks?\s*(?:and|&)\s*spencer|m\s*&\s*s|target|walmart|trader\s*joe'?s?|costco|co-?op)\b/i;

const OPEN_TARGETS: Array<{
  href: string;
  label: string;
  patterns: RegExp[];
}> = [
  {
    href: "/kitchen",
    label: "Leafy Kitchen",
    patterns: [
      new RegExp(
        String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}(?:leafy\s*)?kitchen\b`
      ),
      /^(?:leafy\s*)?kitchen$/,
    ],
  },
  {
    href: "/parts",
    label: "Leafy Parts",
    patterns: [
      new RegExp(
        String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}(?:leafy\s*)?parts\b`
      ),
      /^(?:leafy\s*)?parts$/,
    ],
  },
  {
    // Kept after Kitchen/Parts so “Leafy Kitchen/Parts” never open Ask Leafy.
    href: "/recommend",
    label: "Ask Leafy",
    patterns: [
      new RegExp(
        String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}(?:ask\s+)?(?:${LEAFY_NAME})\b`
      ),
      new RegExp(String.raw`^(?:ask\s+)?(?:${LEAFY_NAME})$`),
      new RegExp(String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}recommend(?:er)?\b`),
      /\b(?:snap(?:\s*(?:and|&|n|n')\s*)?search|photo(?:\s*(?:and|&)\s*)?search|snap\s*(?:&|and)\s*match)\b/,
      /^(?:snap|photo)(?:\s+search)?$/,
    ],
  },
  {
    href: "/marketplace",
    label: "Marketplace",
    patterns: [
      new RegExp(
        String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}(?:market\s*place|marketplace)\b`
      ),
      /^(?:market\s*place|marketplace)$/,
    ],
  },
  // Services / Rentals before Buy Local so “local” never steals section opens.
  {
    href: marketplaceSectionHref("services"),
    label: "Services",
    patterns: [
      new RegExp(String.raw`^${SERVICES_SECTION_PHRASE}$`),
      new RegExp(
        String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}${SERVICES_SECTION_PHRASE}\b`
      ),
    ],
  },
  {
    href: marketplaceSectionHref("rentals"),
    label: "Rentals",
    patterns: [
      new RegExp(String.raw`^${RENTALS_SECTION_PHRASE}$`),
      new RegExp(
        String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}${RENTALS_SECTION_PHRASE}\b`
      ),
    ],
  },
  {
    href: "/local",
    label: "Buy Local",
    patterns: [
      // Bare “local” only at end — avoid hijacking “local services/renting”.
      new RegExp(
        String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}(?:${BUY_LOCAL_PHRASE})$`
      ),
      new RegExp(String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}local$`),
      new RegExp(String.raw`^(?:${BUY_LOCAL_PHRASE})$`),
      /^(?:shop|shopping)\s+local(?:ly)?$/,
      /\b(?:shop|shopping)\s+local(?:ly)?\b/,
      /^open\s+local$/,
    ],
  },
  {
    href: "/dashboard",
    label: "Dashboard",
    patterns: [
      new RegExp(
        String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}(?:dashboard|account\s+overview|overview)\b`
      ),
      /^(?:my\s+)?dashboard$/,
      /^account\s+overview$/,
    ],
  },
  {
    href: "/cart",
    label: "Cart",
    patterns: [
      new RegExp(
        String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}(?:cart|basket|shopping\s+cart)\b`
      ),
      /^(?:cart|basket|shopping\s+cart)$/,
    ],
  },
  {
    href: "/seller",
    label: "Sell",
    patterns: [
      new RegExp(
        String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}(?:sell|seller(?:\s+hub)?|selling)\b`
      ),
      /^(?:sell|seller(?:\s+hub)?|selling|become\s+a\s+seller)$/,
    ],
  },
  {
    href: "/membership",
    label: "Membership",
    patterns: [
      new RegExp(
        String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}(?:membership|impact\s+member(?:ship)?)\b`
      ),
      /^(?:membership|impact\s+member(?:ship)?)$/,
    ],
  },
  {
    href: "/dashboard/impact",
    label: "Your impact",
    patterns: [
      new RegExp(
        String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}(?:(?:my|your|the)\s+)?impact\b`
      ),
      /^(?:(?:my|your)\s+)?impact$/,
      /^show\s+(?:me\s+)?(?:my\s+)?impact$/,
    ],
  },
  {
    href: "/dashboard/my-forest",
    label: "My Forest",
    patterns: [
      new RegExp(
        String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}(?:my\s+)?forest\b`
      ),
      /^(?:my\s+)?forest$/,
    ],
  },
  {
    href: "/donate",
    label: "Support a cause",
    patterns: [
      new RegExp(
        String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}(?:donate|donation|support(?:\s+a)?\s+cause)\b`
      ),
      /^(?:donate|support(?:\s+a)?\s+cause)$/,
      /\bfund\s+(?:impact|a\s+cause)\b/,
    ],
  },
];

const FOCUS_KEY = "fb-voice-nav-focus";

let placesCache: VoiceNavPlace[] = [];

export type VoiceNavFocusPayload = {
  /** Name / chain query to match on Buy Local */
  query?: string;
  placeId?: string;
  kind?: "store" | "maker";
  intent: "nearest" | "named" | "browse" | "directions";
  /** Pre-built confirmation when we already know the match */
  confirmation?: string;
};

export function setVoiceNavPlaces(places: VoiceNavPlace[]) {
  placesCache = [...places].sort((a, b) => a.distanceMi - b.distanceMi);
}

export function getVoiceNavPlaces(): VoiceNavPlace[] {
  return placesCache;
}

export function setVoiceNavFocusPayload(payload: VoiceNavFocusPayload | null) {
  if (typeof window === "undefined") return;
  try {
    if (!payload) sessionStorage.removeItem(FOCUS_KEY);
    else sessionStorage.setItem(FOCUS_KEY, JSON.stringify(payload));
    window.dispatchEvent(new Event("fb-voice-nav-focus"));
  } catch {
    // ignore
  }
}

/** @deprecated prefer setVoiceNavFocusPayload */
export function setVoiceNavFocusQuery(query: string | null) {
  if (!query?.trim()) {
    setVoiceNavFocusPayload(null);
    return;
  }
  setVoiceNavFocusPayload({ query: query.trim(), intent: "named" });
}

export function consumeVoiceNavFocusPayload(): VoiceNavFocusPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(FOCUS_KEY);
    sessionStorage.removeItem(FOCUS_KEY);
    if (!raw) return null;
    // Legacy: plain string query
    if (!raw.startsWith("{")) {
      return { query: raw.trim(), intent: "named" };
    }
    const parsed = JSON.parse(raw) as VoiceNavFocusPayload;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

/** @deprecated prefer consumeVoiceNavFocusPayload */
export function consumeVoiceNavFocusQuery(): string | null {
  return consumeVoiceNavFocusPayload()?.query ?? null;
}

function storeMatchConfirmation(place: VoiceNavPlace): string {
  return `Found it — ${place.name} is about ${place.distanceLabel} away`;
}

function storeMatchSpoken(place: VoiceNavPlace): string {
  return `${place.name} is about ${place.distanceLabel} away.`;
}
const NEARBY_STORES_FALLBACK =
  "Here are nearby stores on Buy Local — take a look whenever you’re ready.";

function normalizeTranscript(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^\w\s']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Strip polite / navigation filler so “please can you open cart” still matches.
 * Does not strip product/search content words.
 */
export function stripVoiceCommandFiller(transcript: string): string {
  let t = normalizeTranscript(transcript);
  if (!t) return t;

  // Leading politeness / soft requests
  t = t.replace(
    /^(?:(?:please|kindly)\s+)*(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?)+/g,
    ""
  );
  t = t.replace(/^(?:please|kindly)\s+/g, "");
  t = t.replace(/^(?:i\s+)?(?:wanna|want to|need to|would like to)\s+/g, "");

  // Trailing please / thanks
  t = t.replace(/\s+(?:please|thanks|thank you)$/g, "");

  return t.replace(/\s+/g, " ").trim();
}

/**
 * True when the whole utterance is a greeting (word-boundary safe).
 * Does not match substrings inside other words (e.g. "this") or real commands.
 */
export function isGreetingUtterance(transcript: string): boolean {
  const t = normalizeTranscript(transcript);
  if (!t) return false;
  return GREETING_UTTERANCE.test(t);
}

/**
 * After a greeting we re-arm the mic while TTS may still be audible. The mic
 * can hear our own welcome ("Hi! How can I help you today?") and that parses
 * as unknown → examples. Treat near-matches of the spoken welcome as echo.
 */
export function isLikelyVoiceGreetingEcho(
  transcript: string,
  spoken: string = VOICE_NAV_GREETING_SPOKEN
): boolean {
  const t = normalizeTranscript(transcript);
  const s = normalizeTranscript(spoken);
  if (!t || !s) return false;
  if (t === s) return true;
  if (t.includes(s) || s.includes(t)) {
    // Require enough words so short real commands are never treated as echo.
    return t.split(" ").filter(Boolean).length >= 3;
  }
  return false;
}
function stripFiller(name: string): string {
  return name
    .replace(
      /\b(near me|nearby|please|the|a|an|store|shop|supermarket|closest|nearest)\b/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
}

function explainCommandFromFeature(feature: VoiceFeatureInfo): VoiceNavCommand {
  return {
    type: "explain",
    href: feature.href,
    label: feature.name,
    description: feature.description,
  };
}

/**
 * Light politeness strip that keeps “I need / I want / help me …” so gift
 * and shopping-help phrases stay recognizable.
 */
function stripPoliteOnly(transcript: string): string {
  let t = normalizeTranscript(transcript);
  if (!t) return t;
  t = t.replace(
    /^(?:(?:please|kindly)\s+)*(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?)+/g,
    ""
  );
  t = t.replace(/^(?:please|kindly)\s+/g, "");
  t = t.replace(/\s+(?:please|thanks|thank you)$/g, "");
  return t.replace(/\s+/g, " ").trim();
}

/** True when the utterance is about gifts / presents (not a named product). */
export function isGiftShoppingIntent(transcript: string): boolean {
  const t = stripPoliteOnly(transcript);
  if (!t) return false;

  // Explicit gift / present / birthday language
  if (
    /\b(?:gifts?|presents?|birthday\s+presents?|gift\s+ideas?|present\s+ideas?)\b/.test(
      t
    )
  ) {
    return true;
  }

  // “something for a friend / my mum” style present requests
  if (
    /\bsomething\s+for\s+(?:a\s+)?(?:friend|friends|mum|mom|mother|dad|father|sister|brother|partner|wife|husband|colleague|coworker|kid|child|children|them|him|her|someone)\b/.test(
      t
    )
  ) {
    return true;
  }

  // “buy a present for someone” / “help me buy a present”
  if (
    /\b(?:buy|find|get|looking\s+for|need|want)\b.*\b(?:gifts?|presents?)\b/.test(
      t
    ) ||
    /\b(?:gifts?|presents?)\b.*\b(?:for|ideas?)\b/.test(t)
  ) {
    return true;
  }

  return false;
}

/** Open-ended shopping help that suits Ask Leafy better than a product search. */
export function isOpenEndedShoppingIntent(transcript: string): boolean {
  const t = stripPoliteOnly(transcript);
  if (!t) return false;

  // Gift language is handled separately
  if (isGiftShoppingIntent(t)) return false;

  return (
    /^what should i (?:buy|get)(?:\s+as\s+a\s+gift)?$/.test(t) ||
    /^what(?:'s| is) a good (?:gift|present|buy|thing\s+to\s+buy)$/.test(t) ||
    /^recommend(?:\s+me)?\s+(?:something|a\s+(?:gift|present|product))$/.test(
      t
    ) ||
    /^suggest(?:\s+me)?\s+(?:something|a\s+(?:gift|present))$/.test(t) ||
    /^(?:i\s+)?(?:want|wanna|need)\s+to\s+buy\s+something$/.test(t) ||
    /^help me shop(?:ping)?$/.test(t) ||
    /^(?:i(?:'m| am)\s+)?looking for ideas$/.test(t) ||
    /^help me (?:choose|pick|decide)(?:\s+something)?$/.test(t) ||
    /^any (?:ideas|recommendations|suggestions)$/.test(t)
  );
}

/** General eco shopping help (not a specific “show me eco products” search). */
export function isEcoShoppingHelpIntent(transcript: string): boolean {
  const t = stripPoliteOnly(transcript);
  if (!t) return false;

  // Keep “Show me eco products” as normal product search
  if (
    /^(?:search(?:\s+for)?|look(?:\s+for)?|find|show(?:\s+me)?|get(?:\s+me)?)\s+eco(?:\s+friendly)?\s+products?$/.test(
      t
    )
  ) {
    return false;
  }

  return (
    /\bhelp me find something eco(?:[-\s]?friendly)?\b/.test(t) ||
    /\b(?:find|looking for|need|want)\s+something\s+eco(?:[-\s]?friendly)?\b/.test(
      t
    ) ||
    /^something eco(?:[-\s]?friendly)?$/.test(t) ||
    /^help me (?:shop|find)(?:\s+something)?\s+eco(?:[-\s]?friendly)?$/.test(t)
  );
}

/**
 * Gift / general shopping help — must run before feature explanations and
 * product search so “a present for someone” is never searched as a product
 * and “What can I buy as a gift?” is never treated as a feature explanation.
 */
export function matchShoppingHelpIntent(
  transcript: string
): VoiceNavCommand | null {
  const t = stripPoliteOnly(transcript);
  if (!t) return null;

  // Bare “help” stays voice-command help (handled earlier)
  if (/^help$/.test(t)) return null;

  if (isGiftShoppingIntent(t)) {
    return {
      type: "shopping_help",
      href: marketplaceSearchHref("gift"),
      kind: "gift",
      status: VOICE_NAV_GIFT_HELP_STATUS,
      speak: VOICE_NAV_GIFT_HELP_SPOKEN,
    };
  }

  if (isEcoShoppingHelpIntent(t)) {
    return {
      type: "shopping_help",
      href: marketplaceSearchHref("eco-friendly"),
      kind: "eco",
      status: VOICE_NAV_ECO_HELP_STATUS,
      speak: VOICE_NAV_ECO_HELP_SPOKEN,
    };
  }

  if (isOpenEndedShoppingIntent(t)) {
    return {
      type: "shopping_help",
      href: "/recommend",
      kind: "recommend",
      status: VOICE_NAV_RECOMMEND_HELP_STATUS,
      speak: VOICE_NAV_RECOMMEND_HELP_SPOKEN,
    };
  }

  return null;
}

/**
 * Explanation intents — must run before navigation / product search so
 * “what is Buy Local” explains rather than opens or searches.
 * Gift / shopping-help phrases are excluded (matched earlier).
 */
export function matchExplainIntent(transcript: string): VoiceNavCommand | null {
  const t = stripVoiceCommandFiller(transcript);
  if (!t) return null;

  // Never treat gift / shopping-help as a feature explanation
  // (“What can I buy as a gift?” must not land here).
  if (
    isGiftShoppingIntent(transcript) ||
    isEcoShoppingHelpIntent(transcript) ||
    isOpenEndedShoppingIntent(transcript) ||
    /\b(?:gift|present|buy as a gift|something to buy)\b/.test(t)
  ) {
    return null;
  }

  // Context / overview — not the voice-command help list
  if (
    /^what can i do(?:\s+here)?$/.test(t) ||
    /^what(?:'s| is) (?:this|this page|the site|forest buddies)$/.test(t) ||
    /^tell me (?:about )?(?:this(?: page)?|the site)$/.test(t)
  ) {
    return { type: "explain_here" };
  }

  // How-do-I how-tos (sell / fund a cause / …)
  const howDoI = t.match(/^how do i\s+(.+?)(?:\s+please)?$/);
  if (howDoI?.[1]) {
    const feature = findVoiceFeatureBySubject(howDoI[1]);
    if (feature) return explainCommandFromFeature(feature);
  }

  // what does X do / what is X for / how does X work / explain X / tell me about X
  const explainMatchers: RegExp[] = [
    /^what does\s+(.+?)(?:\s+do)?$/,
    /^what(?:'s| is)\s+(.+?)(?:\s+for)?$/,
    /^what are\s+(.+?)(?:\s+for)?$/,
    /^how does\s+(.+?)(?:\s+work)?$/,
    /^explain(?:\s+to me)?(?:\s+the)?\s+(.+)$/,
    /^tell me about(?:\s+the)?\s+(.+)$/,
    /^describe(?:\s+the)?\s+(.+)$/,
  ];

  for (const re of explainMatchers) {
    const m = t.match(re);
    if (!m?.[1]) continue;
    const subject = m[1]
      .replace(/\b(?:do|work|for|mean|about|please)\b$/g, "")
      .replace(/^(?:the|a|an|my|our)\s+/, "")
      .trim();
    if (!subject) continue;
    // “what can I buy …” is shopping help, not a feature subject
    if (/^can i\b/.test(subject) || /\b(?:gift|present)\b/.test(subject)) {
      continue;
    }
    const feature = findVoiceFeatureBySubject(subject);
    if (feature) return explainCommandFromFeature(feature);
  }

  return null;
}

/** Build the marketplace search results URL for a spoken query. */
export function marketplaceSearchHref(query: string): string {
  const q = query.trim();
  return `/marketplace?q=${encodeURIComponent(q)}`;
}

/** True when the utterance should open Marketplace filtered to Services. */
export function isMarketplaceServicesIntent(transcript: string): boolean {
  const t = stripVoiceCommandFiller(transcript);
  if (!t) return false;
  return (
    new RegExp(String.raw`^${SERVICES_SECTION_PHRASE}$`).test(t) ||
    new RegExp(
      String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}${SERVICES_SECTION_PHRASE}\b`
    ).test(t)
  );
}

/** True when the utterance should open Marketplace filtered to Rentals. */
export function isMarketplaceRentalsIntent(transcript: string): boolean {
  const t = stripVoiceCommandFiller(transcript);
  if (!t) return false;
  return (
    new RegExp(String.raw`^${RENTALS_SECTION_PHRASE}$`).test(t) ||
    new RegExp(
      String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}${RENTALS_SECTION_PHRASE}\b`
    ).test(t)
  );
}

/**
 * Genuine nearby / local-store phrasing for Buy Local — not “local” as a
 * substring inside unrelated words, and not services/renting navigation.
 */
export function isLocalStoreFindIntent(transcript: string): boolean {
  const t = stripVoiceCommandFiller(transcript);
  if (!t) return false;
  if (isMarketplaceServicesIntent(t) || isMarketplaceRentalsIntent(t)) {
    return false;
  }
  return (
    /how far.*(nearest|closest).*(store|shop|maker|place)/.test(t) ||
    /(nearest|closest)\s+(store|shop|maker).*(how far|distance)/.test(t) ||
    /^(how far is the nearest store)$/.test(t) ||
    /^(nearest|closest)\s+(store|shop|maker)s?$/.test(t) ||
    /^(find|show|get)(?:\s+me)?(?:\s+(?:a|the))?\s+(?:nearest|closest)\s+(?:store|shop)/.test(
      t
    ) ||
    /\b(find|show|search|get)(?:\s+me)?(?:\s+(?:a|the))?\s+(local\s+)?(stores?|makers?|shops?)\b/.test(
      t
    ) ||
    /\bnearby\s+(stores?|shops?)\b/.test(t) ||
    /\b(stores?|shops?)\s+nearby\b/.test(t) ||
    /\b(?:a\s+)?(?:store|shop)\s+(?:nearby|near\s+me)\b/.test(t) ||
    /\blocal\s+(stores?|shops?)(?:\s+near\s+me)?$/.test(t) ||
    /^(?:stores?|shops?)\s+near\s+me$/.test(t) ||
    t === "find local stores" ||
    t === "local stores" ||
    t === "local shops"
  );
}

/**
 * Extract a product search term from natural voice requests.
 * Returns null when the utterance is not a search intent or has no usable term.
 */
export function extractMarketplaceSearchQuery(
  transcript: string
): string | null {
  const t = stripVoiceCommandFiller(transcript);
  if (!t) return null;

  // Never steal local-store / Buy Local / section phrasing that belongs elsewhere
  if (
    isLocalStoreFindIntent(t) ||
    isMarketplaceServicesIntent(t) ||
    isMarketplaceRentalsIntent(t) ||
    isBuyLocalIntent(t) ||
    new RegExp(
      String.raw`\b(?:local\s+(?:stores?|shops?)|nearest|closest|near me|directions?|${BUY_LOCAL_PHRASE}|shop(?:ping)?\s+local(?:ly)?|(?:stores?|shops?)\s+nearby|(?:a\s+)?(?:store|shop)\s+(?:nearby|near\s+me))\b`
    ).test(t) ||
    KNOWN_CHAINS.test(t)
  ) {
    return null;
  }

  // Never treat Leafy / snap-search / kitchen / parts opens as product search.
  // Bare “leaf” alone is allowed in product terms (e.g. “leaf blower”);
  // only Ask-Leafy-shaped “ask leaf” / leafy / leafie block search.
  if (
    new RegExp(
      String.raw`\bask\s+(?:${LEAFY_NAME})\b|\b(?:leaf(?:ey|y|ie|i)|leavy|levy)\b|\b(?:leafy\s*)?(?:kitchen|parts)\b|\brecommend(?:er)?\b|\bsnap\b|\bphoto\s+search\b`
    ).test(t)
  ) {
    return null;
  }

  // Gift / shopping-help intents must not become product searches
  // (“show me gift ideas”, “help me buy a present for someone”).
  if (
    isGiftShoppingIntent(transcript) ||
    isEcoShoppingHelpIntent(transcript) ||
    isOpenEndedShoppingIntent(transcript)
  ) {
    return null;
  }

  // Known feature open phrases must not become product search
  // (“show me Ask Leafy” / “show me membership” etc.)
  for (const feature of VOICE_FEATURES) {
    for (const alias of feature.aliases) {
      if (
        new RegExp(
          String.raw`^(?:search(?:\s+for)?|look(?:\s+for)?|find|show(?:\s+me)?|get(?:\s+me)?)\s+(?:the\s+|my\s+)?${alias.replace(/\s+/g, "\\s+")}$`
        ).test(t)
      ) {
        return null;
      }
    }
  }

  const intentPatterns: RegExp[] = [
    /^(?:search(?:\s+for)?|look(?:\s+for)?|find|show(?:\s+me)?|get(?:\s+me)?)\s+(.+)$/,
    /^(?:i\s+)?(?:want|need|wanna)\s+(.+)$/,
    /^(?:do\s+you\s+have|have\s+you\s+got|got\s+any)\s+(.+)$/,
    /^(?:buy|purchase|shop\s+for)\s+(.+)$/,
  ];

  let rawTerm: string | null = null;
  for (const re of intentPatterns) {
    const m = t.match(re);
    if (m?.[1]?.trim()) {
      rawTerm = m[1].trim();
      break;
    }
  }
  if (!rawTerm) return null;

  const cleaned = cleanMarketplaceSearchTerm(rawTerm);
  return cleaned || null;
}

/** Strip filler words from an extracted search phrase. */
export function cleanMarketplaceSearchTerm(raw: string): string {
  const stop = new Set([
    "a",
    "an",
    "the",
    "some",
    "any",
    "for",
    "me",
    "us",
    "please",
    "now",
    "product",
    "products",
    "item",
    "items",
    "thing",
    "things",
    "listing",
    "listings",
    "something",
  ]);
  return normalizeTranscript(raw)
    .split(/\s+/)
    .filter((w) => w && !stop.has(w))
    .join(" ")
    .trim();
}

/** Flexible Ask Leafy / snap-search open intents (after other specific commands). */
export function isAskLeafyIntent(transcript: string): boolean {
  const t = stripVoiceCommandFiller(transcript);
  if (!t) return false;

  // Kitchen / Parts win elsewhere — do not treat as Ask Leafy
  if (/\b(?:leafy\s*)?(?:kitchen|parts)\b/.test(t)) return false;

  const leafy = LEAFY_NAME;
  const openOrTalk = String.raw`(?:${NAV_VERB}|talk\s+to|speak\s+(?:to|with)|chat\s+with)`;
  return (
    new RegExp(
      String.raw`\b${openOrTalk}\s+${NAV_ARTICLE}(?:ask\s+)?(?:${leafy})\b`
    ).test(t) ||
    new RegExp(
      String.raw`\bask\s+(?:${leafy})(?:\s+a\s+question)?\b`
    ).test(t) ||
    new RegExp(String.raw`^(?:ask\s+)?(?:${leafy})$`).test(t) ||
    new RegExp(String.raw`\b${NAV_VERB}\s+${NAV_ARTICLE}recommend(?:er)?\b`).test(
      t
    ) ||
    /^recommend(?:er)?$/.test(t) ||
    /\b(?:snap(?:\s*(?:and|&|n|n')\s*)?search|photo(?:\s*(?:and|&)\s*)?search|snap\s*(?:&|and)\s*match)\b/.test(
      t
    ) ||
    /^(?:snap|photo)(?:\s+search)?$/.test(t)
  );
}

/** True when the utterance should open Buy Local (/local), not marketplace search. */
export function isBuyLocalIntent(transcript: string): boolean {
  const t = stripVoiceCommandFiller(transcript);
  if (!t) return false;
  return (
    new RegExp(String.raw`\b(?:${BUY_LOCAL_PHRASE})\b`).test(t) ||
    /\b(?:shop|shopping)\s+local(?:ly)?\b/.test(t) ||
    new RegExp(String.raw`^${NAV_VERB}\s+${NAV_ARTICLE}local$`).test(t)
  );
}

/** Score how well a spoken query matches a place name (higher is better). */
export function scorePlaceNameMatch(query: string, name: string): number {
  const q = normalizeTranscript(stripFiller(query));
  const n = normalizeTranscript(name);
  if (!q || !n) return 0;
  if (n === q) return 100;
  if (n.startsWith(q) || q.startsWith(n)) return 92;
  if (n.includes(q)) return 85;
  if (q.includes(n) && n.length >= 4) return 80;
  const tokens = q.split(" ").filter((tok) => tok.length > 2);
  if (tokens.length === 0) return 0;
  const hits = tokens.filter((tok) => n.includes(tok)).length;
  if (hits === 0) return 0;
  return (hits / tokens.length) * 70;
}

/** Pick a single best name match — ignores weak runners-up. */
export function pickBestNamedMatch<T extends { id: string; name: string }>(
  query: string,
  items: T[],
  minScore = 48
): T | null {
  if (!query.trim() || items.length === 0) return null;
  let best: T | null = null;
  let bestScore = 0;
  for (const item of items) {
    const score = scorePlaceNameMatch(query, item.name);
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  if (!best || bestScore < minScore) return null;
  return best;
}

function matchPlaceByName(
  query: string,
  places: VoiceNavPlace[]
): VoiceNavPlace | null {
  return pickBestNamedMatch(query, places, 40);
}

/** True when the phrase is a site navigation command (not a product question). */
export function isSiteNavigationCommand(
  transcript: string,
  places: VoiceNavPlace[] = getVoiceNavPlaces()
): boolean {
  return parseVoiceNavCommand(transcript, places).type !== "unknown";
}

/**
 * Parse navigation intents only (no greeting). Used so greetings never win
 * over a real command that happens to include a greeting word.
 *
 * Order: help → gift/shopping help → explanations → open pages →
 * local/store intents → Ask Leafy / Buy Local → marketplace search → unknown.
 */
function parseVoiceNavCommandCore(
  t: string,
  transcript: string,
  places: VoiceNavPlace[]
): VoiceNavCommand {
  // Voice-command help — keep distinct from “what can I do here?”
  if (
    /^(help|what can i say|commands|voice help|options|what can you do|examples|show(?:\s+me)?(?:\s+the)?\s+commands|show(?:\s+me)?(?:\s+the)?\s+examples|list(?:\s+the)?\s+commands|list(?:\s+the)?\s+examples)$/.test(
      t
    ) ||
    t.includes("what can i say") ||
    t.includes("voice help") ||
    t.includes("show commands") ||
    t.includes("show examples") ||
    t.includes("list commands") ||
    (t.includes("what can you do") && !/\bhere\b/.test(t))
  ) {
    return { type: "help" };
  }

  // Gift / shopping help before explanations and product search.
  // Use the original transcript so “I need a present” is not reduced to
  // “a present” by want/need filler stripping.
  const shoppingHelp = matchShoppingHelpIntent(transcript);
  if (shoppingHelp) return shoppingHelp;

  // Explanations before navigation / search
  const explained = matchExplainIntent(t);
  if (explained) return explained;

  for (const target of OPEN_TARGETS) {
    if (target.patterns.some((re) => re.test(t))) {
      return { type: "open", href: target.href, label: target.label };
    }
  }

  // Distance-to-nearest phrasing (still Buy Local)
  if (
    /how far.*(nearest|closest).*(store|shop|maker|place)/.test(t) ||
    /(nearest|closest)\s+(store|shop|maker).*(how far|distance)/.test(t) ||
    /^(how far is the nearest store)$/.test(t)
  ) {
    return { type: "nearest_distance" };
  }

  // Nearby / local-store finds → Buy Local (before marketplace search).
  // Must not catch services/renting (those are OPEN_TARGETS above).
  if (isLocalStoreFindIntent(t)) {
    return { type: "find_local_stores" };
  }

  // Buy Local page aliases that are not store-find phrasing
  if (isBuyLocalIntent(t)) {
    return { type: "open", href: "/local", label: "Buy Local" };
  }

  const whereNearMe = t.match(
    /(?:where (?:is|are)|find|locate|show me)\s+(.+?)(?:\s+near me)?$/
  );
  if (whereNearMe?.[1] && (/\bnear me\b/.test(t) || KNOWN_CHAINS.test(t))) {
    const focus = stripFiller(whereNearMe[1]);
    // Do not treat “services” / “renting” leftovers as store names.
    if (
      focus &&
      !isMarketplaceServicesIntent(focus) &&
      !isMarketplaceRentalsIntent(focus)
    ) {
      const place = matchPlaceByName(focus, places);
      if (place) return { type: "how_far", place };
      return { type: "find_local_stores", focusQuery: focus };
    }
  }

  if (KNOWN_CHAINS.test(t) && /\b(near me|nearby|local|find|where)\b/.test(t)) {
    const chain = t.match(KNOWN_CHAINS)?.[0];
    if (chain) {
      const place = matchPlaceByName(chain, places);
      if (place) return { type: "how_far", place };
      return { type: "find_local_stores", focusQuery: chain };
    }
  }

  const howFarMatch = t.match(
    /(?:how far (?:away )?is|what(?:'s| is) the distance to)\s+(.+)/
  );
  if (howFarMatch?.[1]) {
    const place = matchPlaceByName(howFarMatch[1], places);
    if (place) return { type: "how_far", place };
    const focus = stripFiller(howFarMatch[1]);
    if (focus) return { type: "find_local_stores", focusQuery: focus };
  }

  const directionsToMatch = t.match(
    /(?:directions?|navigate|take me)\s+to\s+(.+)/
  );
  if (directionsToMatch?.[1]) {
    // Avoid stealing “take me to cart/marketplace/services/renting…” —
    // those already matched OPEN_TARGETS. Remaining “directions/take me to
    // [store]” goes to Buy Local. Never treat section words as store focus.
    const dest = stripVoiceCommandFiller(directionsToMatch[1]);
    if (
      isMarketplaceServicesIntent(dest) ||
      isMarketplaceRentalsIntent(dest) ||
      isMarketplaceServicesIntent(`take me to ${dest}`) ||
      isMarketplaceRentalsIntent(`take me to ${dest}`)
    ) {
      // Should have matched OPEN_TARGETS; fall through rather than Buy Local.
    } else {
      const place = matchPlaceByName(directionsToMatch[1], places);
      if (place) return { type: "directions_to", place };
      const focus = stripFiller(directionsToMatch[1]);
      if (
        focus &&
        !new RegExp(String.raw`^(?:${SERVICES_SECTION_PHRASE}|${RENTALS_SECTION_PHRASE})$`).test(
          focus
        )
      ) {
        return { type: "find_local_stores", focusQuery: focus };
      }
    }
  }

  if (
    /^(directions?|get directions?|navigate)$/.test(t) ||
    /\b(directions?|navigate)\s+(please|now)?$/.test(t)
  ) {
    return { type: "directions_nearest" };
  }

  // Ask Leafy after other specific commands (speech variants included)
  if (isAskLeafyIntent(t)) {
    return { type: "open", href: "/recommend", label: "Ask Leafy" };
  }

  // Product / marketplace search intents
  const searchQuery = extractMarketplaceSearchQuery(t);
  if (searchQuery) {
    return { type: "search_marketplace", query: searchQuery };
  }

  // Search-shaped but empty term → fall through to unknown/help list
  if (
    /^(?:search(?:\s+for)?|look(?:\s+for)?|find|show(?:\s+me)?|get(?:\s+me)?|i\s+(?:want|need)|do\s+you\s+have|buy)\s*$/.test(
      t
    ) ||
    /^(?:search(?:\s+for)?|look(?:\s+for)?|find|show(?:\s+me)?)\s+(?:some\s+)?(?:products?|items?)(?:\s+please)?$/.test(
      t
    )
  ) {
    return { type: "unknown", transcript };
  }

  return { type: "unknown", transcript };
}

/**
 * Parse a spoken phrase into a site navigation command.
 * Real commands are checked first; greetings only match when the whole
 * utterance is a greeting (optional friendly trailing words).
 */
export function parseVoiceNavCommand(
  transcript: string,
  places: VoiceNavPlace[] = getVoiceNavPlaces()
): VoiceNavCommand {
  const normalized = normalizeTranscript(transcript);
  if (!normalized) return { type: "unknown", transcript };

  const t = stripVoiceCommandFiller(normalized);
  if (!t) return { type: "unknown", transcript };

  const command = parseVoiceNavCommandCore(t, transcript, places);
  if (command.type !== "unknown") return command;

  // Greetings: whole-utterance only (use original normalized text, not filler strip)
  if (GREETING_UTTERANCE.test(normalized)) {
    return { type: "greeting" };
  }

  return { type: "unknown", transcript };
}

export type VoiceNavActionResult = {
  status: string;
  speak?: string;
  href?: string;
  openUrl?: string;
  showHelp?: boolean;
  /**
   * Keep the voice panel open and re-arm listening after the reply
   * (e.g. greetings — welcome only, wait for the next command).
   */
  keepListening?: boolean;
  /** Soft offer to open a feature after explaining it (no auto-nav). */
  offerOpen?: { href: string; label: string };
  focusPayload?: VoiceNavFocusPayload;
};

export type VoiceNavResolveOptions = {
  pathname?: string | null;
};

function explainAction(
  description: string,
  offer: { href: string; label: string } | null
): VoiceNavActionResult {
  const offerLine = offer
    ? ` Want me to open ${offer.label}?`
    : "";
  const speakOffer = offer
    ? ` Want me to open ${offer.label} for you?`
    : "";
  return {
    status: `${description}${offerLine}`,
    speak: `${description}${speakOffer}`,
    offerOpen: offer
      ? { href: offer.href, label: `Open ${offer.label}` }
      : undefined,
  };
}

export function resolveVoiceNavAction(
  command: VoiceNavCommand,
  places: VoiceNavPlace[] = getVoiceNavPlaces(),
  opts?: VoiceNavResolveOptions
): VoiceNavActionResult {
  const nearest = places[0] ?? null;

  switch (command.type) {
    case "greeting":
      return {
        status: VOICE_NAV_GREETING_STATUS,
        speak: VOICE_NAV_GREETING_SPOKEN,
        showHelp: false,
        keepListening: true,
      };
    case "help":
      return {
        status: "Sure — here are handy voice commands you can try:",
        speak: VOICE_NAV_HELP_SPOKEN,
        showHelp: true,
      };
    case "explain":
      return explainAction(command.description, {
        href: command.href,
        label: command.label,
      });
    case "explain_here": {
      const here = findVoiceFeatureByPath(opts?.pathname);
      if (here) {
        return explainAction(
          `You’re on ${here.name}. ${here.description}`,
          { href: here.href, label: here.name }
        );
      }
      return explainAction(VOICE_SITE_OVERVIEW, null);
    }
    case "open":
      return {
        status: `Opening ${command.label} for you…`,
        speak: `Opening ${command.label} for you.`,
        href: command.href,
      };
    case "shopping_help":
      return {
        status: command.status,
        speak: command.speak,
        href: command.href,
      };
    case "search_marketplace": {
      const query = command.query.trim();
      const status = `Searching the marketplace for ${query}`;
      return {
        status,
        speak: status,
        href: marketplaceSearchHref(query),
      };
    }
    case "find_local_stores": {
      const focus = command.focusQuery?.trim();
      if (focus) {
        const place = matchPlaceByName(focus, places);
        if (place) {
          return {
            status: storeMatchConfirmation(place),
            speak: storeMatchSpoken(place),
            href: `/local#local-${place.kind}-${place.id}`,
            focusPayload: {
              query: focus,
              placeId: place.id,
              kind: place.kind,
              intent: "named",
              confirmation: storeMatchConfirmation(place),
            },
          };
        }
        return {
          status: NEARBY_STORES_FALLBACK,
          speak: NEARBY_STORES_FALLBACK,
          href: "/local#local-stores",
          focusPayload: { query: focus, intent: "named" },
        };
      }
      return {
        status: NEARBY_STORES_FALLBACK,
        speak: NEARBY_STORES_FALLBACK,
        href: "/local#local-stores",
        focusPayload: { intent: "browse" },
      };
    }
    case "nearest_distance":
      if (!nearest) {
        return {
          status: NEARBY_STORES_FALLBACK,
          speak: NEARBY_STORES_FALLBACK,
          href: "/local#local-stores",
          focusPayload: { intent: "nearest" },
        };
      }
      return {
        status: storeMatchConfirmation(nearest),
        speak: storeMatchSpoken(nearest),
        href: `/local#local-${nearest.kind}-${nearest.id}`,
        focusPayload: {
          query: nearest.name,
          placeId: nearest.id,
          kind: nearest.kind,
          intent: "nearest",
          confirmation: storeMatchConfirmation(nearest),
        },
      };
    case "directions_nearest":
      if (!nearest) {
        return {
          status: NEARBY_STORES_FALLBACK,
          speak: NEARBY_STORES_FALLBACK,
          href: "/local#local-stores",
          focusPayload: { intent: "directions" },
        };
      }
      return {
        status: `Opening directions to ${nearest.name} — about ${nearest.distanceLabel} away`,
        speak: `Sure — opening directions to ${nearest.name}.`,
        openUrl: nearest.directionsUrl,
        href: `/local#local-${nearest.kind}-${nearest.id}`,
        focusPayload: {
          query: nearest.name,
          placeId: nearest.id,
          kind: nearest.kind,
          intent: "directions",
          confirmation: storeMatchConfirmation(nearest),
        },
      };
    case "how_far":
      return {
        status: storeMatchConfirmation(command.place),
        speak: storeMatchSpoken(command.place),
        href: `/local#local-${command.place.kind}-${command.place.id}`,
        focusPayload: {
          query: command.place.name,
          placeId: command.place.id,
          kind: command.place.kind,
          intent: "named",
          confirmation: storeMatchConfirmation(command.place),
        },
      };
    case "directions_to":
      return {
        status: `Opening directions to ${command.place.name} — about ${command.place.distanceLabel} away`,
        speak: `Sure — opening directions to ${command.place.name}.`,
        openUrl: command.place.directionsUrl,
        href: `/local#local-${command.place.kind}-${command.place.id}`,
        focusPayload: {
          query: command.place.name,
          placeId: command.place.id,
          kind: command.place.kind,
          intent: "directions",
          confirmation: storeMatchConfirmation(command.place),
        },
      };
    case "unknown":
    default:
      return {
        status: `I didn’t quite catch “${command.transcript.trim()}”. No worries — try one of these:`,
        speak:
          "I didn’t quite catch that. You can say Help for examples, or try Open Buy Local.",
        showHelp: true,
      };
  }
}
export function confirmVoiceNav(
  text: string,
  opts?: {
    enabled?: boolean;
    onEnd?: () => void;
    onStart?: () => void;
  }
): void {
  if (opts?.enabled === false) {
    opts?.onEnd?.();
    return;
  }
  if (!isSpeechSynthesisSupported()) {
    // Graceful fallback: callers still show status text.
    opts?.onEnd?.();
    return;
  }
  speakFeedback(text, { onEnd: opts?.onEnd, onStart: opts?.onStart });
}

/**
 * Run a resolved site-nav action (navigate, open directions, focus store).
 * Explain offers do not navigate until the user taps the offer button.
 */
export function runVoiceNavAction(
  action: VoiceNavActionResult,
  opts: {
    pathname?: string | null;
    navigate: (href: string) => void;
    /** Fires when spoken reply ends (or immediately if TTS skipped/unavailable). */
    onSpeakEnd?: () => void;
    onSpeakStart?: () => void;
  }
): void {
  if (action.focusPayload) {
    setVoiceNavFocusPayload(action.focusPayload);
  }

  if (action.speak) {
    confirmVoiceNav(action.speak, {
      onEnd: opts.onSpeakEnd,
      onStart: opts.onSpeakStart,
    });
  } else {
    opts.onSpeakEnd?.();
  }

  if (action.openUrl && typeof window !== "undefined") {
    window.open(action.openUrl, "_blank", "noopener,noreferrer");
  }

  if (!action.href) return;

  const href = action.href;
  const hashIdx = href.indexOf("#");
  const pathWithQuery = hashIdx >= 0 ? href.slice(0, hashIdx) : href;
  const hash = hashIdx >= 0 ? href.slice(hashIdx + 1) : "";
  const path = pathWithQuery.split("?")[0] || pathWithQuery;
  const pathname = opts.pathname ?? "";

  if (path && path !== pathname) {
    opts.navigate(href);
    return;
  }

  // Same path — still navigate when query/hash changed (e.g. marketplace ?q=)
  if (pathWithQuery.includes("?") || pathWithQuery !== pathname) {
    opts.navigate(href);
    return;
  }

  if (hash && typeof document !== "undefined") {
    const el = document.getElementById(hash);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      window.history.replaceState(null, "", `#${hash}`);
      return;
    }
  }

  if (path) opts.navigate(href);
}

/** Parse transcript and run the matching site command (if any). */
export function handleSiteVoiceTranscript(
  transcript: string,
  opts: {
    pathname?: string | null;
    navigate: (href: string) => void;
    onSpeakEnd?: () => void;
    onSpeakStart?: () => void;
  }
): VoiceNavActionResult {
  const command = parseVoiceNavCommand(transcript, getVoiceNavPlaces());
  const action = resolveVoiceNavAction(command, getVoiceNavPlaces(), {
    pathname: opts.pathname,
  });
  runVoiceNavAction(action, opts);
  return action;
}

export {
  isSpeechRecognitionSupported,
  startListening,
  unlockSpeechSynthesis,
  type SpeechRecognitionHandle,
  type SpeechListenErrorMeta,
};
