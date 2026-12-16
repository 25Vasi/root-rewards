import { freshFetch } from "@/lib/fresh-fetch";
import { isLeaValleySeller } from "@/lib/lea-valley-guest";
import { preferListingImageUrl } from "@/lib/listing-photo-validation";
import { dedupeShopsBySellerIdentity } from "@/lib/shop-dedupe";
import {
  STUDIO_TEE_ECO,
  isStudioTeeName,
  studioProductFromApplication,
} from "@/lib/studio-listing";
import type { SellerProduct, SellerProfile } from "@/types";

/** Shop applications Admin → Sellers already lists. Not the marketplace catalog. */
export type AdminShopApplication = {
  id: string;
  shopName: string;
  sellerType: "business" | "individual";
  companyName: string;
  servicesOffered: string;
  email: string;
  /** Public shop slug when document id is the Firebase uid (or legacy slug id). */
  slug?: string;
  status: "pending" | "approved" | "cancelled";
  appliedAt: string;
  reviewedAt?: string;
  cancelledAt?: string;
  approvalEmailSentAt?: string;
  receivedEmailSentAt?: string;
  listings?: {
    id: string;
    name: string;
    price: number;
    category: string;
    listingType: "product" | "service" | "rental";
    status: "pending" | "approved" | "rejected";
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
    hirePeriodUnit?: SellerProduct["hirePeriodUnit"];
    minHirePeriods?: number;
    maxHirePeriods?: number;
    hireTerms?: string;
    priceNote?: string;
    deliveryMode?: SellerProduct["deliveryMode"];
    deliveryNote?: string;
    availabilityNote?: string;
    whatsIncluded?: string;
    requirements?: string;
    groupSize?: string;
    bookableSlots?: SellerProduct["bookableSlots"];
    depositAmount?: number;
    pickupDelivery?: SellerProduct["pickupDelivery"];
    condition?: string;
    vehicleMake?: string;
    vehicleModel?: string;
    vehicleYear?: string;
    oemNote?: string;
    liveEmailSentAt?: string;
  }[];
};

