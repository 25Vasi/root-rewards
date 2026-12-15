import { preferListingImageUrl } from "@/lib/listing-photo-validation";
import {
  findCatalogProductById,
  recommendationCatalog,
} from "@/lib/marketplace-catalog";
import type { ProductRecommendation } from "@/lib/recommendation-agent";
import type { VisionLabel } from "@/lib/vision/types";
import type { Product } from "@/types";

/** Same rules as marketplace cards: local path, https, or data:image. */
export function isAskLeafyRenderableImageUrl(
  url: string | null | undefined
): boolean {
  const s = String(url ?? "").trim();
  if (!s) return false;
  if (s.startsWith("data:image/")) return true;
  if (s.startsWith("/") && !s.startsWith("//")) return true;
  try {
    return new URL(s).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Resolve the catalog product image for a match card.
 * Re-looks up by id so shared-link / session-revived picks still show artwork
 * even when the in-memory product lost imageUrl.
 */
export function resolveAskLeafyCardImageUrl(
  productId: string | null | undefined,
  imageUrl?: string | null
): string | null {
  const fromCatalog = productId
    ? findCatalogProductById(productId)?.imageUrl
    : undefined;
  const resolved = preferListingImageUrl(imageUrl, fromCatalog) ?? fromCatalog;
  return isAskLeafyRenderableImageUrl(resolved)
    ? String(resolved).trim()
    : null;
}

export type CatalogSlice = {
  id: string;
  name: string;
  category: string;
  description: string;
  price: number;
  ecoScore: number;
};

/**
 * Prefer a renderable catalog hero image for Ask Leafy cards.
 * Used when share/session revive reloads products by id so cards always get
 * the same catalog artwork as the normal results path (not the user photo).
 */
export function withCatalogProductImage(product: Product): Product {
  const fresh = findCatalogProductById(product.id);
  const fromFresh = String(fresh?.imageUrl ?? "").trim();
  const fromProduct = String(product.imageUrl ?? "").trim();
  const imageUrl = fromFresh || fromProduct;
  if (!imageUrl) return product;
  if (!fresh) {
    return imageUrl === product.imageUrl ? product : { ...product, imageUrl };
  }
  if (imageUrl === product.imageUrl && imageUrl === fresh.imageUrl) {
    return product;
  }
  // Catalog row supplies the durable image; keep pick identity/fields otherwise.
  return { ...product, ...fresh, imageUrl };
}

/** Compact catalog for the vision model (keeps prompts lean). */
export function catalogForVisionPrompt(limit = 40): CatalogSlice[] {
  return recommendationCatalog()
    .filter((p) => p.listingType !== "service")
    .slice(0, limit)
    .map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      description: p.description.slice(0, 120),
      price: p.price,
      ecoScore: p.sustainabilityScore,
    }));
}

/**
 * Resolve products by id for Ask Leafy / share hydration.
 * Uses live catalog first, then seed (`findCatalogProductById`), so shared
 * links keep working when ids come from either source.
 */
export function productsByIds(ids: string[]): Product[] {
  const out: Product[] = [];
  for (const raw of ids) {
    const id = String(raw ?? "").trim();
    if (!id) continue;
    const p = findCatalogProductById(id);
    if (p && !out.some((x) => x.id === p.id)) {
      out.push(withCatalogProductImage(p));
    }
  }
  return out;
}

/** Keyword / category fallback when Grok doesn't return valid IDs. */
export function matchProductsByKeywords(
  keywords: string[],
  categoryHint: string | null,
  limit: number
): Product[] {
  const tokens = keywords
    .map((k) => k.toLowerCase().trim())
    .filter((k) => k.length > 1);
  const scored = recommendationCatalog()
    .filter((p) => p.listingType !== "service")
    .map((p) => {
      const hay = `${p.name} ${p.description} ${p.category}`.toLowerCase();
      let score = 0;
      for (const t of tokens) {
        if (hay.includes(t)) score += t.length > 4 ? 3 : 2;
      }
      if (categoryHint && p.category === categoryHint) score += 4;
      if (p.sustainabilityScore >= 90) score += 1;
      return { p, score };
    });
  scored.sort((a, b) => b.score - a.score || b.p.sustainabilityScore - a.p.sustainabilityScore);
  const hits = scored.filter((s) => s.score > 0).map((s) => s.p);
  if (hits.length >= limit) return hits.slice(0, limit);
  const fillers = scored
    .filter((s) => !hits.some((h) => h.id === s.p.id))
    .map((s) => s.p);
  return [...hits, ...fillers].slice(0, limit);
}

export function craftVisionPicks(
  products: Product[],
  labels: VisionLabel[],
  categoryHint: string | null,
  matchScores?: number[]
): ProductRecommendation[] {
  const labelText = labels.map((l) => l.label).join(", ");
  return products.map((raw, i) => {
    const product = withCatalogProductImage(raw);
    const sameCat = categoryHint && product.category === categoryHint;
    const visualSimilarity = Math.max(
      48,
      Math.min(
        98,
        matchScores?.[i] ??
          Math.round(94 - i * 7 + (sameCat ? 5 : 0) + (labels[0]?.confidence ?? 0.5) * 8)
      )
    );
    const tags = ["vision match", ...(sameCat ? [categoryHint.toLowerCase()] : [])];
    if (product.sustainabilityScore >= 90) tags.push("eco standout");
    return {
      product,
      score: visualSimilarity,
      reason: `Leafy sees a ~${visualSimilarity}% visual kinship${
        sameCat ? ` in ${categoryHint}` : ""
      }. Spotted: ${labelText || "eco everyday goods"}.`,
      matchTags: [...new Set(tags)],
    } satisfies ProductRecommendation;
  });
}
