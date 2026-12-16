/**
 * Public marketplace views derived from durable shopApplications.
 * Only approved shops with at least one approved listing are exposed.
 * Pending / rejected listings are never included.
 */

import { freshFetch } from "@/lib/fresh-fetch";
import {
  LISTING_PLACEHOLDER_IMAGE,
  preferListingImageUrl,
  resolvePublicListingImage,
} from "@/lib/listing-photo-validation";
import { dedupeShopsBySellerIdentity } from "@/lib/shop-dedupe";
import type {
  BookableSlots,
  HirePeriodUnit,
  PickupDeliveryOption,
  Product,
  SellerProduct,
  SellerProfile,
  ServiceDeliveryMode,
} from "@/types";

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
  careNotes?: string;
  dimensions?: string;
  fitGuide?: string;
  duration?: string;
  hirePeriod?: string;
  hirePeriodUnit?: HirePeriodUnit;
  minHirePeriods?: number;
  maxHirePeriods?: number;
  hireTerms?: string;
  priceNote?: string;
  deliveryMode?: ServiceDeliveryMode;
  deliveryNote?: string;
  availabilityNote?: string;
  whatsIncluded?: string;
  requirements?: string;
  groupSize?: string;
  bookableSlots?: BookableSlots;
  depositAmount?: number;
  pickupDelivery?: PickupDeliveryOption;
  condition?: string;
  vehicleMake?: string;
  vehicleModel?: string;
  vehicleYear?: string;
  oemNote?: string;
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
  listings?: Array<
    Omit<PublicMarketplaceListing, "status"> & { status: string }
  >;
};

