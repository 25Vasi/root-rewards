/**
 * Ask Leafy ↔ Buy Local bridge.
 *
 * Maps vision categories/keywords into Buy Local URL filters, ranks nearest
 * stores for eco products, and builds deep-links that preserve city/radius.
 */

import {
  deriveStoreFilterBucket,
  type NearbyStore,
  type StoreFilterBucket,
} from "@/lib/local-commerce";

/** Removable Buy Local filter chips from Ask Leafy photo context. */
export type LocalCategoryFilter =
  | "zero-waste"
  | "refill"
  | "kitchen"
  | "beauty"
  | "home"
  | "grocery"
  | "outdoors"
  | "makers";

export const LOCAL_CATEGORY_FILTER_LABELS: Record<LocalCategoryFilter, string> =
  {
    "zero-waste": "Zero-waste",
    refill: "Refill",
    kitchen: "Kitchen",
    beauty: "Beauty",
    home: "Home",
    grocery: "Grocery",
    outdoors: "Outdoors",
    makers: "Independent makers",
  };

const ALL_CATEGORY_FILTERS = Object.keys(
  LOCAL_CATEGORY_FILTER_LABELS
) as LocalCategoryFilter[];

const CATEGORY_TOKEN_MAP: Array<{
  id: LocalCategoryFilter;
  tokens: RegExp;
}> = [
  {
    id: "zero-waste",
    tokens:
      /zero[\s-]?waste|package[\s-]?free|unpackaged|plastic[\s-]?free|sustainable|eco[\s-]?(product|shop|store)|bulk\b|byo|bring.?your.?own/,
  },
  {
    id: "refill",
    tokens: /refill|filter\s*tips?|glass\s*jar|jar\b|bottle\s*fill|dispenser/,
  },
  {
    id: "kitchen",
    tokens: /kitchen|pantry|utensil|wrap|beeswax|cookware|food\s*storage/,
  },
  {
    id: "beauty",
    tokens: /beauty|balm|skincare|soap|cotton\s*round|toothbrush|apothecary/,
  },
  {
    id: "home",
    tokens: /home|cleaner|laundry|candle|household/,
  },
  {
    id: "grocery",
    tokens: /grocery|supermarket|produce|food\b|pantry/,
  },
  {
    id: "outdoors",
    tokens: /outdoor|trail|solar|lantern|backpack|jacket/,
  },
  {
    id: "makers",
    tokens: /handmade|maker|studio|independent|local\s+maker|artisan/,
  },
];

/**
 * Derive Buy Local category filters from vision labels / category / keywords.
 * Glass jars and filter tips map to zero-waste + refill.
 */
export function mapVisionToLocalCategories(input: {
  categoryHint?: string | null;
  labels?: string[] | null;
  keywords?: string[] | null;
  productNames?: string[] | null;
}): LocalCategoryFilter[] {
  const hay = [
    input.categoryHint ?? "",
    ...(input.labels ?? []),
    ...(input.keywords ?? []),
    ...(input.productNames ?? []),
  ]
    .join(" ")
    .toLowerCase();

  if (!hay.trim()) return [];

  const hit = new Set<LocalCategoryFilter>();
  for (const row of CATEGORY_TOKEN_MAP) {
    if (row.tokens.test(hay)) hit.add(row.id);
  }

  // Strong eco cues always include zero-waste when refill/jar/filter tips appear
  if (
    hit.has("refill") ||
    /glass\s*jar|filter\s*tips?|zero[\s-]?waste/.test(hay)
  ) {
    hit.add("zero-waste");
    hit.add("refill");
  }

  return ALL_CATEGORY_FILTERS.filter((id) => hit.has(id));
}

