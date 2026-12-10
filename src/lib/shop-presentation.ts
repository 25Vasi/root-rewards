import {
  isDurableListingPhoto,
  resolvePublicListingImage,
} from "@/lib/listing-photo-validation";
import { isStudioOrganicTee } from "@/lib/studio-listing";
import type { SellerProduct } from "@/types";

/** Category → soft photo palette for shop cards (no stock photos required). */
const CATEGORY_SCENES: Record<
  string,
  { from: string; to: string; accent: string; motif: "leaf" | "wave" | "wood" | "cloth" }
> = {
  Kitchen: {
    from: "#e8f5e9",
    to: "#c8e6c9",
    accent: "#2d6a4f",
    motif: "wood",
  },
  Accessories: {
    from: "#e0f2fe",
    to: "#bae6fd",
    accent: "#0369a1",
    motif: "wave",
  },
  Beauty: {
    from: "#fce7f3",
    to: "#fbcfe8",
    accent: "#9d174d",
    motif: "leaf",
  },
  Home: {
    from: "#fef3c7",
    to: "#fde68a",
    accent: "#92400e",
    motif: "cloth",
  },
  Apparel: {
    from: "#ecfdf5",
    to: "#a7f3d0",
    accent: "#065f46",
    motif: "cloth",
  },
};

const FALLBACK_SCENE = {
  from: "#e8ede9",
  to: "#95d5b2",
  accent: "#1b4332",
  motif: "leaf" as const,
};

export function productScene(product: Pick<SellerProduct, "category" | "id">) {
  return CATEGORY_SCENES[product.category] ?? FALLBACK_SCENE;
}

/** Stable illustration path for demo / seeded listings. */
export function defaultProductImage(
  product: Pick<SellerProduct, "id" | "category" | "imageUrl" | "gallery">
): string {
  const resolved = resolvePublicListingImage(product);
  if (isDurableListingPhoto(resolved)) return resolved;
  const map: Record<string, string> = {
    "demo-gg-1": "/shop/sponge.svg",
    "demo-gg-2": "/shop/servers.svg",
    "demo-gg-3": "/shop/linen.svg",
    "demo-tl-1": "/shop/bottle.svg",
    "demo-tl-2": "/shop/tote.svg",
    "demo-tl-3": "/shop/pouch.svg",
  };
  if (map[product.id]) return map[product.id];
  const cat = (product.category || "").toLowerCase();
  if (cat.includes("kitchen")) return "/shop/servers.svg";
  if (cat.includes("access")) return "/shop/tote.svg";
  // Demo / seeded SVG placeholders only — never invent a photo for real listings.
  if (product.id.startsWith("demo-")) return "/shop/linen.svg";
  return resolved;
}

export function productGallery(
  product: Pick<SellerProduct, "id" | "category" | "imageUrl" | "gallery"> & {
    name?: string;
  }
): string[] {
  if (isStudioOrganicTee(product)) {
    const saved = product.imageUrl?.trim();
    if (!saved) return [];
    const rest = (product.gallery ?? []).filter(
      (url) => url?.trim() && url.trim() !== saved
    );
    return [saved, ...rest];
  }
  const hero = resolvePublicListingImage(product);
  if (isDurableListingPhoto(hero)) {
    const rest = (product.gallery ?? []).filter(
      (url) => url?.trim() && url.trim() !== hero
    );
    return [hero, ...rest];
  }
  if (product.gallery && product.gallery.length > 0) {
    const photos = product.gallery.filter((url) => url?.trim());
    if (photos.length > 0 && isDurableListingPhoto(photos[0])) return photos;
  }
  const fallback = defaultProductImage(product);
  if (product.id.startsWith("demo-")) {
    const alts = ["/shop/linen.svg", "/shop/sponge.svg", "/shop/tote.svg"].filter(
      (u) => u !== fallback
    );
    return [fallback, ...alts.slice(0, 2)];
  }
  return [fallback];
}