function pickOptionalString(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function publicListingDetails(
  row: NonNullable<ApplicationLike["listings"]>[number]
): Partial<PublicMarketplaceListing> {
  return {
    ...(pickOptionalString(row.imageUrl) ? { imageUrl: row.imageUrl!.trim() } : {}),
    ...(pickOptionalString(row.description)
      ? { description: row.description!.trim() }
      : {}),
    ...(pickOptionalString(row.subtitle) ? { subtitle: row.subtitle!.trim() } : {}),
    ...(pickOptionalString(row.materials) ? { materials: row.materials!.trim() } : {}),
    ...(row.tags?.length ? { tags: row.tags } : {}),
    ...(typeof row.ecoScore === "number" && row.ecoScore > 0
      ? { ecoScore: row.ecoScore }
      : {}),
    ...(pickOptionalString(row.madeIn) ? { madeIn: row.madeIn!.trim() } : {}),
    ...(pickOptionalString(row.careNotes) ? { careNotes: row.careNotes!.trim() } : {}),
    ...(pickOptionalString(row.dimensions)
      ? { dimensions: row.dimensions!.trim() }
      : {}),
    ...(pickOptionalString(row.fitGuide) ? { fitGuide: row.fitGuide!.trim() } : {}),
    ...(pickOptionalString(row.duration) ? { duration: row.duration!.trim() } : {}),
    ...(pickOptionalString(row.hirePeriod)
      ? { hirePeriod: row.hirePeriod!.trim() }
      : {}),
    ...(row.hirePeriodUnit ? { hirePeriodUnit: row.hirePeriodUnit } : {}),
    ...(typeof row.minHirePeriods === "number"
      ? { minHirePeriods: row.minHirePeriods }
      : {}),
    ...(typeof row.maxHirePeriods === "number"
      ? { maxHirePeriods: row.maxHirePeriods }
      : {}),
    ...(pickOptionalString(row.hireTerms) ? { hireTerms: row.hireTerms!.trim() } : {}),
    ...(pickOptionalString(row.priceNote) ? { priceNote: row.priceNote!.trim() } : {}),
    ...(row.deliveryMode ? { deliveryMode: row.deliveryMode } : {}),
    ...(pickOptionalString(row.deliveryNote)
      ? { deliveryNote: row.deliveryNote!.trim() }
      : {}),
    ...(pickOptionalString(row.availabilityNote)
      ? { availabilityNote: row.availabilityNote!.trim() }
      : {}),
    ...(pickOptionalString(row.whatsIncluded)
      ? { whatsIncluded: row.whatsIncluded!.trim() }
      : {}),
    ...(pickOptionalString(row.requirements)
      ? { requirements: row.requirements!.trim() }
      : {}),
    ...(pickOptionalString(row.groupSize) ? { groupSize: row.groupSize!.trim() } : {}),
    ...(row.bookableSlots ? { bookableSlots: row.bookableSlots } : {}),
    ...(typeof row.depositAmount === "number"
      ? { depositAmount: row.depositAmount }
      : {}),
    ...(row.pickupDelivery ? { pickupDelivery: row.pickupDelivery } : {}),
    ...(pickOptionalString(row.condition) ? { condition: row.condition!.trim() } : {}),
    ...(pickOptionalString(row.vehicleMake)
      ? { vehicleMake: row.vehicleMake!.trim() }
      : {}),
    ...(pickOptionalString(row.vehicleModel)
      ? { vehicleModel: row.vehicleModel!.trim() }
      : {}),
    ...(pickOptionalString(row.vehicleYear)
      ? { vehicleYear: row.vehicleYear!.trim() }
      : {}),
    ...(pickOptionalString(row.oemNote) ? { oemNote: row.oemNote!.trim() } : {}),
  };
}

function listingHeroImage(listing: {
  imageUrl?: string;
  gallery?: string[];
}): string {
  return resolvePublicListingImage(listing) || LISTING_PLACEHOLDER_IMAGE;
}

/** Filter durable applications down to public-safe shops + approved listings. */
export function publicShopsFromApplications(
  applications: ApplicationLike[]
): PublicMarketplaceShop[] {
  type ShopWithEmail = PublicMarketplaceShop & { email?: string };
  const shops: ShopWithEmail[] = [];
  for (const application of applications) {
    const status = String(application.status ?? "").trim().toLowerCase();
    if (status !== "approved") continue;
    if (application.id.startsWith("studio-product-")) continue;
    const shopName = application.shopName?.trim();
    if (!shopName) continue;
    const listings = (application.listings ?? [])
      .filter((row) => {
        const listingStatus = String(row.status ?? "").trim().toLowerCase();
        return listingStatus === "approved" || row.status === "approved";
      })
      .map(
        (row): PublicMarketplaceListing => ({
          id: row.id,
          name: row.name,
          price: row.price,
          category: row.category,
          listingType: row.listingType,
          status: "approved",
          stock: row.stock,
          ...publicListingDetails(row),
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
        careNotes: listing.careNotes,
        dimensions: listing.dimensions,
        fitGuide: listing.fitGuide,
        duration: listing.duration,
        hirePeriod: listing.hirePeriod,
        hirePeriodUnit: listing.hirePeriodUnit,
        minHirePeriods: listing.minHirePeriods,
        maxHirePeriods: listing.maxHirePeriods,
        hireTerms: listing.hireTerms,
        priceNote: listing.priceNote,
        deliveryMode: listing.deliveryMode,
        deliveryNote: listing.deliveryNote,
        availabilityNote: listing.availabilityNote,
        whatsIncluded: listing.whatsIncluded,
        requirements: listing.requirements,
        groupSize: listing.groupSize,
        bookableSlots: listing.bookableSlots,
        depositAmount: listing.depositAmount,
        pickupDelivery: listing.pickupDelivery,
        condition: listing.condition,
        vehicleMake: listing.vehicleMake,
        vehicleModel: listing.vehicleModel,
        vehicleYear: listing.vehicleYear,
        oemNote: listing.oemNote,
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
    careNotes: listing.careNotes,
    dimensions: listing.dimensions,
    fitGuide: listing.fitGuide,
    duration: listing.duration,
    hirePeriod: listing.hirePeriod,
    hirePeriodUnit: listing.hirePeriodUnit,
    minHirePeriods: listing.minHirePeriods,
    maxHirePeriods: listing.maxHirePeriods,
    hireTerms: listing.hireTerms,
    priceNote: listing.priceNote,
    deliveryMode: listing.deliveryMode,
    deliveryNote: listing.deliveryNote,
    availabilityNote: listing.availabilityNote,
    whatsIncluded:
      listing.whatsIncluded ||
      (listingType === "service" || listingType === "rental"
        ? listing.materials
        : undefined),
    requirements: listing.requirements,
    groupSize: listing.groupSize,
    bookableSlots: listing.bookableSlots,
    depositAmount: listing.depositAmount,
    pickupDelivery: listing.pickupDelivery,
    condition: listing.condition,
    vehicleMake: listing.vehicleMake,
    vehicleModel: listing.vehicleModel,
    vehicleYear: listing.vehicleYear,
    oemNote: listing.oemNote,
    providerType: isSolo ? "self_employed" : "company",
    providerName: shop.companyName || shop.shopName,
    areaServed:
      listingType === "service"
        ? listing.deliveryNote || listing.madeIn
        : undefined,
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

export type PublicMarketplaceFetch = {
  /** False when the network failed. Callers should keep the previous list. */
  ok: boolean;
  shops: PublicMarketplaceShop[];
  products: PublicMarketplaceProduct[];
};

/**
 * Merge two catalog rows. A later row wins, but a cache or Firestore
 * snapshot must not erase shop identity (that drops the row from the
 * default eco filter and hides a newly approved shop).
 */
export function mergeCatalogProduct(prev: Product | undefined, row: Product): Product {
  if (!prev) return row;
  return {
    ...prev,
    ...row,
    sellerUid: row.sellerUid?.trim() || prev.sellerUid,
    sellerId: row.sellerId?.trim() || prev.sellerId,
    shopName: row.shopName?.trim() || prev.shopName,
    shopSlug: row.shopSlug?.trim() || prev.shopSlug,
    imageUrl:
      preferListingImageUrl(row.imageUrl, prev.imageUrl) ||
      prev.imageUrl ||
      row.imageUrl ||
      "",
    materials: row.materials || prev.materials,
    tags: row.tags?.length ? row.tags : prev.tags,
    description:
      row.description?.trim() && row.description.trim() !== (row.shopName || "")
        ? row.description
        : prev.description || row.description,
    sustainabilityScore:
      row.sustainabilityScore > 0
        ? row.sustainabilityScore
        : prev.sustainabilityScore ?? row.sustainabilityScore,
  };
}

export function mergeCatalogProducts(groups: Product[][]): Product[] {
  const byId = new Map<string, Product>();
  for (const group of groups) {
    for (const row of group) {
      if (!row?.id) continue;
      byId.set(row.id, mergeCatalogProduct(byId.get(row.id), row));
    }
  }
  return Array.from(byId.values());
}

/** Client fetch — durable approved shops/products for every visitor. */
export async function fetchPublicMarketplace(): Promise<PublicMarketplaceFetch> {
  try {
    const res = await freshFetch("/api/marketplace/public");
    if (!res.ok) {
      return { ok: false, shops: [], products: [] };
    }
    const body = (await res.json().catch(() => ({}))) as {
      shops?: PublicMarketplaceShop[];
      products?: PublicMarketplaceProduct[];
    };
    return {
      ok: true,
      shops: Array.isArray(body.shops) ? body.shops : [],
      products: Array.isArray(body.products) ? body.products : [],
    };
  } catch (err) {
    console.warn("[marketplace] public fetch failed", err);
    return { ok: false, shops: [], products: [] };
  }
}