export function parseLocalCategoryFilters(
  raw: string | null | undefined
): LocalCategoryFilter[] {
  if (!raw?.trim()) return [];
  const allowed = new Set<string>(ALL_CATEGORY_FILTERS);
  const seen = new Set<LocalCategoryFilter>();
  const out: LocalCategoryFilter[] = [];
  for (const part of raw.split(/[,+|]/)) {
    const id = part.trim().toLowerCase() as LocalCategoryFilter;
    if (!allowed.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function serializeLocalCategoryFilters(
  filters: LocalCategoryFilter[]
): string {
  return filters.join(",");
}

/** True when vision context looks like an eco / zero-waste product. */
export function isEcoProductVision(input: {
  categoryHint?: string | null;
  labels?: string[] | null;
  keywords?: string[] | null;
  productNames?: string[] | null;
}): boolean {
  const cats = mapVisionToLocalCategories(input);
  if (cats.includes("zero-waste") || cats.includes("refill")) return true;
  const hay = [
    input.categoryHint ?? "",
    ...(input.labels ?? []),
    ...(input.keywords ?? []),
    ...(input.productNames ?? []),
  ]
    .join(" ")
    .toLowerCase();
  return /eco|sustainable|bamboo|hemp|organic|reusable|compost/.test(hay);
}

/**
 * Eco nearest-store ranking heuristic (Ask Leafy):
 *
 * When the photo is an eco product, prefer independent / zero-waste shops over
 * large supermarket chains while still keeping distance meaningful.
 *
 * Score (higher first), then closer distance as a tie-break:
 * 1. Zero-waste / refill bucket (name, blurb, Places types) → +100
 * 2. Forest Buddies® makers (independent) → +80
 * 3. Markets bucket → +40
 * 4. Known large supermarket / hypermarket chains → −50
 * 5. Other retail → 0
 *
 * Filter chips (All / Zero-waste / Markets / Other) still apply after ranking.
 */
export function ecoStoreRankScore(store: NearbyStore): number {
  const bucket = deriveStoreFilterBucket(store);
  let score = 0;
  if (bucket === "zero-waste") score += 100;
  else if (bucket === "markets") score += 40;

  if (store.source === "forest-buddies") score += 80;

  const name = store.name.toLowerCase();
  if (
    /sainsbury|tesco|waitrose|asda|aldi|lidl|walmart|target|costco|whole\s*foods|trader\s*joe|safeway|marks\s*&\s*spencer|\bm&s\b|boots/.test(
      name
    ) ||
    (store.placeTypes ?? []).some((t) =>
      /supermarket|hypermarket|department_store/.test(t.toLowerCase())
    )
  ) {
    score -= 50;
  }

  return score;
}

export function rankNearbyStoresForEco(
  stores: NearbyStore[],
  ecoMode: boolean
): NearbyStore[] {
  if (!ecoMode || stores.length <= 1) return stores;
  return [...stores].sort((a, b) => {
    const scoreDiff = ecoStoreRankScore(b) - ecoStoreRankScore(a);
    if (scoreDiff !== 0) return scoreDiff;
    return a.distanceMi - b.distanceMi;
  });
}

/** Highlight badge when eco ranking elevates a zero-waste / maker pick. */
export function isZeroWastePick(
  store: NearbyStore,
  ecoMode: boolean
): boolean {
  if (!ecoMode) return false;
  const bucket = deriveStoreFilterBucket(store);
  if (bucket === "zero-waste") return true;
  if (store.source === "forest-buddies") {
    const text = `${store.name} ${store.blurb}`.toLowerCase();
    return /zero[\s-]?waste|refill|package[\s-]?free|eco/.test(text);
  }
  return false;
}

export function buildAskLeafyBuyLocalHref(input: {
  cityId?: string | null;
  maxMiles?: number | null;
  categoryHint?: string | null;
  labels?: string[] | null;
  keywords?: string[] | null;
  productNames?: string[] | null;
  productId?: string | null;
}): string {
  const params = new URLSearchParams();
  params.set("from", "ask-leafy");
  if (input.cityId) params.set("city", input.cityId);
  if (input.maxMiles != null && Number.isFinite(input.maxMiles)) {
    params.set("radius", String(Math.round(input.maxMiles)));
  }
  const categories = mapVisionToLocalCategories(input);
  if (categories.length > 0) {
    params.set("categories", serializeLocalCategoryFilters(categories));
  }
  if (input.productId) params.set("product", input.productId);
  return `/local?${params.toString()}`;
}

/** Does maker/product text match any active Ask Leafy category chips? */
export function matchesLocalCategoryFilters(
  text: string,
  filters: LocalCategoryFilter[]
): boolean {
  if (filters.length === 0) return true;
  const hay = text.toLowerCase();
  return filters.some((id) => {
    const row = CATEGORY_TOKEN_MAP.find((r) => r.id === id);
    if (!row) return false;
    if (id === "makers") {
      return (
        row.tokens.test(hay) ||
        /forest\s*buddies|independent|co-?op|studio|maker/.test(hay)
      );
    }
    return row.tokens.test(hay) || hay.includes(id.replace("-", " "));
  });
}

export function storeMatchesLocalCategoryFilters(
  store: Pick<NearbyStore, "name" | "blurb" | "placeTypes" | "source">,
  filters: LocalCategoryFilter[]
): boolean {
  if (filters.length === 0) return true;
  const bucket = deriveStoreFilterBucket(store);
  const text = `${store.name} ${store.blurb} ${(store.placeTypes ?? []).join(" ")}`;
  if (filters.includes("zero-waste") && bucket === "zero-waste") return true;
  if (filters.includes("makers") && store.source === "forest-buddies") {
    return true;
  }
  if (filters.includes("grocery") && bucket === "other") {
    if (/supermarket|grocery|sainsbury|tesco|waitrose/.test(text.toLowerCase())) {
      return true;
    }
  }
  return matchesLocalCategoryFilters(text, filters);
}

/** Map Ask Leafy category chips → Places search bias for Buy Local. */
export function placesBiasFromLocalCategories(
  filters: LocalCategoryFilter[]
): { categoryHint: string; labels: string[] } | null {
  if (filters.length === 0) return null;
  if (filters.includes("zero-waste") || filters.includes("refill")) {
    return {
      categoryHint: "zero waste refill eco shop",
      labels: ["Zero waste", "Refill shop", "Package free"],
    };
  }
  if (filters.includes("makers")) {
    return {
      categoryHint: "independent maker eco studio",
      labels: ["Maker", "Studio", "Local shop"],
    };
  }
  if (filters.includes("grocery")) {
    return {
      categoryHint: "grocery supermarket retail",
      labels: ["Grocery", "Supermarket"],
    };
  }
  const primary = filters[0];
  return {
    categoryHint: LOCAL_CATEGORY_FILTER_LABELS[primary].toLowerCase(),
    labels: [LOCAL_CATEGORY_FILTER_LABELS[primary]],
  };
}

/** Closest zero-waste suggestions for empty product ranges. */
export function suggestClosestZeroWasteShops(
  stores: NearbyStore[],
  limit = 3
): NearbyStore[] {
  return [...stores]
    .filter((s) => {
      const bucket = deriveStoreFilterBucket(s);
      if (bucket === "zero-waste") return true;
      if (s.source === "forest-buddies") {
        return /zero[\s-]?waste|refill|eco|package[\s-]?free/.test(
          `${s.name} ${s.blurb}`.toLowerCase()
        );
      }
      return false;
    })
    .sort((a, b) => a.distanceMi - b.distanceMi)
    .slice(0, limit);
}

/** Store filter chip → StoreFilterBucket for Ask Leafy (UI still owns chips). */
export function localCategoryToStoreBucket(
  filter: LocalCategoryFilter
): StoreFilterBucket | null {
  if (filter === "zero-waste" || filter === "refill") return "zero-waste";
  if (filter === "grocery") return "other";
  return null;
}
