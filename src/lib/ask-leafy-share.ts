/**
 * Build shareable Ask Leafy URLs and store share payloads.
 *
 * Privacy: never embeds photo bytes, data URLs, or private fields.
 * Recipients re-hydrate catalog matches (and can re-run nearest stores)
 * from encoded product ids / labels / city / radius.
 */

import {
  craftVisionPicks,
  productsByIds,
} from "@/lib/vision/catalog-match";
import type { VisionLabel, VisionResult } from "@/lib/vision/types";
import type { NearbyStore } from "@/lib/local-commerce";

const Q_MAX = 180;
const SUM_MAX = 160;
const LABELS_MAX = 120;
const IDS_MAX = 12;
/** Optional personal note on share links (query `note`). */
export const ASK_LEAFY_SENDER_NOTE_MAX = 140;

export type AskLeafyShareMatchInput = {
  question?: string | null;
  summary?: string | null;
  productIds?: string[] | null;
  /** Friendly names for share copy (never put in the URL) */
  productNames?: string[] | null;
  categoryHint?: string | null;
  labels?: string[] | null;
  cityId?: string | null;
  maxMiles?: number | null;
  matchCount?: number;
  /** vision | text — affects hydration on open */
  kind?: "vision" | "text";
  /** Optional short personal message for the recipient (plain text only) */
  senderNote?: string | null;
};

export type ParsedAskLeafyShare = {
  question: string;
  summary: string;
  productIds: string[];
  categoryHint: string | null;
  labels: string[];
  cityId: string | null;
  maxMiles: number | null;
  kind: "vision" | "text";
  /** True when the link carries enough to rebuild product matches */
  hasMatchPayload: boolean;
  /** Sanitized optional note from the sender (plain text) */
  senderNote: string | null;
};

