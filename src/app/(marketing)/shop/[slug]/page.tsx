"use client";

import { Leaf } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { useForegroundRefresh } from "@/hooks/use-foreground-refresh";

import { MarketplaceBrandBadge } from "@/components/brand/brand-mark";
import { ShopHero } from "@/components/shop/shop-hero";
import { ShopProductCard } from "@/components/shop/shop-product-card";
import { ShopProductDetail } from "@/components/shop/shop-product-detail";
import { LeaValleyHireRequestForm } from "@/components/marketplace/lea-valley-hire-request-form";
import { ServiceTimeRequestForm } from "@/components/marketplace/service-time-request-form";
import { ShopStoryAndImpact } from "@/components/shop/shop-story";
import { ShopTrustBar } from "@/components/shop/shop-trust-bar";
import { Button } from "@/components/ui/button";
import { useCart } from "@/contexts/cart-context";
import { preferListingImageUrl } from "@/lib/listing-photo-validation";
import { defaultProductImage } from "@/lib/shop-presentation";
import {
  isStudioOrganicTee,
  presentStudioTee,
} from "@/lib/studio-listing";
import { recordShopView } from "@/lib/seller-analytics";
import {
  applyLeaValleyGuestShop,
  isLeaValleyHireListing,
  isLeaValleyShopSlug,
} from "@/lib/lea-valley-guest";
import {
  listApprovedLeaValleyHireListings,
  withApprovedServerHires,
} from "@/lib/lea-valley-hire-listings";
import {
  buildShopsForAdmin,
  isForestBuddiesStudio,
  type AdminShopApplication,
} from "@/lib/admin-seller-shops";
import {
  fetchPublicMarketplace,
  publicShopToSellerProfile,
} from "@/lib/public-marketplace";
import {
  listingIdFromSearchParams,
  shopListingPath,
} from "@/lib/product-live-url";
import { dedupeShopsBySellerIdentity } from "@/lib/shop-dedupe";
import {
  emptyAnalytics,
  emptyEarnings,
  emptyPayouts,
  ensureDemoShops,
  getSellerBySlug,
  listPublicShops,
} from "@/lib/seller-storage";
import type { Product, SellerProfile, SellerProduct } from "@/types";

function shopNameKey(name?: string) {
  return (name ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isStudioShop(shop: { shopName?: string; companyName?: string; slug?: string } | null) {
  if (!shop) return false;
  return (
    shop.slug === "forest-buddies-studio" ||
    shopNameKey(shop.shopName) === "forest buddies studio" ||
    shopNameKey(shop.companyName) === "forest buddies studio"
  );
}

function studioShopProfile(): SellerProfile {
  return {
    uid: "forest-buddies-studio",
    email: "",
    shopName: "Forest Buddies Studio",
    slug: "forest-buddies-studio",
    sellerType: "business",
    bio: "",
    companyName: "Forest Buddies Studio",
    status: "approved",
    appliedAt: "2026-10-10T00:00:00.000Z",
    products: [],
    earnings: emptyEarnings(),
    analytics: emptyAnalytics(),
    payouts: emptyPayouts(),
  };
}

/** Same shop row Admin already shows. Does not read the marketplace catalog. */
function studioShopFromAdmin(
  shop: SellerProfile,
  applications: AdminShopApplication[]
): SellerProfile {
  const { shops } = buildShopsForAdmin([shop], applications, {
    studioFallback: true,
  });
  const studio = shops.find((row) => isForestBuddiesStudio(row)) ?? shop;
  return {
    ...shop,
    ...studio,
    slug: "forest-buddies-studio",
    shopName: studio.shopName || shop.shopName,
    status: "approved",
    products: studio.products ?? [],
  };
}

function sellerProductToCartItem(
  product: SellerProduct,
  shopName: string,
  sellerUid: string
): Product {
  const listingType =
    product.listingType === "service"
      ? "service"
      : product.listingType === "rental"
        ? "rental"
        : "product";
  return {
    id: product.id,
    name: product.name,
    description: product.description || product.subtitle || shopName,
    price: product.price,
    imageUrl: isStudioOrganicTee(product)
      ? product.imageUrl?.trim() || ""
      : defaultProductImage(product),
    category: product.category,
    sustainabilityScore: product.ecoScore,
    affiliateCommissionPercent: 10,
    sellerUid,
    sellerId: sellerUid,
    commerceType: "first_party",
    listingType,
    stock: product.stock,
    materials: product.materials,
    madeIn: product.madeIn,
    careNotes: product.careNotes,
    dimensions: product.dimensions,
    fitGuide: product.fitGuide,
    sizeChart: product.sizeChart,
    duration: product.duration,
    deliveryMode: product.deliveryMode,
    deliveryNote: product.deliveryNote,
    availabilityNote: product.availabilityNote,
    whatsIncluded: product.whatsIncluded,
    requirements: product.requirements,
    groupSize: product.groupSize,
    bookableSlots: product.bookableSlots,
    hirePeriod: product.hirePeriod,
    hirePeriodUnit: product.hirePeriodUnit,
    minHirePeriods: product.minHirePeriods,
    maxHirePeriods: product.maxHirePeriods,
    hireTerms: product.hireTerms,
    priceNote: product.priceNote,
    depositAmount: product.depositAmount,
    pickupDelivery: product.pickupDelivery,
    condition: product.condition,
    bookingNote:
      product.bookingNote ||
      (listingType === "rental" ? "Rental — partner confirms dates." : undefined),
    vehicleMake: product.vehicleMake,
    vehicleModel: product.vehicleModel,
    vehicleYear: product.vehicleYear,
    oemNote: product.oemNote,
  };
}

export default function SellerShopPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-16 text-muted-foreground">
          Loading shop…
        </div>
      }
    >
      <SellerShopPageInner />
    </Suspense>
  );
}

