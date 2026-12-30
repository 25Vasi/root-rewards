/**
 * Map Amazon UK department / breadcrumb / title text onto catalog categories
 * already used in Forest Buddies. Detection failure returns null so callers
 * can fall back to Home.
 */

import { PRODUCT_CATEGORIES } from "@/lib/listing-categories";

export const AMAZON_CATEGORY_FALLBACK = "Home";

/**
 * Categories the admin product form already offers. Amazon browse leaves are
 * mapped onto this list; narrow leaves such as “Cotton Balls, Pads & Buds”
 * are not saved as catalog categories.
 */
export const AMAZON_SAVE_CATEGORIES: readonly string[] = PRODUCT_CATEGORIES;

const ALLOWED = new Set(
  AMAZON_SAVE_CATEGORIES.map((c) => c.toLowerCase())
);

const ALLOWED_BY_LOWER = new Map(
  AMAZON_SAVE_CATEGORIES.map((c) => [c.toLowerCase(), c] as const)
);

const NARROW_LEAF_MAP: Record<string, string> = {
  "cotton balls, pads & buds": "Personal care / Bathroom",
  "manual toothbrush": "Personal care / Bathroom",
  "manual toothbrushes": "Personal care / Bathroom",
  beauty: "Personal care / Bathroom",
  "t-shirts": "Apparel",
  "shoulder bags": "Accessories",
  candles: "Home",
  gardening: "Outdoor & garden",
  "diy & tools": "Home",
  "greeting cards": "Stationery",
  "home care & cleaning": "Home",
  "kitchen & dining": "Kitchen",
  "home & living": "Home",
  "clothing & accessories": "Apparel",
  "office & stationery": "Stationery",
  "zero-waste essentials": "Eco essentials",
  "health & wellness": "Personal care / Bathroom",
};

