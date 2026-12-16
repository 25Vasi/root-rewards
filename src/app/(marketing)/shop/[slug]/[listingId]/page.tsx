"use client";

import { Leaf } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { useForegroundRefresh } from "@/hooks/use-foreground-refresh";

import { MarketplaceBrandBadge } from "@/components/brand/brand-mark";
import { LeaValleyHireRequestForm } from "@/components/marketplace/lea-valley-hire-request-form";
import { ServiceTimeRequestForm } from "@/components/marketplace/service-time-request-form";
import { ShopProductDetail } from "@/components/shop/shop-product-detail";
import { Button } from "@/components/ui/button";
import { useCart } from "@/contexts/cart-context";
import {
  applyLeaValleyGuestShop,
  isLeaValleyHireListing,
  isLeaValleyShopSlug,
} from "@/lib/lea-valley-guest";
import {
  listApprovedLeaValleyHireListings,
  withApprovedServerHires,
} from "@/lib/lea-valley-hire-listings";
import { preferListingImageUrl } from "@/lib/listing-photo-validation";
import { normalizeListingId } from "@/lib/product-live-url";
import {
  fetchPublicMarketplace,
  publicShopToSellerProfile,
} from "@/lib/public-marketplace";
import { defaultProductImage } from "@/lib/shop-presentation";
import {
  ensureDemoShops,
  getSellerBySlug,
} from "@/lib/seller-storage";
import { isStudioOrganicTee, presentStudioTee } from "@/lib/studio-listing";
import type { Product, SellerProduct, SellerProfile } from "@/types";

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

export default function ShopListingPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-16 text-muted-foreground">
          Loading listing…
        </div>
      }
    >
      <ShopListingPageInner />
    </Suspense>
  );
}

function ShopListingPageInner() {
  const params = useParams<{ slug: string; listingId: string }>();
  const slug = params.slug;
  const listingId = normalizeListingId(
    decodeURIComponent(String(params.listingId ?? ""))
  );
  const { addToCart } = useCart();
  const [shop, setShop] = useState<SellerProfile | null>(null);
  const [ready, setReady] = useState(false);
  const [hireRequestProduct, setHireRequestProduct] =
    useState<SellerProduct | null>(null);
  const [serviceRequest, setServiceRequest] = useState<SellerProduct | null>(
    null
  );
  const [serverHires, setServerHires] = useState<SellerProduct[]>([]);
  const [catalogReload, setCatalogReload] = useState(0);
  useForegroundRefresh(() => setCatalogReload((n) => n + 1));

  useEffect(() => {
    let cancelled = false;
    if (isLeaValleyShopSlug(slug)) {
      setShop(applyLeaValleyGuestShop());
      setReady(true);
      return;
    }
    ensureDemoShops();
    const local = getSellerBySlug(slug);
    setShop(local);
    setReady(Boolean(local));
    void fetchPublicMarketplace()
      .then((durable) => {
        if (cancelled || !durable.ok) return;
        const match = durable.shops.find(
          (row) =>
            row.slug === slug ||
            row.id === slug ||
            (local?.uid && row.id === local.uid)
        );
        if (!match) {
          setReady(true);
          return;
        }
        const fromServer = publicShopToSellerProfile(match);
        const mergedProducts = new Map(
          (local?.products ?? []).map((product) => [product.id, product])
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
            status: "approved",
          });
        }
        setShop({
          ...(local ?? fromServer),
          ...fromServer,
          products: Array.from(mergedProducts.values()),
          status: "approved",
        });
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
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
    const products = (shop?.products ?? []).filter(
      (p) => p.status === "approved"
    );
    const studio =
      shop?.slug === "forest-buddies-studio" ||
      shop?.shopName?.toLowerCase().includes("forest buddies studio");
    return studio ? products.map((product) => presentStudioTee(product)) : products;
  }, [shop, slug, serverHires]);

  const product = useMemo(
    () => approved.find((row) => row.id === listingId) ?? null,
    [approved, listingId]
  );

  function addProduct(row: SellerProduct) {
    if (!shop) return;
    if (
      row.listingType === "rental" &&
      (isLeaValleyShopSlug(slug) || isLeaValleyHireListing(row))
    ) {
      setHireRequestProduct(row);
      return;
    }
    if (row.listingType === "service") {
      setServiceRequest(row);
      return;
    }
    addToCart(sellerProductToCartItem(row, shop.shopName, shop.uid));
  }

  if (!ready) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-16 text-muted-foreground">
        Loading listing…
      </div>
    );
  }

  if (!shop || shop.status !== "approved" || !product) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <Leaf className="mx-auto mb-4 size-10 text-primary" />
        <h1 className="font-heading text-2xl font-semibold">Listing not found</h1>
        <p className="mt-2 text-muted-foreground">
          This product isn&apos;t public yet, or the link is outdated.
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Button
            nativeButton={false}
            render={<Link href={slug ? `/shop/${slug}` : "/shop"} />}
          >
            Back to shop
          </Button>
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link href="/marketplace" />}
          >
            Browse marketplace
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-[70vh]">
      <div className="mx-auto max-w-6xl px-4 pb-8 pt-6 sm:px-6">
        <MarketplaceBrandBadge className="mb-4" />
        <Button
          variant="ghost"
          size="sm"
          nativeButton={false}
          render={<Link href={`/shop/${shop.slug}`} />}
        >
          ← {shop.shopName}
        </Button>
      </div>

      <ShopProductDetail
        product={product}
        shopName={shop.shopName}
        shopLocation={shop.location}
        onClose={() => {
          window.location.href = `/shop/${shop.slug}`;
        }}
        onAdd={() => addProduct(product)}
      />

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
    </div>
  );
}
