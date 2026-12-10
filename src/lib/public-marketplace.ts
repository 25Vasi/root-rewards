/**
 * Public marketplace views derived from durable shopApplications.
 * Only approved shops with at least one approved listing are exposed.
 * Pending / rejected listings are never included.
 */

import { resolvePublicListingImage } from "@/lib/listing-photo-validation";
import { dedupeShopsBySellerIdentity } from "@/lib/shop-dedupe";
import type { Product, SellerProduct, SellerProfile } from "@/types";

export type PublicMarketplaceListing = {
  id: string;
  name: string;
  price: number;
  category: string;
  listingType: "product" | "service" | "rental";
  status: "approved";
  stock: number;
  imageUrl?: string;
  description?: string;
  subtitle?: string;
  materials?: string;
  tags?: string[];
  ecoScore?: number;
  madeIn?: string;
};

export type PublicMarketplaceShop = {
  id: string;
  shopName: string;
  slug: string;
  sellerType: "business" | "individual";
  companyName: string;
  listings: PublicMarketplaceListing[];
};

export type PublicMarketplaceProduct = Product & {
  sellerUid: string;
  sellerId: string;
  shopName: string;
  shopSlug: string;
};

type ApplicationLike = {
  id: string;
  shopName: string;
  sellerType?: "business" | "individual";
  companyName?: string;
  slug?: string;
  email?: string;
  status: string;
  listings?: {
    id: string;
    name: string;
    price: number;
    category: string;
    listingType: "product" | "service" | "rental";
    status: string;
    stock: number;
    imageUrl?: string;
    description?: string;
    subtitle?: string;
    materials?: string;
    tags?: string[];
    ecoScore?: number;
    madeIn?: string;
  }[];
};

function listingHeroImage(listing: {
  imageUrl?: string;
  gallery?: string[];
}): string {
  return resolvePublicListingImage(listing);
}

/** Filter durable applications down to public-safe shops + approved listings. */
export function publicShopsFromApplications(
  applications: ApplicationLike[]
): PublicMarketplaceShop[] {
  type ShopWithEmail = PublicMarketplaceShop & { email?: string };
  const shops: ShopWithEmail[] = [];
  for (const application of applications) {
    if (application.status !== "approved") continue;
    if (application.id.startsWith("studio-product-")) continue;
    const shopName = application.shopName?.trim();
    if (!shopName) continue;
    const listings = (application.listings ?? [])
      .filter((row) => row.status === "approved")
      .map(
        (row): PublicMarketplaceListing => ({
          id: row.id,
          name: row.name,
          price: row.price,
          category: row.category,
          listingType: row.listingType,
          status: "approved",
          stock: row.stock,
          ...(row.imageUrl?.trim() ? { imageUrl: row.imageUrl.trim() } : {}),
          ...(row.description?.trim()
            ? { description: row.description.trim() }
            : {}),
          ...(row.subtitle?.trim() ? { subtitle: row.subtitle.trim() } : {}),
          ...(row.materials?.trim() ? { materials: row.materials.trim() } : {}),
          ...(row.tags?.length ? { tags: row.tags } : {}),
          ...(typeof row.ecoScore === "number" && row.ecoScore > 0
            ? { ecoScore: row.ecoScore }
            : {}),
          ...(row.madeIn?.trim() ? { madeIn: row.madeIn.trim() } : {}),
        })
      );
    if (listings.length === 0) continue;
    shops.push({
      id: application.id,
      shopName,
      slug: (application.slug || application.id).trim() || application.id,
      sellerType:
        application.sellerType === "individual" ? "individual" : "business",
      companyName: application.companyName?.trim() || shopName,
      listings,
      email: application.email?.trim() || "",
    });
  }
  const deduped = dedupeShopsBySellerIdentity(shops);
  // Strip email before returning — public API must not expose seller emails.
  return deduped.map((shop) => ({
    id: shop.id,
    shopName: shop.shopName,
    slug: shop.slug,
    sellerType: shop.sellerType,
    companyName: shop.companyName,
    listings: shop.listings,
  }));
}

export function publicShopToSellerProfile(
  shop: PublicMarketplaceShop
): SellerProfile {
  return {
    uid: shop.id,
    email: "",
    shopName: shop.shopName,
    slug: shop.slug,
    sellerType: shop.sellerType,
    bio: "",
    companyName: shop.companyName,
    status: "approved",
    products: shop.listings.map(
      (listing): SellerProduct => ({
        id: listing.id,
        name: listing.name,
        subtitle: listing.subtitle ?? "",
        description: listing.description ?? "",
        category: listing.category,
        tags: listing.tags ?? [],
        price: listing.price,
        ecoScore: listing.ecoScore ?? 0,
        stock: listing.stock,
        listingType: listing.listingType,
        status: "approved",
        imageUrl: listing.imageUrl,
        materials: listing.materials,
        madeIn: listing.madeIn,
        views: 0,
        sales: 0,
        createdAt: new Date().toISOString(),
      })
    ),
    earnings: {
      total: 0,
      pending: 0,
      available: 0,
      thisMonth: 0,
      orders: 0,
    },
    analytics: {
      views: 0,
      viewsThisMonth: 0,
      sales: 0,
      salesThisMonth: 0,
      conversionRate: 0,
    },
    payouts: [],
  };
}

export function publicListingToMarketplaceProduct(
  listing: PublicMarketplaceListing,
  shop: PublicMarketplaceShop
): PublicMarketplaceProduct {
  const listingType = listing.listingType;
  const isSolo = shop.sellerType === "individual";
  return {
    id: listing.id,
    name: listing.name,
    description:
      listing.description?.trim() ||
      listing.subtitle?.trim() ||
      shop.shopName,
    price: listing.price,
    imageUrl: listingHeroImage(listing),
    category: listing.category,
    sustainabilityScore: listing.ecoScore ?? 0,
    affiliateCommissionPercent: 10,
    sellerUid: shop.id,
    sellerId: shop.id,
    shopName: shop.shopName,
    shopSlug: shop.slug,
    commerceType: "first_party",
    listingType,
    stock: listing.stock,
    materials: listing.materials,
    tags: listing.tags,
    madeIn: listing.madeIn,
    providerType: isSolo ? "self_employed" : "company",
    providerName: shop.companyName || shop.shopName,
  };
}

export function publicProductsFromShops(
  shops: PublicMarketplaceShop[]
): PublicMarketplaceProduct[] {
  const out: PublicMarketplaceProduct[] = [];
  for (const shop of shops) {
    for (const listing of shop.listings) {
      out.push(publicListingToMarketplaceProduct(listing, shop));
    }
  }
  return out;
}

/** Client fetch — durable approved shops/products for every visitor. */
export async function fetchPublicMarketplace(): Promise<{
  shops: PublicMarketplaceShop[];
  products: PublicMarketplaceProduct[];
}> {
  try {
    const res = await fetch("/api/marketplace/public", { cache: "no-store" });
    if (!res.ok) {
      return { shops: [], products: [] };
    }
    const body = (await res.json().catch(() => ({}))) as {
      shops?: PublicMarketplaceShop[];
      products?: PublicMarketplaceProduct[];
    };
    return {
      shops: Array.isArray(body.shops) ? body.shops : [],
      products: Array.isArray(body.products) ? body.products : [],
    };
  } catch (err) {
    console.warn("[marketplace] public fetch failed", err);
    return { shops: [], products: [] };
  }
}
