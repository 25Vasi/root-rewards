/**
 * Ask Leafy photo-match session persistence.
 *
 * Survives in-tab navigation to Buy Local / cart / product pages and back.
 * Primary store is sessionStorage; localStorage is a same-origin TTL fallback
 * when sessionStorage is missing, cleared, or over quota. Photo previews are
 * downscaled/compressed; never written into share URLs. Stale entries expire
 * via TTL. All APIs are SSR-safe (no-ops / null on the server).
 */

import {
  craftVisionPicks,
  productsByIds,
  withCatalogProductImage,
} from "@/lib/vision/catalog-match";
import type { VisionLabel, VisionResult } from "@/lib/vision/types";
import type { NearbyStore, StoreFilterBucket } from "@/lib/local-commerce";
import type { ProductRecommendation } from "@/lib/recommendation-agent";

export const ASK_LEAFY_SESSION_KEY = "ask-leafy:last-photo-match:v1";

/** Same-origin durable fallback (still TTL-bound). */
export const ASK_LEAFY_SESSION_LOCAL_KEY =
  "ask-leafy:last-photo-match:local:v1";

/** Drop persisted matches after this many ms (default 2 hours). */
export const ASK_LEAFY_SESSION_TTL_MS = 2 * 60 * 60 * 1000;

/** Soft cap for the compressed preview data URL in storage. */
export const ASK_LEAFY_PREVIEW_MAX_CHARS = 48_000;

/** Target max edge for the persisted thumbnail. */
export const ASK_LEAFY_PREVIEW_MAX_EDGE = 240;

type StoredPick = {
  id: string;
  score: number;
  reason: string;
  matchTags: string[];
};

export type AskLeafyPersistedMatch = {
  v: 1;
  savedAt: number;
  mode: "vision";
  query?: string;
  visionNote?: string;
  fileName?: string | null;
  /** Compressed JPEG data URL — never a raw File / blob URL */
  previewDataUrl?: string | null;
  summary: string;
  labels: VisionLabel[];
  categoryHint: string | null;
  productIds: string[];
  picks: StoredPick[];
  engine: VisionResult["engine"];
  confidence?: number;
  sourceName: string;
  fallback?: boolean;
  fallbackReason?: string;
  locationId: string;
  maxMiles: number;
  storeFilter?: StoreFilterBucket;
  showLocal: boolean;
  nearbyStores?: NearbyStore[] | null;
  placesEngine?: string | null;
  placesGoogleStatus?: "ok" | "not_configured" | "error" | "zero_results" | null;
  placesGoogleMessage?: string | null;
  /** True when restored from a shared link (no original photo). */
  sharedWithoutPhoto?: boolean;
};

function canUseSessionStorage(): boolean {
  return typeof window !== "undefined" && typeof sessionStorage !== "undefined";
}

function canUseLocalStorage(): boolean {
  return typeof window !== "undefined" && typeof localStorage !== "undefined";
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = "name" in err ? String((err as { name?: string }).name) : "";
  const code = "code" in err ? Number((err as { code?: number }).code) : 0;
  return (
    name === "QuotaExceededError" ||
    name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    code === 22
  );
}

/** Downscale an image source (blob/object/data URL) to a small JPEG data URL. */
export async function compressAskLeafyPreview(
  source: string | Blob,
  opts?: { maxEdge?: number; quality?: number; maxChars?: number }
): Promise<string | null> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return null;
  }
  let maxEdge = opts?.maxEdge ?? ASK_LEAFY_PREVIEW_MAX_EDGE;
  const maxChars = opts?.maxChars ?? ASK_LEAFY_PREVIEW_MAX_CHARS;
  let quality = opts?.quality ?? 0.62;

  try {
    let bitmap: ImageBitmap;
    if (typeof source === "string") {
      const res = await fetch(source);
      const blob = await res.blob();
      bitmap = await createImageBitmap(blob);
    } else {
      bitmap = await createImageBitmap(source);
    }

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return null;
    }

    let dataUrl = "";
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const scale = Math.min(
        1,
        maxEdge / Math.max(bitmap.width, bitmap.height)
      );
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(bitmap, 0, 0, w, h);
      dataUrl = canvas.toDataURL("image/jpeg", quality);
      if (dataUrl.length <= maxChars) break;
      quality = Math.max(0.35, quality - 0.12);
      maxEdge = Math.max(96, Math.round(maxEdge * 0.7));
    }

    bitmap.close();
    return dataUrl.length > maxChars ? null : dataUrl;
  } catch {
    return null;
  }
}