function SellerShopPageInner() {
  const params = useParams<{ slug: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const slug = params.slug;
  const deepListingId = listingIdFromSearchParams(searchParams);
  const { addToCart } = useCart();
  const [shop, setShop] = useState<SellerProfile | null>(null);
  const [others, setOthers] = useState<SellerProfile[]>([]);
  const [ready, setReady] = useState(false);
  const [activeProduct, setActiveProduct] = useState<SellerProduct | null>(
    null
  );
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [hireRequestProduct, setHireRequestProduct] =
    useState<SellerProduct | null>(null);
  const [serviceRequest, setServiceRequest] = useState<SellerProduct | null>(
    null
  );
  const [serverHires, setServerHires] = useState<SellerProduct[]>([]);
  const [catalogReload, setCatalogReload] = useState(0);
  useForegroundRefresh(() => setCatalogReload((n) => n + 1));

  // Legacy email links used /shop/{slug}?listing={id}. Send them to the
  // dedicated product route — never auto-open a modal from the query string.
  useEffect(() => {
    if (!deepListingId || !slug) return;
    router.replace(shopListingPath(slug, deepListingId));
  }, [deepListingId, slug, router]);

  useEffect(() => {
    let cancelled = false;
    let next: SellerProfile | null = null;
    if (isLeaValleyShopSlug(slug)) {
      next = applyLeaValleyGuestShop();
      setShop(next);
      setOthers([]);
      setReady(true);
      setActiveProduct(null);
      return;
    }
    ensureDemoShops();
    next = getSellerBySlug(slug);
    const studioPage = slug === "forest-buddies-studio" || isStudioShop(next);
    try {
      setOthers(
        dedupeShopsBySellerIdentity(
          listPublicShops().filter((s) => s.slug !== slug)
        ).slice(0, 4)
      );
    } catch {
      setOthers([]);
    }
    // Plain shop URLs must load with no modal. Modal state is in-memory only.
    setActiveProduct(null);
    if (!studioPage) {
      setShop(next);
      setReady(Boolean(next));
      void fetchPublicMarketplace()
        .then((durable) => {
          if (cancelled || !durable.ok) return;
          const match = durable.shops.find(
            (shop) =>
              shop.slug === slug ||
              shop.id === slug ||
              (next?.uid && shop.id === next.uid)
          );
          if (!match) {
            setReady(true);
            return;
          }
          const fromServer = publicShopToSellerProfile(match);
          const mergedProducts = new Map(
            (next?.products ?? []).map((product) => [product.id, product])
          );
          for (const product of fromServer.products) {
            const existing = mergedProducts.get(product.id);
            mergedProducts.set(product.id, {
              ...(existing ?? product),
              ...product,
              imageUrl: preferListingImageUrl(
                product.imageUrl,
                existing?.imageUrl
              ),
              description:
                product.description?.trim() ||
                existing?.description ||
                product.description,
              subtitle:
                product.subtitle?.trim() ||
                existing?.subtitle ||
                product.subtitle,
              materials: product.materials || existing?.materials,
              tags:
                product.tags && product.tags.length > 0
                  ? product.tags
                  : existing?.tags ?? [],
              ecoScore:
                product.ecoScore && product.ecoScore > 0
                  ? product.ecoScore
                  : existing?.ecoScore ?? product.ecoScore,
              status: "approved",
            });
          }
          const merged: SellerProfile = {
            ...(next ?? fromServer),
            ...fromServer,
            email: next?.email || fromServer.email,
            bio: next?.bio || fromServer.bio,
            products: Array.from(mergedProducts.values()),
            status: "approved",
          };
          setShop(merged);
          setOthers((prev) => {
            if (prev.length > 0) return prev;
            return dedupeShopsBySellerIdentity(
              durable.shops
                .filter((shop) => shop.slug !== slug && shop.id !== slug)
                .map(publicShopToSellerProfile)
            ).slice(0, 4);
          });
          if (merged.uid) recordShopView(merged.uid);
        })
        .finally(() => {
          if (!cancelled) setReady(true);
        });
      if (next?.uid && next.status === "approved") {
        recordShopView(next.uid);
      }
      return () => {
        cancelled = true;
      };
    }
    const base =
      next && next.status === "approved"
        ? next
        : next
          ? { ...next, status: "approved" as const }
          : studioShopProfile();
    setShop(base);
    setReady(false);
    fetch(`/api/shop-applications?_=${Date.now()}`, {
      cache: "no-store",
      headers: { "Cache-Control": "no-cache", Pragma: "no-cache" },
    })
      .then((res) => (res.ok ? res.json() : { applications: [] }))
      .then((body: { applications?: AdminShopApplication[] }) => {
        if (cancelled) return;
        setShop(studioShopFromAdmin(base, body.applications ?? []));
      })
      .catch(() => {
        if (!cancelled) setShop(base);
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    if (base.uid && base.status === "approved" && next?.status === "approved") {
      recordShopView(base.uid);
    }
    return () => {
      cancelled = true;
    };
  }, [slug, catalogReload]);

  useEffect(() => {
    const onSellers = () => setCatalogReload((n) => n + 1);
    window.addEventListener("forest-buddies-sellers-updated", onSellers);
    return () => {
      window.removeEventListener("forest-buddies-sellers-updated", onSellers);
    };
  }, []);

  useEffect(() => {
    if (!isLeaValleyShopSlug(slug)) {
      setServerHires([]);
      return;
    }
    let cancelled = false;
    listApprovedLeaValleyHireListings()
      .then((rows) => {
        if (!cancelled) setServerHires(rows);
      })
      .catch(() => {
        if (!cancelled) setServerHires([]);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const approved = useMemo(() => {
    if (isLeaValleyShopSlug(slug) || isLeaValleyShopSlug(shop?.slug)) {
      return withApprovedServerHires(serverHires);
    }
    const products = (shop?.products ?? []).filter((p) => p.status === "approved");
    if (!isStudioShop(shop)) return products;
    return products.map((product) => presentStudioTee(product));
  }, [shop, slug, serverHires]);

  function openProduct(product: SellerProduct) {
    // In-shop browsing keeps a transient modal (never written to the URL /
    // localStorage / sessionStorage). Deep links use /shop/{slug}/{id}.
    setActiveProduct(product);
    setHighlightedId(product.id);
  }

  function closeProductModal() {
    setActiveProduct(null);
  }

  function addProduct(product: SellerProduct) {
    if (!shop) return;
    if (
      product.listingType === "rental" &&
      (isLeaValleyShopSlug(slug) || isLeaValleyHireListing(product))
    ) {
      setActiveProduct(null);
      setHireRequestProduct(product);
      return;
    }
    if (product.listingType === "service") {
      setActiveProduct(null);
      setServiceRequest(product);
      return;
    }
    addToCart(sellerProductToCartItem(product, shop.shopName, shop.uid));
  }

  if (!ready) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-16 text-muted-foreground">
        Loading shop…
      </div>
    );
  }

  if (!shop || shop.status !== "approved") {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <Leaf className="mx-auto mb-4 size-10 text-primary" />
        <h1 className="font-heading text-2xl font-semibold">Shop not found</h1>
        <p className="mt-2 text-muted-foreground">
          This seller profile isn&apos;t public yet, or the link is outdated.
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button nativeButton={false} render={<Link href="/shop" />}>
            Browse shops
          </Button>
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href="/shop/green-grove" />}
          >
            Visit Green Grove
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[28rem] bg-[radial-gradient(ellipse_80%_60%_at_50%_-10%,rgba(149,213,178,0.35),transparent)]"
        aria-hidden
      />
      <div className="relative mx-auto max-w-6xl px-4 pb-24 pt-6 sm:px-6 sm:pt-10">
        <MarketplaceBrandBadge className="mb-4" />
        <ShopHero shop={shop} listingCount={approved.length} />

        <div className="mt-5 sm:mt-6">
          <ShopTrustBar shop={shop} products={approved} />
        </div>

        <div className="mt-14 sm:mt-16">
          <ShopStoryAndImpact shop={shop} />
        </div>

        <section className="mt-16 sm:mt-20">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-border/50 pb-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-800/70">
                The collection
              </p>
              <h2 className="font-heading mt-2 text-3xl font-semibold text-primary sm:text-4xl">
                {isLeaValleyShopSlug(shop.slug)
                  ? "Bikes at the lock"
                  : "Pieces with a past"}
              </h2>
              <p className="mt-2 max-w-xl text-muted-foreground">
                {isLeaValleyShopSlug(shop.slug)
                  ? "Collect your hire at the lock — helmet and lock included. Return the same day or Monday after a weekend."
                  : "Photo galleries, materials, and the impact story behind each make — browse like a craft market, buy with confidence."}
              </p>
            </div>
            <p className="text-sm text-muted-foreground">
              {approved.length} listing{approved.length === 1 ? "" : "s"} · all
              moderated
            </p>
          </div>

          {approved.length === 0 ? (
            <p className="text-muted-foreground">
              No approved products yet — check back soon.
            </p>
          ) : (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {approved.map((product, i) => (
                <div
                  key={product.id}
                  id={`listing-${product.id}`}
                  className={`animate-fb-fade-up rounded-2xl transition ring-offset-2 ${
                    highlightedId === product.id
                      ? "ring-2 ring-emerald-600/70"
                      : ""
                  }`}
                  style={{ animationDelay: `${Math.min(i, 5) * 70}ms` }}
                >
                  <ShopProductCard
                    product={product}
                    onOpen={() => openProduct(product)}
                    onQuickAdd={() => addProduct(product)}
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        {others.length > 0 && (
          <section className="mt-20 rounded-3xl border border-border/60 bg-white/60 px-5 py-8 sm:px-8">
            <h2 className="font-heading text-xl font-semibold text-primary sm:text-2xl">
              More trusted eco shops
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Explore other eco-scored makers on Forest Buddies®.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {others.map((s) => (
                <Button
                  key={s.uid}
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={<Link href={`/shop/${s.slug}`} />}
                >
                  {s.shopName}
                </Button>
              ))}
              <Button
                variant="ghost"
                size="sm"
                nativeButton={false}
                render={<Link href="/shop" />}
              >
                All shops
              </Button>
            </div>
          </section>
        )}
      </div>

      {serviceRequest && (
        <ServiceTimeRequestForm
          serviceTitle={serviceRequest.name}
          listingId={serviceRequest.id}
          shopUid={shop.uid}
          shopName={shop.shopName}
          onClose={() => setServiceRequest(null)}
        />
      )}

      {hireRequestProduct && (
        <LeaValleyHireRequestForm
          listingId={hireRequestProduct.id}
          listingName={hireRequestProduct.name}
          onClose={() => setHireRequestProduct(null)}
        />
      )}

      {activeProduct && (
        <ShopProductDetail
          product={activeProduct}
          shopName={shop.shopName}
          shopLocation={shop.location}
          onClose={closeProductModal}
          onAdd={() => {
            addProduct(activeProduct);
            closeProductModal();
          }}
        />
      )}
    </div>
  );
}