function listingTypeDetailsFromApplication(
  listing: NonNullable<AdminShopApplication["listings"]>[number]
): Partial<SellerProduct> {
  return {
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
    whatsIncluded:
      listing.whatsIncluded ||
      (listing.listingType === "service" || listing.listingType === "rental"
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
  };
}

function idKey(value?: string | null) {
  return (value ?? "").trim().toLowerCase();
}

function emailKey(value?: string | null) {
  return (value ?? "").trim().toLowerCase();
}

/** Match a Firestore application to a local seller by uid / slug / email — not shop name. */
export function applicationMatchesSeller(
  application: Pick<AdminShopApplication, "id" | "slug" | "email">,
  shop: Pick<SellerProfile, "uid" | "slug" | "email">
): boolean {
  const appId = idKey(application.id);
  const appSlug = idKey(application.slug);
  const shopUid = idKey(shop.uid);
  const shopSlug = idKey(shop.slug);
  if (appId && (appId === shopUid || appId === shopSlug)) return true;
  if (appSlug && (appSlug === shopUid || appSlug === shopSlug)) return true;
  const appEmail = emailKey(application.email);
  const shopEmail = emailKey(shop.email);
  return Boolean(appEmail && shopEmail && appEmail === shopEmail);
}

const DEMO_LEA_VALLEY_UID = "demo-lea-valley-cycle-hire";

export function shopNameKey(name?: string) {
  return (name ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function listingIdentity(product: { id: string; name: string }) {
  const name = shopNameKey(product.name);
  if (name === "forest buddies organic tee") return `name:${name}`;
  return `id:${product.id}`;
}

export function isForestBuddiesStudio(shop: {
  uid?: string;
  slug?: string;
  shopName?: string;
  companyName?: string;
}) {
  if ((shop.uid ?? "").startsWith("demo-")) return false;
  return (
    shopNameKey(shop.shopName) === "forest buddies studio" ||
    shopNameKey(shop.companyName) === "forest buddies studio" ||
    shop.uid === "forest-buddies-studio" ||
    shop.slug === "forest-buddies-studio"
  );
}

export function isAdminListingRow(product: {
  status?: string;
  listingType?: string;
}) {
  if (product.status === "pending" && product.listingType === "rental") {
    return false;
  }
  return true;
}

export function isDemoLeaValleyShop(shop: {
  uid: string;
  email?: string;
  products?: { id: string }[];
}) {
  if (shop.uid === DEMO_LEA_VALLEY_UID) return true;
  if (shop.email?.toLowerCase() === "hire@leavalleycycles.demo") return true;
  const products = shop.products ?? [];
  return (
    products.length > 0 &&
    products.every((product) => product.id.startsWith("demo-lv-pending"))
  );
}

export function isLeaValleyCycleHireShop(shop: {
  uid?: string;
  slug?: string;
  shopName?: string;
  tradingName?: string;
}) {
  if (isLeaValleySeller(shop)) return true;
  const label =
    `${shop.shopName ?? ""} ${shop.tradingName ?? ""} ${shop.slug ?? ""}`.toLowerCase();
  return label.includes("lea valley");
}

function isLeaValleyApplication(shop: {
  uid: string;
  email?: string;
  shopName?: string;
  tradingName?: string;
  slug?: string;
  products?: { id: string }[];
}) {
  return isLeaValleyCycleHireShop(shop) && !isDemoLeaValleyShop(shop);
}

export function visibleAdminSellers(allSellers: SellerProfile[]) {
  const hasApplication = allSellers.some((shop) => isLeaValleyApplication(shop));
  return allSellers.filter((shop) => {
    if (!isDemoLeaValleyShop(shop)) return true;
    return !hasApplication;
  });
}

function applicationToSellerProfile(
  application: AdminShopApplication
): SellerProfile {
  return {
    uid: application.id,
    email: application.email,
    shopName: application.shopName,
    slug: application.slug || application.id,
    sellerType: application.sellerType,
    bio: "",
    companyName: application.companyName,
    servicesOffered: application.servicesOffered,
    status: application.status === "approved" ? "approved" : "pending",
    appliedAt: application.appliedAt,
    products: (application.listings ?? []).map((listing) => ({
      id: listing.id,
      name: listing.name,
      subtitle: listing.subtitle ?? "",
      description: listing.description ?? "",
      category: listing.category,
      tags: listing.tags ?? [],
      price: listing.price,
      ecoScore: isStudioTeeName(listing.name)
        ? STUDIO_TEE_ECO
        : listing.ecoScore ?? 0,
      stock: listing.stock,
      listingType: listing.listingType,
      status: listing.status,
      imageUrl: listing.imageUrl,
      ...listingTypeDetailsFromApplication(listing),
      views: 0,
      sales: 0,
      createdAt: application.appliedAt,
    })),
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

/** Merge durable application.listings into a shop's product rows (by id). */
export function mergeProductsWithApplicationListings(
  products: SellerProduct[],
  listings: AdminShopApplication["listings"] | undefined,
  appliedAt?: string
): SellerProduct[] {
  if (!listings?.length) return products;
  const byId = new Map(products.map((product) => [product.id, product]));
  for (const listing of listings) {
    const existing = byId.get(listing.id);
    const details = listingTypeDetailsFromApplication(listing);
    if (existing) {
      byId.set(listing.id, {
        ...existing,
        name: existing.name || listing.name,
        category: existing.category || listing.category,
        price: existing.price || listing.price,
        stock: existing.stock || listing.stock,
        listingType: existing.listingType || listing.listingType,
        imageUrl: preferListingImageUrl(
          listing.imageUrl,
          existing.imageUrl
        ),
        description: listing.description?.trim() || existing.description,
        subtitle: listing.subtitle?.trim() || existing.subtitle,
        tags: listing.tags?.length ? listing.tags : existing.tags,
        ecoScore:
          listing.ecoScore && listing.ecoScore > 0
            ? listing.ecoScore
            : existing.ecoScore,
        ...details,
        materials: details.materials || existing.materials,
        madeIn: details.madeIn || existing.madeIn,
        // Firestore is the cross-device source of truth for review status.
        status: listing.status,
      });
      continue;
    }
    byId.set(listing.id, {
      id: listing.id,
      name: listing.name,
      subtitle: listing.subtitle ?? "",
      description: listing.description ?? "",
      category: listing.category,
      tags: listing.tags ?? [],
      price: listing.price,
      ecoScore: isStudioTeeName(listing.name)
        ? STUDIO_TEE_ECO
        : listing.ecoScore ?? 0,
      stock: listing.stock,
      listingType: listing.listingType,
      status: listing.status,
      imageUrl: listing.imageUrl,
      ...details,
      views: 0,
      sales: 0,
      createdAt: appliedAt || new Date().toISOString(),
    });
  }
  return Array.from(byId.values());
}

/**
 * Overlay Firestore application fields onto a local seller row.
 * Pending applications must stay visible for Admin review even when a
 * same-named demo / local shop already exists (identity match only).
 */
export function mergeSellerWithApplication(
  shop: SellerProfile,
  application: AdminShopApplication | undefined
): SellerProfile {
  if (!application) return shop;
  const next: SellerProfile = {
    ...shop,
    email: shop.email?.trim() || application.email,
    companyName: shop.companyName || application.companyName,
    servicesOffered: shop.servicesOffered || application.servicesOffered,
    sellerType: shop.sellerType ?? application.sellerType,
    appliedAt: shop.appliedAt || application.appliedAt,
    slug: shop.slug || application.slug || application.id,
    products: mergeProductsWithApplicationListings(
      shop.products ?? [],
      application.listings,
      application.appliedAt
    ),
  };
  // Applicant cancelled — drop Pending so Admin does not keep a stale queue row.
  if (application.status === "cancelled") {
    if (shop.status === "pending") {
      return {
        ...next,
        status: "none",
        approvedAt: undefined,
        canceledAt: application.cancelledAt || shop.canceledAt,
        // Keep local products; cancelled apps should not invent listings.
        products: shop.products,
      };
    }
    return shop;
  }
  if (application.status === "approved" && shop.status === "pending") {
    return {
      ...next,
      status: "approved",
      approvedAt: shop.approvedAt || application.reviewedAt,
    };
  }
  // Recover broken local rows (none/rejected) and keep Pending for review.
  if (
    application.status === "pending" &&
    shop.status !== "approved" &&
    shop.status !== "paused"
  ) {
    return { ...next, status: "pending", approvedAt: undefined };
  }
  return next;
}

/**
 * The signed-in seller's Firestore application.
 * Prefer an approved uid-keyed doc over a legacy email/slug twin.
 */
export function pickOwnShopApplication(
  applications: readonly AdminShopApplication[],
  user: { uid?: string | null; email?: string | null }
): AdminShopApplication | null {
  const uid = (user.uid ?? "").trim().toLowerCase();
  const email = (user.email ?? "").trim().toLowerCase();
  if (!uid && !email) return null;
  const matches = applications.filter((app) => {
    if (!app?.id || app.id.startsWith("studio-product-")) return false;
    if (app.status !== "approved" && app.status !== "pending") return false;
    const id = app.id.trim().toLowerCase();
    const appEmail = (app.email ?? "").trim().toLowerCase();
    if (uid && id === uid) return true;
    if (email && appEmail && appEmail === email) return true;
    return false;
  });
  if (matches.length === 0) return null;
  matches.sort((a, b) => {
    const rank = (status: string) => (status === "approved" ? 2 : 1);
    const byStatus = rank(b.status) - rank(a.status);
    if (byStatus !== 0) return byStatus;
    const aUid = a.id.trim().toLowerCase() === uid ? 1 : 0;
    const bUid = b.id.trim().toLowerCase() === uid ? 1 : 0;
    return bUid - aUid;
  });
  return matches[0];
}

/**
 * Copy a durable shop onto this device.
 * A phone with empty localStorage otherwise never sees an approved shop.
 * A local approved listing is not downgraded to pending (desktop stays put);
 * an admin rejection still wins.
 */
export function adoptSignedInShopApplication(
  local: SellerProfile | null,
  application: AdminShopApplication,
  uid: string,
  email?: string | null
): SellerProfile | null {
  const authUid = uid.trim();
  if (!authUid) return local;
  if (application.id.startsWith("studio-product-")) return local;
  if (application.status !== "approved" && application.status !== "pending") {
    return local;
  }
  if (local?.status === "paused") return local;

  const authEmail = (email ?? "").trim();
  if (!local) {
    const created = applicationToSellerProfile(application);
    const approved = application.status === "approved";
    return {
      ...created,
      uid: authUid,
      email: authEmail || created.email,
      slug: (application.slug || created.slug || application.id).trim(),
      status: approved ? "approved" : "pending",
      approvedAt: approved ? application.reviewedAt : undefined,
    };
  }

  const listings = (application.listings ?? []).map((listing) => {
    const existing = local.products.find((product) => product.id === listing.id);
    if (existing?.status === "approved" && listing.status === "pending") {
      return { ...listing, status: "approved" as const };
    }
    return listing;
  });
  const merged = mergeSellerWithApplication(local, { ...application, listings });
  const status =
    application.status === "approved" &&
    merged.status !== "approved" &&
    merged.status !== "paused"
      ? "approved"
      : merged.status;
  return {
    ...merged,
    uid: authUid,
    status,
    email: merged.email?.trim() || authEmail || application.email,
    slug: (merged.slug || application.slug || application.id).trim(),
    approvedAt:
      status === "approved"
        ? merged.approvedAt || application.reviewedAt
        : merged.approvedAt,
  };
}

function applicationShopsFrom(
  shopApplications: AdminShopApplication[],
  visibleSellers: SellerProfile[],
  studioFallback: boolean
): SellerProfile[] {
  const shopRows = shopApplications.filter(
    (application) => !application.id.startsWith("studio-product-")
  );
  const submitted =
    !studioFallback ||
    shopRows.some(
      (application) =>
        application.shopName.trim().toLowerCase() === "forest buddies studio"
    )
      ? shopRows
      : [
          ...shopRows,
          {
            id: "forest-buddies-studio",
            shopName: "Forest Buddies Studio",
            sellerType: "business" as const,
            companyName: "Forest Buddies Studio",
            servicesOffered: "Products / goods",
            email: "",
            status: "pending" as const,
            appliedAt: "2026-10-10T00:00:00.000Z",
          },
        ];
  // Dedupe by uid/slug/email only — never drop a pending app just because a
  // demo or unrelated local shop shares the same display name (PR #15 bug).
  return submitted
    .filter((application) => {
      if (
        application.status !== "pending" &&
        application.status !== "approved"
      ) {
        return false;
      }
      if (!application.shopName.trim()) return false;
      return !visibleSellers.some((shop) =>
        applicationMatchesSeller(application, shop)
      );
    })
    .map(applicationToSellerProfile);
}

/** Same shop list Admin → Sellers already shows. Does not write storage. */
export function buildShopsForAdmin(
  allSellers: SellerProfile[],
  shopApplications: AdminShopApplication[],
  options?: { studioFallback?: boolean }
): { shops: SellerProfile[]; applicationShops: SellerProfile[] } {
  const shopRows = shopApplications.filter(
    (application) => !application.id.startsWith("studio-product-")
  );
  const visibleSellers = visibleAdminSellers(allSellers).map((shop) => {
    const match = shopRows.find((application) =>
      applicationMatchesSeller(application, shop)
    );
    return mergeSellerWithApplication(shop, match);
  });
  const applicationShops = applicationShopsFrom(
    shopApplications,
    visibleSellers,
    options?.studioFallback !== false
  );
  // Collapse uid-keyed + legacy slug-keyed rows for the same seller.
  const combined = dedupeShopsBySellerIdentity([
    ...visibleSellers,
    ...applicationShops,
  ]);
  const studioRows = combined.filter((shop) => isForestBuddiesStudio(shop));
  if (studioRows.length === 0) {
    return { shops: combined, applicationShops };
  }
  const seen = new Set<string>();
  const products: SellerProduct[] = [];
  let owner: SellerProfile | undefined;
  const addProductRow = (
    product: SellerProduct,
    shop?: SellerProfile,
    shared = false
  ) => {
    const key = listingIdentity(product);
    if (seen.has(key)) {
      if (!shared) return;
      const index = products.findIndex((row) => listingIdentity(row) === key);
      if (index >= 0) {
        const prev = products[index];
        const imageUrl = product.imageUrl?.trim() || prev.imageUrl;
        const ecoScore = product.ecoScore > 0 ? product.ecoScore : prev.ecoScore;
        products[index] = { ...prev, ...product, imageUrl, ecoScore };
      }
      return;
    }
    seen.add(key);
    products.push(product);
    if (!owner && shop && isForestBuddiesStudio(shop)) owner = shop;
  };
  for (const shop of studioRows) {
    for (const product of shop.products ?? []) addProductRow(product, shop);
  }
  for (const shop of allSellers) {
    if (shop.uid.startsWith("demo-")) continue;
    const studioShop = isForestBuddiesStudio(shop);
    const taken = studioShop
      ? shop.products
      : shop.products.filter(
          (product) => shopNameKey(product.name) === "forest buddies organic tee"
        );
    if (taken.length === 0) continue;
    if (!owner) owner = shop;
    for (const product of taken) addProductRow(product, shop);
  }
  for (const application of shopApplications) {
    const product = studioProductFromApplication(application);
    if (product) addProductRow(product, undefined, true);
  }
  const keeper =
    studioRows.find((shop) => shop.appliedAt?.startsWith("2026-10-10")) ??
    studioRows.find((shop) => shop.uid === "forest-buddies-studio") ??
    studioRows[0];
  const studioShop: SellerProfile = {
    ...keeper,
    uid: owner && isForestBuddiesStudio(owner) ? owner.uid : keeper.uid,
    products,
  };
  return {
    shops: [
      ...combined.filter((shop) => !isForestBuddiesStudio(shop)),
      studioShop,
    ],
    applicationShops,
  };
}

export type AdminShopCounts = {
  /** Every row on Admin → Sellers (`buildShopsForAdmin`). */
  total: number;
  pending: number;
  approved: number;
  paused: number;
  /** Seeded soft-launch demo shops (uid `demo-*`) included in `total`. */
  demo: number;
};

export function isDemoShopUid(uid?: string | null) {
  return (uid ?? "").trim().toLowerCase().startsWith("demo-");
}

/** Shop counts for Admin → Sellers and Overview — pass `buildShopsForAdmin().shops`. */
export function summarizeAdminShopCounts(
  shops: Pick<SellerProfile, "uid" | "status">[]
): AdminShopCounts {
  const counts: AdminShopCounts = {
    total: shops.length,
    pending: 0,
    approved: 0,
    paused: 0,
    demo: 0,
  };
  for (const shop of shops) {
    if (shop.status === "pending") counts.pending += 1;
    else if (shop.status === "approved") counts.approved += 1;
    else if (shop.status === "paused") counts.paused += 1;
    if (isDemoShopUid(shop.uid)) counts.demo += 1;
  }
  return counts;
}

/**
 * Distinct people admin can see: seller shops (excluding seeded demo shops)
 * plus membership ledger rows. Keyed by email, falling back to uid / Stripe
 * customer id, so one person with a shop and a membership counts once.
 */
export function countKnownAccounts(
  shops: Pick<SellerProfile, "uid" | "email">[],
  members: { email?: string | null; stripeCustomerId?: string | null }[]
): number {
  const keys = new Set<string>();
  const uidOnly = new Set<string>();
  const emailUids = new Set<string>();
  for (const shop of shops) {
    if (isDemoShopUid(shop.uid)) continue;
    const email = emailKey(shop.email);
    const uid = idKey(shop.uid);
    if (email) {
      keys.add(`email:${email}`);
      if (uid) emailUids.add(uid);
    } else if (uid) {
      uidOnly.add(uid);
    }
  }
  for (const uid of uidOnly) {
    if (!emailUids.has(uid)) keys.add(`uid:${uid}`);
  }
  for (const member of members) {
    const email = emailKey(member.email);
    const customer = idKey(member.stripeCustomerId);
    if (email) keys.add(`email:${email}`);
    else if (customer) keys.add(`stripe:${customer}`);
  }
  return keys.size;
}

export type AdminPendingProduct = {
  seller: SellerProfile;
  product: SellerProduct;
};

/** Pending shops and pending products already on that shop list. */
export function pendingOnAdminShops(shops: SellerProfile[]): {
  shops: SellerProfile[];
  products: AdminPendingProduct[];
} {
  return {
    shops: shops.filter((shop) => shop.status === "pending"),
    products: shops.flatMap((seller) =>
      (seller.products ?? [])
        .filter(
          (product) =>
            (product.status ?? "pending") === "pending" &&
            isAdminListingRow(product)
        )
        .map((product) => ({ seller, product }))
    ),
  };
}

export type PendingListingsAlertSummary = {
  total: number;
  products: number;
  services: number;
  /** Human-readable headline for Admin Overview (pluralised). */
  headline: string;
  /** Calm empty-state copy when nothing is waiting. */
  emptyHeadline: string;
};

function countPhrase(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * Overview banner copy for pending seller listings.
 * Counts match `pendingOnAdminShops(...).products` (Admin → Sellers queue).
 */
export function summarizePendingAdminListings(
  pending: AdminPendingProduct[]
): PendingListingsAlertSummary {
  let products = 0;
  let services = 0;
  for (const row of pending) {
    if (row.product.listingType === "service") services += 1;
    else products += 1;
  }
  const total = products + services;
  const emptyHeadline = "All caught up — no listings waiting for approval";

  let headline = emptyHeadline;
  if (total > 0) {
    if (products > 0 && services > 0) {
      headline = `${countPhrase(products, "product", "products")} and ${countPhrase(services, "service", "services")} waiting for approval`;
    } else if (services > 0) {
      headline = `${countPhrase(services, "service", "services")} waiting for approval`;
    } else {
      headline = `${countPhrase(products, "listing", "listings")} waiting for approval`;
    }
  }

  return { total, products, services, headline, emptyHeadline };
}

export type AdminPendingAlertSummary = {
  /** Pending seller applications — same as Sellers "awaiting approval". */
  applications: number;
  applicationsHeadline: string | null;
  listings: PendingListingsAlertSummary;
  /** Applications + listings; drives the Sellers nav badge. */
  total: number;
  emptyHeadline: string;
};

/** Overview + nav summary for the whole `pendingOnAdminShops` queue. */
export function summarizeAdminPendingQueue(queue: {
  shops: SellerProfile[];
  products: AdminPendingProduct[];
}): AdminPendingAlertSummary {
  const applications = queue.shops.length;
  const listings = summarizePendingAdminListings(queue.products);
  return {
    applications,
    applicationsHeadline:
      applications > 0
        ? `${countPhrase(applications, "seller application", "seller applications")} waiting for approval`
        : null,
    listings,
    total: applications + listings.total,
    emptyHeadline:
      "All caught up — no seller applications or listings waiting for approval",
  };
}

export type AdminSellersView = "shops" | "listings";

export function parseAdminSellersView(
  value: string | null | undefined
): AdminSellersView | null {
  return value === "shops" || value === "listings" ? value : null;
}

/** Deep link into Admin → Sellers; the admin page reads `tab`, `view`, `shop`. */
export function adminSellersHref(options?: {
  view?: AdminSellersView;
  shop?: string | null;
}): string {
  const params = new URLSearchParams({ tab: "sellers" });
  if (options?.view) params.set("view", options.view);
  const shop = options?.shop?.trim();
  if (shop) params.set("shop", shop);
  return `/admin?${params.toString()}`;
}

/** The approved Studio shop Admin already lists. Does not read the marketplace catalog. */
export async function loadApprovedStudioShop(): Promise<SellerProfile | null> {
  let applications: AdminShopApplication[] = [];
  try {
    const res = await freshFetch("/api/shop-applications");
    if (!res.ok) return null;
    const body = (await res.json()) as { applications?: AdminShopApplication[] };
    applications = body.applications ?? [];
  } catch {
    return null;
  }
  const { shops } = buildShopsForAdmin([], applications, {
    studioFallback: false,
  });
  const studio = shops.find((shop) => isForestBuddiesStudio(shop));
  if (!studio || studio.status !== "approved") return null;
  return { ...studio, slug: "forest-buddies-studio", status: "approved" };
}

export type WatchShopApplicationsHandlers = {
  onRows: (rows: AdminShopApplication[]) => void;
  onError?: (message: string | null) => void;
  onLoading?: (loading: boolean) => void;
  /** Forward Firebase ID token so REST list evaluates request.auth when needed. */
  getAccessToken?: () => Promise<string | null | undefined>;
};

/** Re-read the same shop applications while Admin is open. Does not write sellers. */
export function watchShopApplications(
  onRowsOrHandlers:
    | ((rows: AdminShopApplication[]) => void)
    | WatchShopApplicationsHandlers
): () => void {
  const handlers: WatchShopApplicationsHandlers =
    typeof onRowsOrHandlers === "function"
      ? { onRows: onRowsOrHandlers }
      : onRowsOrHandlers;
  let cancelled = false;
  let last = "";
  let seen = false;
  const load = () => {
    handlers.onLoading?.(true);
    void (async () => {
      const headers: HeadersInit = {};
      try {
        const token = await handlers.getAccessToken?.();
        if (token?.trim()) {
          (headers as Record<string, string>).Authorization =
            `Bearer ${token.trim()}`;
        }
      } catch {
        // List still works with public read; token is best-effort for rules.
      }
      return freshFetch("/api/shop-applications", { headers });
    })()
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as {
          applications?: AdminShopApplication[];
          error?: string;
          reason?: string;
        };
        return { ok: res.ok, status: res.status, body };
      })
      .then(({ ok, status, body }) => {
        if (cancelled) return;
        const rows = body.applications ?? [];
        if (!ok) {
          const reason = body.reason;
          handlers.onError?.(
            body.error ||
              (reason === "api_key_restricted"
                ? "Could not load shop applications (API key restriction). Prefer FIREBASE_SERVICE_ACCOUNT."
                : reason === "missing_auth"
                  ? "Sign in required to load shop applications."
                  : reason === "rules_denied"
                    ? "Firestore rules denied listing shop applications. Deploy updated rules."
                    : `Could not load shop applications (${status}). Check FIREBASE_SERVICE_ACCOUNT / Firestore rules.`)
          );
        } else {
          handlers.onError?.(body.error ?? null);
        }
        const next = JSON.stringify(rows);
        if (seen && next === last && ok) {
          handlers.onLoading?.(false);
          return;
        }
        seen = true;
        last = next;
        handlers.onRows(rows);
        handlers.onLoading?.(false);
      })
      .catch((err) => {
        if (cancelled) return;
        const message =
          err instanceof Error
            ? err.message
            : "Could not load shop applications.";
        handlers.onError?.(message);
        if (!seen) {
          seen = true;
          handlers.onRows([]);
        }
        handlers.onLoading?.(false);
      });
  };
  load();
  const timer = window.setInterval(() => {
    if (document.visibilityState === "visible") load();
  }, 5000);
  const onVisible = () => {
    if (document.visibilityState === "visible") load();
  };
  window.addEventListener("focus", load);
  document.addEventListener("visibilitychange", onVisible);
  const onRefresh = () => load();
  window.addEventListener("forest-buddies-shop-applications-refresh", onRefresh);
  return () => {
    cancelled = true;
    window.clearInterval(timer);
    window.removeEventListener("focus", load);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener(
      "forest-buddies-shop-applications-refresh",
      onRefresh
    );
  };
}

/** Manual Admin refresh — same source as the realtime poll. */
export function refreshShopApplicationsNow() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new Event("forest-buddies-shop-applications-refresh")
  );
}