export function serializePicks(
  picks: ProductRecommendation[]
): StoredPick[] {
  return picks.map((p) => ({
    id: p.product.id,
    score: p.score,
    reason: p.reason,
    matchTags: p.matchTags ?? [],
  }));
}

export function revivePicks(stored: StoredPick[]): ProductRecommendation[] {
  const products = productsByIds(stored.map((s) => s.id));
  const byId = new Map(products.map((p) => [p.id, p]));
  const out: ProductRecommendation[] = [];
  for (const row of stored) {
    const found = byId.get(row.id);
    if (!found) continue;
    // Session blobs omit imageUrl — always re-attach catalog artwork.
    const product = withCatalogProductImage(found);
    out.push({
      product,
      score: Number.isFinite(row.score) ? row.score : 70,
      reason: row.reason || "Shared Ask Leafy match.",
      matchTags: Array.isArray(row.matchTags) ? row.matchTags : [],
    });
  }
  return out;
}

export function visionFromPersisted(
  snap: AskLeafyPersistedMatch
): VisionResult {
  const picks =
    snap.picks?.length > 0
      ? revivePicks(snap.picks)
      : craftVisionPicks(
          productsByIds(snap.productIds),
          snap.labels ?? [],
          snap.categoryHint
        );
  const productIds =
    picks.length > 0 ? picks.map((p) => p.product.id) : snap.productIds;
  return {
    labels: snap.labels ?? [],
    summary: snap.summary,
    picks,
    productIds,
    categoryHint: snap.categoryHint,
    sourceName: snap.sourceName || snap.fileName || "shared match",
    engine: snap.engine ?? "mock",
    confidence: snap.confidence,
    fallback: snap.fallback,
    fallbackReason: snap.fallbackReason,
  };
}

function parseStored(
  raw: string | null,
  now: number,
  onStale?: () => void
): AskLeafyPersistedMatch | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AskLeafyPersistedMatch;
    if (!parsed || parsed.v !== 1 || parsed.mode !== "vision") {
      onStale?.();
      return null;
    }
    if (
      typeof parsed.savedAt !== "number" ||
      now - parsed.savedAt > ASK_LEAFY_SESSION_TTL_MS
    ) {
      onStale?.();
      return null;
    }
    if (!Array.isArray(parsed.productIds) || parsed.productIds.length === 0) {
      onStale?.();
      return null;
    }
    return parsed;
  } catch {
    onStale?.();
    return null;
  }
}

function removeKey(storage: Storage | undefined, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}

export function clearAskLeafySession(): void {
  if (canUseSessionStorage()) {
    removeKey(sessionStorage, ASK_LEAFY_SESSION_KEY);
  }
  if (canUseLocalStorage()) {
    removeKey(localStorage, ASK_LEAFY_SESSION_LOCAL_KEY);
  }
}

/**
 * Read without preferring a store. Used to protect an owner photo session
 * from being overwritten by a shared-link hydrate.
 */
export function peekAskLeafySession(
  now = Date.now()
): AskLeafyPersistedMatch | null {
  if (canUseSessionStorage()) {
    const fromSession = parseStored(
      sessionStorage.getItem(ASK_LEAFY_SESSION_KEY),
      now
    );
    if (fromSession) return fromSession;
  }
  if (canUseLocalStorage()) {
    return parseStored(localStorage.getItem(ASK_LEAFY_SESSION_LOCAL_KEY), now);
  }
  return null;
}

