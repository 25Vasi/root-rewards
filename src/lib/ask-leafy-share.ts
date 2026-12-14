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

export type AskLeafyShareMatchInput = {
  question?: string | null;
  summary?: string | null;
  productIds?: string[] | null;
  categoryHint?: string | null;
  labels?: string[] | null;
  cityId?: string | null;
  maxMiles?: number | null;
  matchCount?: number;
  /** vision | text — affects hydration on open */
  kind?: "vision" | "text";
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
};

function clip(value: string, max: number): string {
  const t = value.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, Math.max(0, max - 1))}…`;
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

  // Guard: never allow accidental photo-ish params
  url.searchParams.delete("photo");
  url.searchParams.delete("preview");
  url.searchParams.delete("image");
  url.searchParams.delete("data");

  return url.toString();
}

export function buildAskLeafyShareText(opts: {
  question?: string | null;
  matchCount?: number;
  summary?: string | null;
}): string {
  const q = (opts.question ?? "").trim();
  const count = opts.matchCount ?? 0;
  const sum = (opts.summary ?? "").trim();
  if (q) {
    return count > 0
      ? `Ask Leafy found ${count} eco match${count === 1 ? "" : "es"} for “${q.length > 80 ? `${q.slice(0, 77)}…` : q}” on Forest Buddies.`
      : `Ask Leafy on Forest Buddies — “${q.length > 80 ? `${q.slice(0, 77)}…` : q}”`;
  }
  if (sum) {
    return count > 0
      ? `Ask Leafy found ${count} eco match${count === 1 ? "" : "es"}: “${sum.length > 80 ? `${sum.slice(0, 77)}…` : sum}” on Forest Buddies.`
      : `Ask Leafy on Forest Buddies — “${sum.length > 80 ? `${sum.slice(0, 77)}…` : sum}”`;
  }
  return count > 0
    ? `Ask Leafy found ${count} eco match${count === 1 ? "" : "es"} on Forest Buddies.`
    : "Ask Leafy on Forest Buddies — eco swaps, local finds, and photo matches.";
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
    `Shared Ask Leafy matches — original photo wasn’t included for privacy. Here are the same Forest Buddies finds.`;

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
      "Opened from a shared link — photo omitted for privacy; matches reloaded from catalog ids.",
  };
}

export function buildStoreShareText(store: {
  name: string;
  address?: string;
  city?: string;
  directionsUrl?: string;
}): string {
  const lines = [`${store.name} on Forest Buddies · Buy Local`];
  const where = [store.address, store.city].filter(Boolean).join(", ");
  if (where) lines.push(where);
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