function clip(value: string, max: number): string {
  const t = value.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, Math.max(0, max - 1))}…`;
}

/**
 * Sanitize an optional sender note for share URLs and plain-text rendering.
 * Strips tags/control chars, collapses whitespace, and length-caps.
 * Never treat the result as HTML — render as text only.
 */
export function sanitizeSenderNote(
  value: string | null | undefined,
  max = ASK_LEAFY_SENDER_NOTE_MAX
): string | null {
  if (value == null) return null;
  let t = String(value);
  // Drop tags / angle-bracket payloads before other cleanup
  t = t.replace(/<[^>]*>/g, " ");
  // Control chars + bidi overrides (keep newlines as spaces)
  t = t.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, " ");
  t = t.replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (t.length > max) t = t.slice(0, max);
  return t;
}

/**
 * Build a shareable Ask Leafy URL. Never includes photo data or private fields.
 * Uses `q` for the typed question when present and not overly long.
 * Vision matches also encode `ids`, optional `sum`/`cat`/`labels`/`city`/`r`.
 */
export function buildAskLeafyShareUrl(opts: {
  origin: string;
  pathname?: string;
  question?: string | null;
  summary?: string | null;
  productIds?: string[] | null;
  categoryHint?: string | null;
  labels?: string[] | null;
  cityId?: string | null;
  maxMiles?: number | null;
  kind?: "vision" | "text";
  /** Optional personal note — only encoded when non-empty after sanitize */
  senderNote?: string | null;
}): string {
  const path = opts.pathname?.startsWith("/") ? opts.pathname : "/recommend";
  const base = `${opts.origin.replace(/\/$/, "")}${path}`;
  const url = new URL(base);

  const q = (opts.question ?? "").trim();
  if (q) url.searchParams.set("q", clip(q, Q_MAX));

  const ids = (opts.productIds ?? [])
    .map((id) => String(id).trim())
    .filter(Boolean)
    .slice(0, IDS_MAX);
  if (ids.length > 0) {
    url.searchParams.set("ids", ids.join(","));
    url.searchParams.set("kind", opts.kind === "text" ? "text" : "vision");
  }

  const summary = (opts.summary ?? "").trim();
  if (summary) url.searchParams.set("sum", clip(summary, SUM_MAX));

  const cat = (opts.categoryHint ?? "").trim();
  if (cat) url.searchParams.set("cat", clip(cat, 48));

  const labels = (opts.labels ?? [])
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 5);
  if (labels.length > 0) {
    url.searchParams.set("labels", clip(labels.join(","), LABELS_MAX));
  }

  const city = (opts.cityId ?? "").trim();
  if (city) url.searchParams.set("city", clip(city, 40));

  if (
    opts.maxMiles != null &&
    Number.isFinite(opts.maxMiles) &&
    opts.maxMiles > 0
  ) {
    url.searchParams.set("r", String(Math.round(opts.maxMiles)));
  }

  const note = sanitizeSenderNote(opts.senderNote);
  if (note) url.searchParams.set("note", note);

  // Guard: never allow accidental photo-ish params
  url.searchParams.delete("photo");
  url.searchParams.delete("preview");
  url.searchParams.delete("image");
  url.searchParams.delete("data");

  return url.toString();
}

/**
 * Trim a name list for share copy: "A", "A and B", or "A, B and 2 more".
 */
export function formatShareNameList(
  names: string[] | null | undefined,
  maxNamed = 2
): string {
  const cleaned = (names ?? [])
    .map((n) => String(n).trim())
    .filter(Boolean);
  if (cleaned.length === 0) return "";
  const limit = Math.max(1, maxNamed);
  if (cleaned.length === 1) return cleaned[0]!;
  if (cleaned.length === 2) return `${cleaned[0]} and ${cleaned[1]}`;
  if (cleaned.length <= limit) {
    const head = cleaned.slice(0, -1).join(", ");
    return `${head} and ${cleaned[cleaned.length - 1]}`;
  }
  const shown = cleaned.slice(0, limit);
  const rest = cleaned.length - limit;
  if (shown.length === 1) return `${shown[0]} and ${rest} more`;
  return `${shown.join(", ")} and ${rest} more`;
}

/** Plain hyphen - safer than em dash when copied across apps. */
const SHARE_MATCH_CTA =
  "Open the link to see them - if you'd like to buy one for me, just add it to the cart and check out.";

export function buildAskLeafyShareText(opts: {
  question?: string | null;
  matchCount?: number;
  summary?: string | null;
  productNames?: string[] | null;
  senderNote?: string | null;
}): string {
  const q = (opts.question ?? "").trim();
  const names = formatShareNameList(opts.productNames);
  const count =
    opts.matchCount ??
    (opts.productNames?.filter((n) => String(n).trim()).length || 0);
  const sum = (opts.summary ?? "").trim();
  const qShort = q.length > 80 ? `${q.slice(0, 77)}...` : q;
  const sumShort = sum.length > 80 ? `${sum.slice(0, 77)}...` : sum;
  const note = sanitizeSenderNote(opts.senderNote);
  const noteLine = note ? ` Note from me: "${note}"` : "";

  if (names) {
    if (qShort) {
      return `I found these eco-friendly matches for "${qShort}" on Forest Buddies: ${names}.${noteLine} ${SHARE_MATCH_CTA}`;
    }
    return `I found these eco-friendly matches on Forest Buddies: ${names}.${noteLine} ${SHARE_MATCH_CTA}`;
  }

  if (q) {
    return count > 0
      ? `I found ${count} eco-friendly match${count === 1 ? "" : "es"} for "${qShort}" on Forest Buddies.${noteLine} ${SHARE_MATCH_CTA}`
      : `I found eco-friendly ideas for "${qShort}" on Forest Buddies.${noteLine} ${SHARE_MATCH_CTA}`;
  }
  if (sum) {
    return count > 0
      ? `I found ${count} eco-friendly match${count === 1 ? "" : "es"} on Forest Buddies (${sumShort}).${noteLine} ${SHARE_MATCH_CTA}`
      : `I found eco-friendly ideas on Forest Buddies (${sumShort}).${noteLine} ${SHARE_MATCH_CTA}`;
  }
  return count > 0
    ? `I found ${count} eco-friendly match${count === 1 ? "" : "es"} on Forest Buddies.${noteLine} ${SHARE_MATCH_CTA}`
    : `I found eco-friendly matches on Forest Buddies.${noteLine} ${SHARE_MATCH_CTA}`;
}

export function parseAskLeafyQuestionParam(
  value: string | null | undefined
): string {
  if (!value) return "";
  try {
    return value.trim().slice(0, 500);
  } catch {
    return "";
  }
}

function parseMiles(raw: string | null): number | null {
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(200, Math.round(n));
}

/** Parse share/deep-link params from a URLSearchParams-like source. */
export function parseAskLeafyShareParams(
  params:
    | URLSearchParams
    | { get: (key: string) => string | null }
    | null
    | undefined
): ParsedAskLeafyShare {
  const empty: ParsedAskLeafyShare = {
    question: "",
    summary: "",
    productIds: [],
    categoryHint: null,
    labels: [],
    cityId: null,
    maxMiles: null,
    kind: "text",
    hasMatchPayload: false,
    senderNote: null,
  };
  if (!params) return empty;

  const question = parseAskLeafyQuestionParam(params.get("q"));
  const summary = clip(params.get("sum") ?? "", SUM_MAX);
  const categoryHint = (params.get("cat") ?? "").trim().slice(0, 48) || null;
  const labelsRaw = params.get("labels") ?? "";
  const labels = labelsRaw
    .split(",")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 6);
  const productIds = (params.get("ids") ?? "")
    .split(/[,+|]/)
    .map((id) => id.trim())
    .filter(Boolean)
    .slice(0, IDS_MAX);
  const cityId = (params.get("city") ?? "").trim().slice(0, 40) || null;
  const maxMiles = parseMiles(params.get("r") ?? params.get("radius"));
  const kindRaw = (params.get("kind") ?? "").toLowerCase();
  const kind: "vision" | "text" =
    kindRaw === "text"
      ? "text"
      : productIds.length > 0 || Boolean(summary)
        ? "vision"
        : "text";
  const senderNote = sanitizeSenderNote(params.get("note"));

  return {
    question,
    summary,
    productIds,
    categoryHint,
    labels,
    cityId,
    maxMiles,
    kind,
    hasMatchPayload: productIds.length > 0,
    senderNote,
  };
}

/** Rebuild a VisionResult for a share-link recipient (no photo). */
export function hydrateVisionFromShare(
  parsed: ParsedAskLeafyShare
): VisionResult | null {
  if (!parsed.hasMatchPayload) return null;
  const products = productsByIds(parsed.productIds);
  if (products.length === 0) return null;

  const labels: VisionLabel[] =
    parsed.labels.length > 0
      ? parsed.labels.map((label, i) => ({
          label,
          confidence: Math.max(0.4, 0.78 - i * 0.06),
        }))
      : [{ label: "shared eco match", confidence: 0.55 }];

  const picks = craftVisionPicks(products, labels, parsed.categoryHint);
  const summary =
    parsed.summary ||
    `Someone shared these Ask Leafy matches with you - you're seeing the same Forest Buddies finds from the catalog. Add one to the cart if you'd like to gift it.`;

  return {
    labels,
    summary,
    picks,
    productIds: products.map((p) => p.id),
    categoryHint: parsed.categoryHint,
    sourceName: "shared match",
    engine: "mock",
    confidence: labels[0]?.confidence,
    fallback: true,
    fallbackReason:
      "Opened from a shared link - photo stayed private; matches reloaded from catalog ids.",
  };
}

const STORE_SHARE_CTA =
  "Open the link for directions - stop by if you're nearby, or explore more eco picks with Ask Leafy.";

export function buildStoreShareText(store: {
  name: string;
  address?: string;
  city?: string;
  directionsUrl?: string;
}): string {
  const lines = [`Check out ${store.name} on Forest Buddies (Buy Local).`];
  const where = [store.address, store.city].filter(Boolean).join(", ");
  if (where) lines.push(where);
  lines.push(STORE_SHARE_CTA);
  if (store.directionsUrl) lines.push(`Directions: ${store.directionsUrl}`);
  return lines.join("\n");
}

/**
 * Prefer Maps directions URL for sharing; optionally append an Ask Leafy
 * deep link so friends can open the same match context.
 */
export function buildStoreSharePayload(opts: {
  store: Pick<
    NearbyStore,
    "name" | "address" | "city" | "directionsUrl" | "mapsUrl"
  >;
  askLeafyUrl?: string | null;
}): { title: string; text: string; url: string } {
  const maps =
    opts.store.directionsUrl ||
    opts.store.mapsUrl ||
    opts.askLeafyUrl ||
    "";
  let text = buildStoreShareText(opts.store);
  if (opts.askLeafyUrl) {
    text += `\nAsk Leafy: ${opts.askLeafyUrl}`;
  }
  return {
    title: `${opts.store.name} · Forest Buddies`,
    text,
    url: maps,
  };
}

export type ShareActionResult = "shared" | "copied" | "cancelled" | "failed";

export type ShareFeedback = {
  title: string;
  description: string;
  tone: "success" | "info" | "error";
};

/** User-facing confirmation copy for share / copy outcomes. */
export function describeShareResult(
  result: ShareActionResult,
  kind: "match" | "store" = "match"
): ShareFeedback | null {
  const subject = kind === "store" ? "this store" : "these matches";
  switch (result) {
    case "shared":
      return {
        title: "Shared",
        description: `Thanks - your friend can open ${subject} on Forest Buddies.`,
        tone: "success",
      };
    case "copied":
      return {
        title: "Link copied",
        description: `Paste it anywhere to share ${subject}.`,
        tone: "success",
      };
    case "cancelled":
      return {
        title: "Share cancelled",
        description: "Nothing was sent - tap Share again anytime.",
        tone: "info",
      };
    case "failed":
      return {
        title: "Couldn't copy the link",
        description:
          "Clipboard access was blocked. Try again, or copy the page URL from the address bar.",
        tone: "error",
      };
    default:
      return null;
  }
}

/** Native Web Share with clipboard-copy fallback. */
export async function shareOrCopy(opts: {
  title: string;
  text: string;
  url: string;
}): Promise<ShareActionResult> {
  try {
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function"
    ) {
      await navigator.share({
        title: opts.title,
        text: opts.text,
        url: opts.url,
      });
      return "shared";
    }
  } catch (err) {
    // User dismissed the system sheet — don't fall through to clipboard.
    if (
      err instanceof DOMException &&
      (err.name === "AbortError" || err.name === "NotAllowedError")
    ) {
      return "cancelled";
    }
  }

  try {
    const payload = `${opts.text}\n${opts.url}`.trim();
    await navigator.clipboard.writeText(payload);
    return "copied";
  } catch {
    return "failed";
  }
}