export function loadAskLeafySession(
  now = Date.now()
): AskLeafyPersistedMatch | null {
  let fromSession: AskLeafyPersistedMatch | null = null;
  if (canUseSessionStorage()) {
    fromSession = parseStored(
      sessionStorage.getItem(ASK_LEAFY_SESSION_KEY),
      now,
      () => removeKey(sessionStorage, ASK_LEAFY_SESSION_KEY)
    );
  }
  if (fromSession) return fromSession;

  if (!canUseLocalStorage()) return null;
  const fromLocal = parseStored(
    localStorage.getItem(ASK_LEAFY_SESSION_LOCAL_KEY),
    now,
    () => removeKey(localStorage, ASK_LEAFY_SESSION_LOCAL_KEY)
  );
  if (!fromLocal) return null;

  // Re-seed sessionStorage so in-tab navigation stays fast.
  writeRawSession(fromLocal);
  return fromLocal;
}

function writeRawSession(payload: AskLeafyPersistedMatch): boolean {
  if (!canUseSessionStorage()) return false;
  try {
    sessionStorage.setItem(ASK_LEAFY_SESSION_KEY, JSON.stringify(payload));
    return true;
  } catch (err) {
    if (!isQuotaError(err)) return false;
    return false;
  }
}

function writeRawLocal(payload: AskLeafyPersistedMatch): boolean {
  if (!canUseLocalStorage()) return false;
  try {
    localStorage.setItem(ASK_LEAFY_SESSION_LOCAL_KEY, JSON.stringify(payload));
    return true;
  } catch (err) {
    if (!isQuotaError(err)) return false;
    return false;
  }
}

function writeLadder(payload: AskLeafyPersistedMatch): boolean {
  const attempts: AskLeafyPersistedMatch[] = [
    payload,
    { ...payload, previewDataUrl: null },
    { ...payload, previewDataUrl: null, nearbyStores: null },
  ];

  let sessionOk = false;
  let localOk = false;

  for (const attempt of attempts) {
    if (!sessionOk) sessionOk = writeRawSession(attempt);
    if (!localOk) localOk = writeRawLocal(attempt);
    if (sessionOk && localOk) return true;
  }

  // Success if either store accepted a (possibly slimmed) payload.
  return sessionOk || localOk;
}

/**
 * True when an existing owner photo session should not be replaced by a
 * shared-link snapshot (keeps preview + matches for the original uploader).
 */
export function shouldPreserveOwnerPhotoSession(
  incoming: Pick<AskLeafyPersistedMatch, "sharedWithoutPhoto" | "previewDataUrl">,
  existing: AskLeafyPersistedMatch | null
): boolean {
  if (!incoming.sharedWithoutPhoto) return false;
  if (!existing || existing.sharedWithoutPhoto) return false;
  return Boolean(existing.previewDataUrl);
}

/**
 * Persist the latest photo-match snapshot.
 * On quota pressure, drops the preview thumbnail then nearby stores.
 * Shared-link snapshots do not overwrite an owner session that still has a photo.
 */
export function saveAskLeafySession(
  input: Omit<AskLeafyPersistedMatch, "v" | "savedAt"> & {
    savedAt?: number;
  }
): boolean {
  if (!canUseSessionStorage() && !canUseLocalStorage()) return false;

  const payload: AskLeafyPersistedMatch = {
    ...input,
    v: 1,
    savedAt: input.savedAt ?? Date.now(),
    mode: "vision",
  };

  if (shouldPreserveOwnerPhotoSession(payload, peekAskLeafySession())) {
    // Keep owner photo session intact; shared view stays in memory / URL only.
    return true;
  }

  return writeLadder(payload);
}