function decode(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function allowedCategory(raw: string | null | undefined): string | null {
  const key = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (!key) return null;
  return ALLOWED_BY_LOWER.get(key) ?? null;
}

function pushUnique(list: string[], value: string | null | undefined) {
  const t = decode(String(value ?? ""));
  if (!t || t.length < 3 || t.length > 80) return;
  if (/^amazon(\.co\.uk)?$/i.test(t)) return;
  if (/^you are here$/i.test(t)) return;
  if (/customer reviews?/i.test(t)) return;
  if (/\bASIN\b/i.test(t)) return;
  if (/see top 100/i.test(t)) return;
  if (!list.some((x) => x.toLowerCase() === t.toLowerCase())) list.push(t);
}

/** Collect Amazon department, breadcrumb, and bestseller labels from product HTML. */
export function extractAmazonCategorySignals(html: string): string[] {
  const signals: string[] = [];
  if (!html) return signals;

  const titleDept =
    html.match(
      /<title[^>]*>[\s\S]*?:\s*Amazon\.co\.uk:\s*([^<]+)/i
    )?.[1] ||
    html.match(
      /<meta[^>]+name=["']title["'][^>]+content=["'][^"']*:\s*Amazon\.co\.uk:\s*([^"']+)/i
    )?.[1] ||
    html.match(
      /property=["']og:title["'][^>]+content=["'][^"']*:\s*Amazon\.co\.uk:\s*([^"']+)/i
    )?.[1];
  pushUnique(signals, titleDept);

  const crumbBlocks = [
    ...html.matchAll(
      /id=["'](?:wayfinding-breadcrumbs_feature_div|breadcrumb_feature_div)["'][\s\S]{0,8000}/gi
    ),
  ];
  for (const block of crumbBlocks) {
    const chunk = block[0]
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ");
    for (const m of chunk.matchAll(/<a\b[^>]*>\s*([^<]{3,80})\s*<\/a>/gi)) {
      pushUnique(signals, m[1]);
    }
    for (const m of chunk.matchAll(
      /breadcrumbInlineLinks[^>]*>[\s\S]{0,200}?<a\b[^>]*>\s*([^<]{3,80})/gi
    )) {
      pushUnique(signals, m[1]);
    }
  }

  const rank = html.match(/Best Sellers Rank[\s\S]{0,1200}/i)?.[0];
  if (rank) {
    const text = decode(rank.replace(/<[^>]+>/g, " "));
    for (const m of text.matchAll(
      /#?[0-9,]+\s+in\s+([A-Za-z][A-Za-z0-9 &,'/-]{2,50}?)(?=\s*(?:\(|ASIN|Customer|#|[0-9]|$))/gi
    )) {
      pushUnique(signals, m[1]);
    }
  }

  return signals;
}

export function extractAmazonCategorySignalsFromReader(text: string): string[] {
  const signals: string[] = [];
  const title = text.match(/^Title:\s*(.+)$/m)?.[1] || "";
  const dept = title.match(/:\s*Amazon\.co\.uk:\s*(.+)$/i)?.[1];
  pushUnique(signals, dept);
  const heading = text.match(/^#\s+(.+)$/m)?.[1] || "";
  const headingDept = heading.match(/:\s*Amazon\.co\.uk:\s*(.+)$/i)?.[1];
  pushUnique(signals, headingDept);
  return signals;
}

type Rule = { category: string; pattern: RegExp };

const LEAF_AND_TITLE_RULES: Rule[] = [
  {
    category: "Personal care / Bathroom",
    pattern:
      /toothbrush|toothpaste|dental|mouthwash|bathroom|soap|shampoo|conditioner|deodorant|razor|cotton balls|makeup|make up|cotton pads|cosmetic|\bbeauty\b|lip balm|skincare|personal care/i,
  },
  {
    category: "Stationery",
    pattern: /stationery|notebook|notepad|journal|memo pad|office supplies|greeting cards?|thank you cards?/i,
  },
  {
    category: "Apparel",
    pattern: /\bapparel\b|\bfashion\b|jacket|hoodie|clothing|coat\b|t-?shirts?/i,
  },
  {
    category: "Kitchen",
    pattern:
      /kitchen|cookware|skillet|chopping|cutlery|food wraps?|beeswax|container|straws?|bottle brush|spaghetti|caddy|meal prep|kitchen tools/i,
  },
  {
    category: "Outdoor & garden",
    pattern: /\bgardening\b|\bgarden\b/i,
  },
  {
    category: "Accessories",
    pattern: /water bottles?|tote|shopping bags?|accessories|shoulder bags?|backpack/i,
  },
  { category: "Baby & kids", pattern: /\bbaby\b|\bkids\b/i },
  { category: "Camping", pattern: /\bcamping\b/i },
  {
    category: "Home",
    pattern:
      /\bcandles?\b|cleaning cloth|microfibre|dryer balls?|laundry|detergent|home care|\bdiy\b|head torch|home improvement/i,
  },
  {
    category: "Eco essentials",
    pattern: /zero[- ]waste|eco essentials|plastic[- ]free company/i,
  },
];

const DEPARTMENT_MAP: Rule[] = [
  { category: "Kitchen", pattern: /^home & kitchen$/i },
  { category: "Personal care / Bathroom", pattern: /health & personal care|^beauty$/i },
  { category: "Apparel", pattern: /^fashion$/i },
  { category: "Stationery", pattern: /stationery/i },
  { category: "Outdoor & garden", pattern: /garden/i },
  { category: "Home", pattern: /diy|tools|home improvement|^home$|home & living/i },
  { category: "Baby & kids", pattern: /baby/i },
  { category: "Kitchen", pattern: /^grocery$/i },
];

/** Collapse Amazon leaves and marketplace extras onto admin product categories. */
export function canonicalizeAmazonSaveCategory(
  raw: string | null | undefined
): string | null {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  const mapped = NARROW_LEAF_MAP[trimmed.toLowerCase()];
  if (mapped && ALLOWED.has(mapped.toLowerCase())) return mapped;
  return allowedCategory(trimmed);
}

function firstRuleMatch(text: string, rules: Rule[]): string | null {
  for (const rule of rules) {
    if (rule.pattern.test(text) && ALLOWED.has(rule.category.toLowerCase())) {
      return rule.category;
    }
  }
  return null;
}

export type AmazonCategoryDetection = {
  category: string;
  detected: boolean;
};

/**
 * Choose a catalog category from Amazon signals and the product title.
 * Returns Home with detected:false when nothing sensible matches.
 */
export function detectAmazonCatalogCategory(opts: {
  signals?: string[] | null;
  title?: string | null;
  html?: string | null;
  readerText?: string | null;
}): AmazonCategoryDetection {
  const signals = [
    ...(opts.signals ?? []),
    ...(opts.html ? extractAmazonCategorySignals(opts.html) : []),
    ...(opts.readerText
      ? extractAmazonCategorySignalsFromReader(opts.readerText)
      : []),
  ];
  const title = String(opts.title ?? "").trim();
  const haystack = [...signals, title].filter(Boolean).join(" | ");

  for (let i = signals.length - 1; i >= 0; i -= 1) {
    const exact = canonicalizeAmazonSaveCategory(signals[i]);
    if (exact) return { category: exact, detected: true };
  }

  const fromLeaf = firstRuleMatch(haystack, LEAF_AND_TITLE_RULES);
  const leafSave = canonicalizeAmazonSaveCategory(fromLeaf);
  if (leafSave) return { category: leafSave, detected: true };

  for (const signal of signals) {
    const mapped = firstRuleMatch(signal, DEPARTMENT_MAP);
    const deptSave = canonicalizeAmazonSaveCategory(mapped);
    if (deptSave) return { category: deptSave, detected: true };
  }

  return { category: AMAZON_CATEGORY_FALLBACK, detected: false };
}
