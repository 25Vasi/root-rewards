/**
 * Shared feature registry for site voice help.
 * Used by both navigation (“open …”) and explanations (“what is …”)
 * so routes and copy stay in sync.
 */

export type VoiceFeatureInfo = {
  id: string;
  name: string;
  href: string;
  /** Spoken / ASR-friendly aliases (lowercase, no punctuation). */
  aliases: readonly string[];
  /** Short warm description shown/spoken for explain intents. */
  description: string;
  /**
   * Extra subjects for “how do I …” questions
   * (e.g. “sell something”, “fund a cause”).
   */
  howToSubjects?: readonly string[];
};

/**
 * Canonical Forest Buddies features voice help can open or explain.
 * Routes match the live app nav (main-nav / leafy hub / dashboard).
 */
export const VOICE_FEATURES: readonly VoiceFeatureInfo[] = [
  {
    id: "buy-local",
    name: "Buy Local",
    href: "/local",
    aliases: [
      "buy local",
      "by local",
      "bye local",
      "buy locally",
      "shop local",
      "shopping local",
      "shopping locally",
      "local",
    ],
    description:
      "Buy Local helps you find nearby stores and makers for ingredients or parts — then you can confirm in person.",
    howToSubjects: ["buy local", "shop local", "find local stores"],
  },
  {
    id: "kitchen",
    name: "Leafy Kitchen",
    href: "/kitchen",
    aliases: ["leafy kitchen", "kitchen", "leafie kitchen", "leafi kitchen"],
    description:
      "Leafy Kitchen lets you paste a recipe, get an aisle-sorted shopping list, and shop local or online in minutes.",
  },
  {
    id: "parts",
    name: "Leafy Parts",
    href: "/parts",
    aliases: [
      "leafy parts",
      "parts",
      "leafy parts finder",
      "parts finder",
      "leafie parts",
      "leafi parts",
    ],
    description:
      "Leafy Parts helps you identify car and bike parts, compare options, and try local recyclers first.",
  },
  {
    id: "ask-leafy",
    name: "Ask Leafy",
    href: "/recommend",
    aliases: [
      "ask leafy",
      "ask leafie",
      "ask leafi",
      "ask leaf",
      "leafy",
      "leafie",
      "leafi",
      "recommender",
      "recommend",
      "snap search",
      "photo search",
    ],
    description:
      "Ask Leafy lets you snap a product or ask a question — then get eco matches and friendly next steps.",
  },
  {
    id: "marketplace",
    name: "Marketplace",
    href: "/marketplace",
    aliases: ["marketplace", "market place", "the marketplace", "shop", "store"],
    description:
      "The Marketplace is where you browse and buy sustainable finds from Forest Buddies sellers.",
  },
  {
    id: "dashboard",
    name: "Dashboard",
    href: "/dashboard",
    aliases: ["dashboard", "my dashboard", "account overview", "overview"],
    description:
      "Your dashboard is the overview of your Forest Buddies account — impact, membership, and quick links.",
  },
  {
    id: "cart",
    name: "Cart",
    href: "/cart",
    aliases: ["cart", "my cart", "basket", "my basket", "shopping cart"],
    description:
      "Your cart holds the items you’re ready to check out on Forest Buddies.",
  },
  {
    id: "sell",
    name: "Sell",
    href: "/seller",
    aliases: ["sell", "seller", "seller hub", "selling", "become a seller"],
    description:
      "Sell lets you list products and services on the marketplace and manage them from the seller hub.",
    howToSubjects: [
      "sell something",
      "sell a product",
      "sell products",
      "list a product",
      "list something",
      "become a seller",
      "start selling",
    ],
  },
  {
    id: "membership",
    name: "Membership",
    href: "/membership",
    aliases: [
      "membership",
      "my membership",
      "impact member",
      "impact membership",
    ],
    description:
      "Membership is Impact Member — a £5/mo plan that supports partner programmes and the Forest Buddies platform.",
  },
  {
    id: "impact",
    name: "Your impact",
    href: "/dashboard/impact",
    aliases: [
      "impact",
      "my impact",
      "your impact",
      "personal impact",
      "trees",
      "co2",
      "causes impact",
    ],
    description:
      "Your impact shows trees, CO₂, and cause support tied to your shopping and donations.",
  },
  {
    id: "my-forest",
    name: "My Forest",
    href: "/dashboard/my-forest",
    aliases: ["my forest", "forest", "saved recipes", "garage"],
    description:
      "My Forest keeps your saved recipes, garage parts, and favourite local places in one spot.",
  },
  {
    id: "donate",
    name: "Support a cause",
    href: "/donate",
    aliases: [
      "donate",
      "donation",
      "donations",
      "support a cause",
      "causes",
      "fund a cause",
      "fund impact",
      "cause funding",
    ],
    description:
      "Support a cause lets you fund partner programmes — trees, oceans, wildlife, learning, and more — with a donation.",
    howToSubjects: [
      "fund a cause",
      "fund impact",
      "donate",
      "support a cause",
      "give to a cause",
      "contribute to a cause",
    ],
  },
] as const;

/** Path → feature for “what can I do here?” context. */
export function findVoiceFeatureByPath(
  pathname: string | null | undefined
): VoiceFeatureInfo | null {
  if (!pathname) return null;
  const path = pathname.split("?")[0]?.replace(/\/$/, "") || "/";
  // Prefer longest href match (e.g. /dashboard/my-forest over /dashboard)
  let best: VoiceFeatureInfo | null = null;
  for (const feature of VOICE_FEATURES) {
    const href = feature.href.replace(/\/$/, "") || "/";
    if (path === href || path.startsWith(`${href}/`)) {
      if (!best || feature.href.length > best.href.length) best = feature;
    }
  }
  return best;
}

/** Match a spoken subject (already normalized) to a registry feature. */
export function findVoiceFeatureBySubject(
  subject: string
): VoiceFeatureInfo | null {
  const s = subject.trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return null;

  // Exact alias / how-to subject first
  for (const feature of VOICE_FEATURES) {
    for (const alias of feature.aliases) {
      if (s === alias) return feature;
    }
    for (const how of feature.howToSubjects ?? []) {
      if (s === how) return feature;
    }
  }

  // Subject contains alias (longer aliases first per feature)
  let best: { feature: VoiceFeatureInfo; len: number } | null = null;
  for (const feature of VOICE_FEATURES) {
    const candidates = [
      ...feature.aliases,
      ...(feature.howToSubjects ?? []),
    ].sort((a, b) => b.length - a.length);
    for (const alias of candidates) {
      if (s.includes(alias) || alias.includes(s)) {
        if (!best || alias.length > best.len) {
          best = { feature, len: alias.length };
        }
        break;
      }
    }
  }
  return best?.feature ?? null;
}

export const VOICE_SITE_OVERVIEW =
  "Forest Buddies helps you shop more sustainably — try Buy Local for nearby stores, Leafy Kitchen for recipes, Leafy Parts for car and bike parts, Ask Leafy for eco tips, or the Marketplace to browse finds. You can also Sell, check Your impact, open My Forest, or Support a cause.";
