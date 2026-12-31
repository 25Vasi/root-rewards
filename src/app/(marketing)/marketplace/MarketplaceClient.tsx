"use client";

import {
  CalendarDays,
  LayoutGrid,
  Mic,
  Package,
  RefreshCw,
  Search,
  ShoppingBag,
  Tag,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ReportProductButton } from "@/components/marketplace/ReportProductButton";
import { MarketplaceProductDetail } from "@/components/marketplace/marketplace-product-detail";
import { LeaValleyHireRequestForm } from "@/components/marketplace/lea-valley-hire-request-form";
import { MarketplaceProductImage } from "@/components/marketplace/marketplace-product-image";
import {
  ServiceRentalMeta,
} from "@/components/marketplace/service-rental-booking";
import { FeaturedSoloMakers } from "@/components/marketplace/FeaturedSoloMakers";
import { SellerShopsStrip } from "@/components/marketplace/SellerShopsStrip";
import { BuyLocalStrip } from "@/components/marketplace/BuyLocalStrip";
import { ProductRatingBadge } from "@/components/product/product-reviews";
import { MarketplaceBrandBadge } from "@/components/brand/brand-mark";
import { ProductPartnerLinks } from "@/components/product/product-partner-links";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useCart } from "@/contexts/cart-context";
import { useI18n } from "@/contexts/i18n-context";
import { getPriceComparison } from "@/lib/price-comparison";
import {
  CATALOG_REV_KEY,
  CATALOG_UPDATED_EVENT,
  listLiveMarketplaceProducts,
} from "@/lib/admin-catalog-products";
import { isAffiliateProduct } from "@/lib/commerce-type";
import {
  BOOKING_AVAILABILITY_DISCLAIMER,
  canAddProductToCart,
  isRentalListing,
  isServiceListing,
  listingTypeLabel,
} from "@/lib/listing-categories";
import {
  AMAZON_SEE_PRICE_LABEL,
  formatCatalogPrice,
  polishAmazonCatalogProduct,
} from "@/lib/amazon-catalog-display";
import { hydrateAmazonMarketplaceProducts } from "@/lib/amazon-catalog-hydrate";
import { dedupeAmazonMarketplaceProducts } from "@/lib/amazon-duplicate";
import { hasProductSpecs } from "@/lib/product-details";
import { mergeLeaValleyHires, isLeaValleyHireListing } from "@/lib/lea-valley-guest";
import { isStudioOrganicTee, STUDIO_TEE_ECO } from "@/lib/studio-listing";
import {
  isSellerMarketplaceListing,
  matchesMarketplaceSearch,
  passesMarketplaceEcoFilter,
} from "@/lib/marketplace-search";
import { findCatalogProductById } from "@/lib/marketplace-catalog";
import {
  MARKETPLACE_BATCH_SIZE,
  clampMarketplaceVisibleCount,
  marketplaceListingQueryKey,
  marketplaceListingsRemaining,
  nextMarketplaceVisibleCount,
} from "@/lib/marketplace-pagination";
import { buildProductLiveListingUrl } from "@/lib/product-live-url";
import { useForegroundRefresh } from "@/hooks/use-foreground-refresh";
import {
  fetchPublicMarketplace,
  mergeCatalogProducts,
  type PublicMarketplaceProduct,
  type PublicMarketplaceShop,
} from "@/lib/public-marketplace";
import {
  ensureDemoShops,
  listApprovedSellerMarketplaceProducts,
} from "@/lib/seller-storage";
import type { CartItem, Product } from "@/types";

function withLeaValleyHires(catalog: Product[]): Promise<Product[]> {
  return Promise.race([
    new Promise<Product[]>((resolve) => {
      try {
        resolve(mergeLeaValleyHires(catalog));
      } catch (err) {
        console.warn("[marketplace] Lea Valley hire merge failed", err);
        resolve(catalog);
      }
    }),
    new Promise<Product[]>((resolve) => {
      window.setTimeout(() => resolve(catalog), 3000);
    }),
  ]);
}

type MarketSection = "all" | "products" | "services" | "rentals";

/** Deep-link / voice-nav: ?section=services|rentals|products|all (also ?type=). */
function parseMarketSectionParam(raw: string | null): MarketSection | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === "services" || v === "service") return "services";
  if (v === "rentals" || v === "rental" || v === "hire" || v === "rent") {
    return "rentals";
  }
  if (v === "products" || v === "product" || v === "goods") return "products";
  if (v === "all") return "all";
  return null;
}
type ProviderFilter = "all" | "company" | "self_employed";

/** Minimal Web Speech API shape — avoids `any` on window / event handlers. */
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface SpeechRecognitionResultEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | undefined {
  if (typeof window === "undefined") return undefined;
  const w = window as Window & {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

function poolsFromCatalog(catalog: Product[]) {
  const PRODUCT_POOL = catalog.filter(
    (p) => !isServiceListing(p) && !isRentalListing(p)
  );
  const SERVICE_POOL = catalog.filter(isServiceListing);
  const RENTAL_POOL = catalog.filter(isRentalListing);
  const ALL_POOL = [...PRODUCT_POOL, ...SERVICE_POOL, ...RENTAL_POOL];
  return {
    PRODUCT_POOL,
    SERVICE_POOL,
    RENTAL_POOL,
    ALL_POOL,
    FULL_CATALOG_COUNT: ALL_POOL.length,
  };
}

function poolForSection(
  section: MarketSection,
  pools: ReturnType<typeof poolsFromCatalog>
): Product[] {
  if (section === "services") return pools.SERVICE_POOL;
  if (section === "rentals") return pools.RENTAL_POOL;
  if (section === "all") return pools.ALL_POOL;
  if (section === "products") return pools.PRODUCT_POOL;
  return [];
}

function formatResultsLabel(
  section: MarketSection,
  products: number,
  services: number,
  rentals: number
): string {
  if (section === "all") {
    return `Showing ${products} product${products === 1 ? "" : "s"} · ${services} service${services === 1 ? "" : "s"} · ${rentals} rental${rentals === 1 ? "" : "s"}`;
  }
  if (section === "products") {
    return `Showing ${products} product${products === 1 ? "" : "s"}`;
  }
  if (section === "services") {
    return `Showing ${services} service${services === 1 ? "" : "s"}`;
  }
  return `Showing ${rentals} rental${rentals === 1 ? "" : "s"}`;
}

const EMPTY_PUBLIC: {
  shops: PublicMarketplaceShop[];
  products: PublicMarketplaceProduct[];
} = { shops: [], products: [] };

export default function MarketplaceClient({
  initialPublic = EMPTY_PUBLIC,
}: {
  initialPublic?: {
    shops: PublicMarketplaceShop[];
    products: PublicMarketplaceProduct[];
  };
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-14 text-muted-foreground">
          Loading marketplace…
        </div>
      }
    >
      <MarketplaceClientInner initialPublic={initialPublic} />
    </Suspense>
  );
}

function MarketplaceClientInner({
  initialPublic,
}: {
  initialPublic: {
    shops: PublicMarketplaceShop[];
    products: PublicMarketplaceProduct[];
  };
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const qFromUrl = searchParams.get("q")?.trim() ?? "";
  const productFromUrl = searchParams.get("product")?.trim() ?? "";
  const sectionFromUrl = parseMarketSectionParam(
    searchParams.get("section") ?? searchParams.get("type")
  );
  const { addToCart, cart } = useCart();
  const { t, lang } = useI18n(); // lang forces re-render on change
  const [catalog, setCatalog] = useState<Product[]>(
    initialPublic.products ?? []
  );
  const [catalogLoading, setCatalogLoading] = useState(
    (initialPublic.products?.length ?? 0) === 0
  );
  const initialPublicRef = useRef(initialPublic);
  initialPublicRef.current = initialPublic;
  const loadSeq = useRef(0);
  const [section, setSection] = useState<MarketSection>(
    sectionFromUrl ?? "all"
  );
  const [searchTerm, setSearchTerm] = useState(qFromUrl);
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [minEcoScore, setMinEcoScore] = useState(70);
  const [bestDealsOnly, setBestDealsOnly] = useState(false);
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>("all");
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const [detailProduct, setDetailProduct] = useState<Product | null>(null);
  const [hireRequestProduct, setHireRequestProduct] = useState<Product | null>(
    null
  );
  const [isListening, setIsListening] = useState(false);
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState(qFromUrl);

  // Voice help / deep links: /marketplace?q=term filters listings (incl. sellers).
  useEffect(() => {
    setSearchTerm(qFromUrl);
    setDebouncedSearchTerm(qFromUrl);
  }, [qFromUrl]);

  // Voice help / deep links: /marketplace?section=services|rentals (also ?type=).
  useEffect(() => {
    if (sectionFromUrl) setSection(sectionFromUrl);
  }, [sectionFromUrl]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const loadLive = useCallback(() => {
    const seq = ++loadSeq.current;
    const stale = () => seq !== loadSeq.current;
    let sellerNow: Product[] = [];
    try {
      ensureDemoShops();
      sellerNow = listApprovedSellerMarketplaceProducts();
    } catch (err) {
      console.warn("[marketplace] Seller catalogue load failed", err);
    }

    const seeded = (initialPublicRef.current?.products ?? []) as Product[];
    // Keep the server snapshot in the list. Replacing it with this device's
    // localStorage hides a shop that was approved on another phone.
    const immediate = dedupeAmazonMarketplaceProducts(
      mergeCatalogProducts([sellerNow, seeded]).map((product) =>
        polishAmazonCatalogProduct(product)
      )
    );
    if (!stale() && immediate.length > 0) {
      setCatalog(immediate);
      setCatalogLoading(false);
    }

    void Promise.all([
      listLiveMarketplaceProducts().catch((err) => {
        console.warn("[marketplace] Live catalogue failed", err);
        return [] as Product[];
      }),
      fetchPublicMarketplace(),
    ])
      .then(async ([live, durable]) => {
        if (stale()) return;
        const durableProducts = (
          durable.ok ? durable.products : seeded
        ) as Product[];
        const merged = mergeCatalogProducts([
          sellerNow,
          live,
          durableProducts,
        ]);
        const mergedBase =
          merged.length > 0
            ? merged
            : durableProducts.length > 0
              ? durableProducts
              : live.length > 0
                ? live
                : sellerNow;
        const base = dedupeAmazonMarketplaceProducts(
          mergedBase.map((product) => polishAmazonCatalogProduct(product))
        );
        setCatalog(base);
        const hydrated = dedupeAmazonMarketplaceProducts(
          await hydrateAmazonMarketplaceProducts(base)
        );
        if (!stale()) setCatalog(hydrated);
        const next = dedupeAmazonMarketplaceProducts(
          await withLeaValleyHires(hydrated)
        );
        if (!stale()) setCatalog(next);
      })
      .catch(async (err) => {
        if (stale()) return;
        console.warn("[marketplace] Catalogue merge failed", err);
        let fallback = mergeCatalogProducts([sellerNow, seeded]);
        try {
          const recovered = listApprovedSellerMarketplaceProducts();
          if (recovered.length > 0) {
            fallback = mergeCatalogProducts([recovered, seeded]);
          }
        } catch {
          fallback = mergeCatalogProducts([sellerNow, seeded]);
        }
        const polishedFallback = dedupeAmazonMarketplaceProducts(
          fallback.map((product) => polishAmazonCatalogProduct(product))
        );
        setCatalog(polishedFallback);
        const next = dedupeAmazonMarketplaceProducts(
          await withLeaValleyHires(polishedFallback)
        );
        if (!stale()) setCatalog(next);
      })
      .finally(() => {
        if (!stale()) setCatalogLoading(false);
      });
  }, []);

  const initialCatalogKey = [
    initialPublic.shops.map((shop) => shop.id).join(","),
    initialPublic.products.map((product) => product.id).join(","),
  ].join("#");

  useEffect(() => {
    loadLive();
    return () => {
      loadSeq.current += 1;
    };
  }, [loadLive, initialCatalogKey]);

  useEffect(() => {
    const onCatalogUpdated = () => loadLive();
    const onStorage = (e: StorageEvent) => {
      if (
        e.key === CATALOG_REV_KEY ||
        e.key === "forest-buddies-live-products" ||
        e.key === "forest-buddies-sellers" ||
        e.key === null
      ) {
        loadLive();
      }
    };
    const onSellersUpdated = () => loadLive();
    window.addEventListener(CATALOG_UPDATED_EVENT, onCatalogUpdated);
    window.addEventListener("storage", onStorage);
    window.addEventListener("forest-buddies-sellers-updated", onSellersUpdated);

    return () => {
      window.removeEventListener(CATALOG_UPDATED_EVENT, onCatalogUpdated);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(
        "forest-buddies-sellers-updated",
        onSellersUpdated
      );
    };
  }, [loadLive]);

  useForegroundRefresh(() => {
    router.refresh();
    loadLive();
  });

  const pools = useMemo(() => poolsFromCatalog(catalog), [catalog]);
  const { PRODUCT_POOL, SERVICE_POOL, RENTAL_POOL, FULL_CATALOG_COUNT } = pools;

  // Ask Leafy / deep links: /marketplace?product=id opens the product detail.
  useEffect(() => {
    if (!productFromUrl || catalogLoading) return;
    const fromLive = pools.ALL_POOL.find((p) => p.id === productFromUrl);
    const product = fromLive ?? findCatalogProductById(productFromUrl);
    if (!product) return;
    if (
      isSellerMarketplaceListing(product) &&
      (product.shopSlug?.trim() || product.sellerUid?.trim())
    ) {
      const href = buildProductLiveListingUrl(
        "",
        product.shopSlug?.trim() || product.sellerUid?.trim() || "",
        product.id
      );
      router.replace(href);
      return;
    }
    setDetailProduct(product);
  }, [productFromUrl, catalogLoading, pools.ALL_POOL, router]);

  const replaceMarketplaceParams = (mutate: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(searchParams.toString());
    mutate(next);
    const qs = next.toString();
    router.replace(qs ? `/marketplace?${qs}` : "/marketplace", {
      scroll: false,
    });
  };

  const clearMarketplaceQueryParam = () => {
    if (!searchParams.get("q")) return;
    replaceMarketplaceParams((next) => {
      next.delete("q");
    });
  };

  const resetListingFilters = () => {
    setSelectedCategory("All");
    setSearchTerm("");
    setDebouncedSearchTerm("");
    setMinPrice("");
    setMaxPrice("");
    setMinEcoScore(70);
    setBestDealsOnly(false);
    setProviderFilter("all");
    clearMarketplaceQueryParam();
  };

  const goToSection = (next: MarketSection) => {
    setSection(next);
    setSelectedCategory("All");
    setSearchTerm("");
    setDebouncedSearchTerm("");
    setMinPrice("");
    setMaxPrice("");
    setMinEcoScore(70);
    setBestDealsOnly(false);
    setProviderFilter("all");
    // Keep sellers searchable: only clear q + set section deep link.
    replaceMarketplaceParams((params) => {
      params.delete("q");
      params.delete("type");
      if (next === "all") params.delete("section");
      else params.set("section", next);
    });
  };

  const pool = poolForSection(section, pools);

  const filteredListings = useMemo(() => {
    const applyEcoAndDeals =
      section === "products" || section === "all";
    return pool
      .filter((product) => {
        const isSvcOrRental =
          isServiceListing(product) || isRentalListing(product);
        const matchesSearch = matchesMarketplaceSearch(
          product,
          debouncedSearchTerm
        );
        const matchesCategory =
          selectedCategory === "All" || product.category === selectedCategory;
        const matchesMinPrice = !minPrice || product.price >= Number(minPrice);
        const matchesMaxPrice = !maxPrice || product.price <= Number(maxPrice);
        const matchesEco = passesMarketplaceEcoFilter(product, minEcoScore, {
          applyEco: applyEcoAndDeals,
        });
        const comparison = getPriceComparison(product);
        const matchesBestDeal =
          !bestDealsOnly ||
          isSvcOrRental ||
          (comparison?.isBestDeal ?? false);
        // Provider filter applies only to service / rental rows (Amazon/goods ignored).
        const matchesProvider =
          providerFilter === "all" ||
          !isSvcOrRental ||
          (product.providerType ?? "company") === providerFilter;
        return (
          matchesSearch &&
          matchesCategory &&
          matchesMinPrice &&
          matchesMaxPrice &&
          matchesEco &&
          matchesBestDeal &&
          matchesProvider
        );
      })
      .sort((a, b) => {
        // In All, keep products ahead of services / rentals
        if (section === "all") {
          const rank = (p: Product) =>
            isRentalListing(p) ? 2 : isServiceListing(p) ? 1 : 0;
          const diff = rank(a) - rank(b);
          if (diff !== 0) return diff;
        }
        const aBest = getPriceComparison(a)?.isBestDeal ? 1 : 0;
        const bBest = getPriceComparison(b)?.isBestDeal ? 1 : 0;
        if (bBest !== aBest) return bBest - aBest;
        return b.sustainabilityScore - a.sustainabilityScore;
      });
  }, [
    section,
    pool,
    debouncedSearchTerm,
    selectedCategory,
    minPrice,
    maxPrice,
    minEcoScore,
    bestDealsOnly,
    providerFilter,
  ]);

  const listingQueryKey = marketplaceListingQueryKey({
    section,
    search: debouncedSearchTerm,
    category: selectedCategory,
    minPrice,
    maxPrice,
    minEcoScore,
    bestDealsOnly,
    providerFilter,
  });
  const [listingBatch, setListingBatch] = useState({
    queryKey: listingQueryKey,
    visible: MARKETPLACE_BATCH_SIZE,
  });
  // Filter, search, section, and sort changes start a new first batch.
  if (listingBatch.queryKey !== listingQueryKey) {
    setListingBatch({
      queryKey: listingQueryKey,
      visible: MARKETPLACE_BATCH_SIZE,
    });
  }
  const visibleListingCount = clampMarketplaceVisibleCount(
    listingBatch.queryKey === listingQueryKey
      ? listingBatch.visible
      : MARKETPLACE_BATCH_SIZE,
    filteredListings.length
  );
  const visibleListings = filteredListings.slice(0, visibleListingCount);
  const remainingListings = marketplaceListingsRemaining(
    visibleListingCount,
    filteredListings.length
  );

  const loadMoreListings = () => {
    setListingBatch({
      queryKey: listingQueryKey,
      visible: nextMarketplaceVisibleCount(
        visibleListingCount,
        filteredListings.length
      ),
    });
  };

  const shownProductCount = filteredListings.filter(
    (p) => !isServiceListing(p) && !isRentalListing(p)
  ).length;
  const shownServiceCount = filteredListings.filter(isServiceListing).length;
  const shownRentalCount = filteredListings.filter(isRentalListing).length;

  const categories = useMemo(() => {
    return Array.from(new Set(pool.map((p) => p.category))).sort();
  }, [pool]);

  const bestDealCount = useMemo(
    () => pool.filter((p) => getPriceComparison(p)?.isBestDeal).length,
    [pool]
  );

  const handleAddToCart = (product: Product) => {
    if (isLeaValleyHireListing(product)) {
      setDetailProduct(null);
      setHireRequestProduct(product);
      return;
    }
    if (!canAddProductToCart(product)) return;
    addToCart(product);
    setJustAddedId(product.id);
    setTimeout(() => setJustAddedId(null), 1400);
  };

  const openListingDetail = (product: Product) => {
    if (
      isSellerMarketplaceListing(product) &&
      (product.shopSlug?.trim() || product.sellerUid?.trim())
    ) {
      const href = buildProductLiveListingUrl(
        "",
        product.shopSlug?.trim() || product.sellerUid?.trim() || "",
        product.id
      );
      router.push(href);
      return;
    }
    setDetailProduct(product);
  };

  const cleanVoiceTranscript = (text: string): string => {
    const lower = text.toLowerCase().trim();
    const prefixes = [
      "show me",
      "find",
      "search for",
      "look for",
      "get me",
      "i want",
      "can you find",
      "please find",
      "show",
    ];
    let cleaned = lower;
    for (const prefix of prefixes) {
      if (cleaned.startsWith(prefix)) {
        cleaned = cleaned.slice(prefix.length).trim();
        break;
      }
    }
    const fillers = ["the", "a", "an", "some", "any", "please", "now"];
    return cleaned
      .split(/\s+/)
      .filter((w) => w && !fillers.includes(w))
      .join(" ");
  };

  const startVoiceSearch = () => {
    const SpeechRecognitionAPI = getSpeechRecognitionCtor();

    if (!SpeechRecognitionAPI) {
      alert("Voice search is not supported in your browser.");
      return;
    }

    const recognition = new SpeechRecognitionAPI();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event: SpeechRecognitionResultEventLike) => {
      const raw = event.results[0]?.[0]?.transcript ?? "";
      const cleaned = cleanVoiceTranscript(raw);
      setSearchTerm(cleaned || raw);
      setIsListening(false);
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);

    setIsListening(true);
    recognition.start();
  };

  const clearFilters = () => {
    resetListingFilters();
  };

  const activeFilterCount =
    (searchTerm ? 1 : 0) +
    (selectedCategory !== "All" ? 1 : 0) +
    (minPrice || maxPrice ? 1 : 0) +
    (minEcoScore !== 70 ? 1 : 0) +
    (bestDealsOnly ? 1 : 0) +
    (providerFilter !== "all" ? 1 : 0);

  const sectionTabs: Array<{
    id: MarketSection;
    label: string;
    count: number;
    icon: typeof Package;
    hint: string;
  }> = [
    {
      id: "all",
      label: "All",
      count: FULL_CATALOG_COUNT,
      icon: LayoutGrid,
      hint: "Products, services, and rentals in one list",
    },
    {
      id: "products",
      label: "Products",
      count: PRODUCT_POOL.length,
      icon: Package,
      hint: "Shop sustainable goods",
    },
    {
      id: "services",
      label: "Services",
      count: SERVICE_POOL.length,
      icon: CalendarDays,
      hint: "Book sessions & makers",
    },
    {
      id: "rentals",
      label: "Rentals",
      count: RENTAL_POOL.length,
      icon: RefreshCw,
      hint: "Borrow gear for a while",
    },
  ];

  const resultsLabel = formatResultsLabel(
    section,
    shownProductCount,
    shownServiceCount,
    shownRentalCount
  );

  void lang; // keep i18n subscription active

  return (
    <div className="mx-auto max-w-6xl px-3 py-8 pb-24 sm:px-6 sm:py-12 sm:pb-12">
      <div className="mb-6 sm:mb-8">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <MarketplaceBrandBadge />
          <Badge variant="outline" className="gap-1 font-normal">
            <ShoppingBag className="size-3" />
            Categories &amp; listings
          </Badge>
        </div>
        <h1 className="font-heading text-2xl font-semibold text-primary sm:text-4xl">
          Shop sustainable products
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground sm:mt-3 sm:text-base">
          Start with everyday eco goods — then book services or rent gear when
          you need them.
          {" "}
          <Link
            href="/recommend"
            className="font-medium text-primary underline-offset-2 hover:underline"
          >
            Not sure what to get? Ask Leafy — or snap a photo with Grok Vision
          </Link>
          .
        </p>
      </div>

      {/* Section switcher — Products remains the default shopping home */}
      <div className="sticky top-14 z-40 -mx-3 mb-6 border-b border-border bg-cream/95 px-3 pt-2 backdrop-blur-sm sm:-mx-6 sm:mb-8 sm:px-6">
        <div
          role="tablist"
          aria-label="Marketplace sections"
          className="flex gap-0.5 overflow-x-auto sm:gap-1"
        >
          {sectionTabs.map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => goToSection(tab.id)}
                className={`relative flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-t-lg px-2 py-3 text-center transition-colors sm:flex-row sm:justify-center sm:gap-2 sm:px-3 ${
                  active
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                }`}
              >
                <Icon
                  className={`size-4 shrink-0 ${active ? "text-primary" : ""}`}
                  strokeWidth={active ? 2.5 : 2}
                />
                <span
                  className={`text-xs sm:text-sm ${
                    active ? "font-bold tracking-tight" : "font-medium"
                  }`}
                >
                  {tab.label}
                </span>
                <span
                  className={`hidden tabular-nums sm:inline text-xs ${
                    active ? "font-semibold text-primary" : "opacity-60"
                  }`}
                >
                  ({tab.count})
                </span>
                {active && (
                  <span
                    aria-hidden
                    className="absolute inset-x-1 bottom-0 h-[3px] rounded-full bg-primary sm:inset-x-2"
                  />
                )}
              </button>
            );
          })}
        </div>
        <p className="py-2 text-center text-xs text-muted-foreground sm:text-left">
          {sectionTabs.find((t) => t.id === section)?.hint}
        </p>
      </div>

      {section === "all" && (
        <>
          <BuyLocalStrip />
          <SellerShopsStrip initialShops={initialPublic.shops} />

          <SectionHeading
            title="All listings"
            description="Products, services, and rentals in one list."
            showAllLink={false}
            onGoToAll={() => goToSection("all")}
          />

          <div className="mb-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => goToSection("products")}
              className="rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted sm:text-sm"
            >
              Products only
            </button>
            <button
              type="button"
              onClick={() => goToSection("services")}
              className="rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted sm:text-sm"
            >
              Services only
            </button>
            <button
              type="button"
              onClick={() => goToSection("rentals")}
              className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-900 hover:bg-emerald-100 sm:text-sm"
            >
              Rentals only
            </button>
          </div>

          <ListingFilters
            searchLabel="Search listings"
            searchPlaceholder="Search products, services, or rentals…"
            searchTerm={searchTerm}
            onSearchChange={setSearchTerm}
            onVoiceSearch={startVoiceSearch}
            isListening={isListening}
            categories={categories}
            selectedCategory={selectedCategory}
            onCategoryChange={setSelectedCategory}
            minPrice={minPrice}
            maxPrice={maxPrice}
            onMinPriceChange={setMinPrice}
            onMaxPriceChange={setMaxPrice}
            minEcoScore={minEcoScore}
            onEcoScoreChange={setMinEcoScore}
            showBestDeals
            bestDealsOnly={bestDealsOnly}
            onBestDealsToggle={() => setBestDealsOnly((v) => !v)}
            bestDealCount={bestDealCount}
            showProviderFilter
            providerFilter={providerFilter}
            onProviderFilterChange={setProviderFilter}
            activeFilterCount={activeFilterCount}
            onClearFilters={clearFilters}
            ecoLabel={t("marketplace.filter.ecoscore")}
            categoryLabel={t("marketplace.filter.category")}
            minPriceLabel={t("marketplace.filter.minprice")}
            maxPriceLabel={t("marketplace.filter.maxprice")}
          />

          <ListingResultsBar
            resultsLabel={resultsLabel}
            sortLabel={t("marketplace.sort")}
            shown={visibleListingCount}
            total={filteredListings.length}
            remaining={remainingListings}
            onLoadMore={loadMoreListings}
            t={t}
          />

          <ListingGrid
            items={visibleListings}
            emptyLabel={
              catalogLoading ? "Loading listings…" : t("marketplace.empty")
            }
            clearLabel={t("marketplace.clear")}
            onClear={clearFilters}
            justAddedId={justAddedId}
            cart={cart}
            t={t}
            onDetail={openListingDetail}
            onAdd={handleAddToCart}
          />
          <ListingPager
            shown={visibleListingCount}
            total={filteredListings.length}
            remaining={remainingListings}
            onLoadMore={loadMoreListings}
            t={t}
          />
        </>
      )}

      {section === "products" && (
        <>
          <BuyLocalStrip />
          <SellerShopsStrip initialShops={initialPublic.shops} />

          <SectionHeading
            title="Products"
            description="Browse and buy — filters apply to products only."
            onGoToAll={() => goToSection("all")}
          />

          <ListingFilters
            searchLabel="Search products"
            searchPlaceholder="Search products…"
            searchTerm={searchTerm}
            onSearchChange={setSearchTerm}
            onVoiceSearch={startVoiceSearch}
            isListening={isListening}
            categories={categories}
            selectedCategory={selectedCategory}
            onCategoryChange={setSelectedCategory}
            minPrice={minPrice}
            maxPrice={maxPrice}
            onMinPriceChange={setMinPrice}
            onMaxPriceChange={setMaxPrice}
            minEcoScore={minEcoScore}
            onEcoScoreChange={setMinEcoScore}
            showBestDeals
            bestDealsOnly={bestDealsOnly}
            onBestDealsToggle={() => setBestDealsOnly((v) => !v)}
            bestDealCount={bestDealCount}
            activeFilterCount={activeFilterCount}
            onClearFilters={clearFilters}
            ecoLabel={t("marketplace.filter.ecoscore")}
            categoryLabel={t("marketplace.filter.category")}
            minPriceLabel={t("marketplace.filter.minprice")}
            maxPriceLabel={t("marketplace.filter.maxprice")}
          />

          <ListingResultsBar
            resultsLabel={resultsLabel}
            sortLabel={t("marketplace.sort")}
            shown={visibleListingCount}
            total={filteredListings.length}
            remaining={remainingListings}
            onLoadMore={loadMoreListings}
            t={t}
          />

          <ListingGrid
            items={visibleListings}
            emptyLabel={
              catalogLoading ? "Loading products…" : t("marketplace.empty")
            }
            clearLabel={t("marketplace.clear")}
            onClear={clearFilters}
            justAddedId={justAddedId}
            cart={cart}
            t={t}
            onDetail={openListingDetail}
            onAdd={handleAddToCart}
          />
          <ListingPager
            shown={visibleListingCount}
            total={filteredListings.length}
            remaining={remainingListings}
            onLoadMore={loadMoreListings}
            t={t}
          />
        </>
      )}

      {section === "services" && (
        <>
          <FeaturedSoloMakers />

          <SectionHeading
            title="Services"
            description="Book legal, consulting, workshops, repair, and more — filters apply to services only."
            onGoToAll={() => goToSection("all")}
          />

          <ListingFilters
            searchLabel="Search services"
            searchPlaceholder="Search services…"
            searchTerm={searchTerm}
            onSearchChange={setSearchTerm}
            onVoiceSearch={startVoiceSearch}
            isListening={isListening}
            categories={categories}
            selectedCategory={selectedCategory}
            onCategoryChange={setSelectedCategory}
            minPrice={minPrice}
            maxPrice={maxPrice}
            onMinPriceChange={setMinPrice}
            onMaxPriceChange={setMaxPrice}
            minEcoScore={minEcoScore}
            onEcoScoreChange={setMinEcoScore}
            showBestDeals={false}
            bestDealsOnly={false}
            onBestDealsToggle={() => undefined}
            bestDealCount={0}
            showProviderFilter
            providerFilter={providerFilter}
            onProviderFilterChange={setProviderFilter}
            activeFilterCount={activeFilterCount}
            onClearFilters={clearFilters}
            ecoLabel={t("marketplace.filter.ecoscore")}
            categoryLabel={t("marketplace.filter.category")}
            minPriceLabel={t("marketplace.filter.minprice")}
            maxPriceLabel={t("marketplace.filter.maxprice")}
          />

          <ListingResultsBar
            resultsLabel={resultsLabel}
            sortLabel="Sorted by eco score"
            shown={visibleListingCount}
            total={filteredListings.length}
            remaining={remainingListings}
            onLoadMore={loadMoreListings}
            t={t}
          />

          <ListingGrid
            items={visibleListings}
            emptyLabel={
              catalogLoading
                ? "Loading services…"
                : "No services yet — add one in Admin → Products → Service."
            }
            clearLabel={t("marketplace.clear")}
            onClear={clearFilters}
            justAddedId={justAddedId}
            cart={cart}
            t={t}
            onDetail={openListingDetail}
            onAdd={handleAddToCart}
          />
          <ListingPager
            shown={visibleListingCount}
            total={filteredListings.length}
            remaining={remainingListings}
            onLoadMore={loadMoreListings}
            t={t}
          />
        </>
      )}

      {section === "rentals" && (
        <>
          <SectionHeading
            title="Rentals"
            description="Borrow gear for a weekend or a season — listings from the live catalog."
            onGoToAll={() => goToSection("all")}
          />
          <ListingFilters
            searchLabel="Search rentals"
            searchPlaceholder="Search tents, bikes, tools…"
            searchTerm={searchTerm}
            onSearchChange={setSearchTerm}
            onVoiceSearch={startVoiceSearch}
            isListening={isListening}
            categories={categories}
            selectedCategory={selectedCategory}
            onCategoryChange={setSelectedCategory}
            minPrice={minPrice}
            maxPrice={maxPrice}
            onMinPriceChange={setMinPrice}
            onMaxPriceChange={setMaxPrice}
            minEcoScore={minEcoScore}
            onEcoScoreChange={setMinEcoScore}
            showBestDeals={false}
            bestDealsOnly={false}
            onBestDealsToggle={() => {}}
            bestDealCount={0}
            showProviderFilter
            providerFilter={providerFilter}
            onProviderFilterChange={setProviderFilter}
            activeFilterCount={activeFilterCount}
            onClearFilters={clearFilters}
            ecoLabel={t("marketplace.filter.ecoscore")}
            categoryLabel={t("marketplace.filter.category")}
            minPriceLabel={t("marketplace.filter.minprice")}
            maxPriceLabel={t("marketplace.filter.maxprice")}
          />
          <ListingResultsBar
            resultsLabel={resultsLabel}
            shown={visibleListingCount}
            total={filteredListings.length}
            remaining={remainingListings}
            onLoadMore={loadMoreListings}
            t={t}
          />
          <ListingGrid
            items={visibleListings}
            emptyLabel={
              catalogLoading
                ? "Loading rentals…"
                : "No rentals yet — add one in Admin → Products → Rental."
            }
            clearLabel={t("marketplace.clear")}
            onClear={clearFilters}
            justAddedId={justAddedId}
            cart={cart}
            t={t}
            onDetail={openListingDetail}
            onAdd={handleAddToCart}
          />
          <ListingPager
            shown={visibleListingCount}
            total={filteredListings.length}
            remaining={remainingListings}
            onLoadMore={loadMoreListings}
            t={t}
          />
        </>
      )}

      <div className="mt-12 rounded-2xl border border-border bg-secondary/30 p-6 text-center text-sm text-muted-foreground">
        Signed-in carts stay with your account on this device. Guest carts only
        last for this browser session.
      </div>

      {hireRequestProduct && (
        <LeaValleyHireRequestForm
          listingId={hireRequestProduct.id}
          listingName={hireRequestProduct.name}
          onClose={() => setHireRequestProduct(null)}
        />
      )}

      {detailProduct && (
        <MarketplaceProductDetail
          product={detailProduct}
          onClose={() => setDetailProduct(null)}
          onAdd={() => {
            handleAddToCart(detailProduct);
          }}
          addLabel={
            justAddedId === detailProduct.id
              ? t("marketplace.added")
              : `Add to cart — £${detailProduct.price}`
          }
        />
      )}
    </div>
  );
}

function SectionHeading({
  title,
  description,
  onGoToAll,
  showAllLink = true,
}: {
  title: string;
  description: string;
  onGoToAll: () => void;
  showAllLink?: boolean;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h2 className="font-heading text-lg font-semibold text-primary sm:text-xl">
          {title}
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
      </div>
      {showAllLink && (
        <button
          type="button"
          onClick={onGoToAll}
          className="text-sm font-semibold text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary"
        >
          All
        </button>
      )}
    </div>
  );
}

function ListingFilters({
  searchLabel,
  searchPlaceholder,
  searchTerm,
  onSearchChange,
  onVoiceSearch,
  isListening,
  categories,
  selectedCategory,
  onCategoryChange,
  minPrice,
  maxPrice,
  onMinPriceChange,
  onMaxPriceChange,
  minEcoScore,
  onEcoScoreChange,
  showBestDeals,
  bestDealsOnly,
  onBestDealsToggle,
  bestDealCount,
  showProviderFilter = false,
  providerFilter = "all",
  onProviderFilterChange,
  activeFilterCount,
  onClearFilters,
  ecoLabel,
  categoryLabel,
  minPriceLabel,
  maxPriceLabel,
}: {
  searchLabel: string;
  searchPlaceholder: string;
  searchTerm: string;
  onSearchChange: (v: string) => void;
  onVoiceSearch: () => void;
  isListening: boolean;
  categories: string[];
  selectedCategory: string;
  onCategoryChange: (v: string) => void;
  minPrice: string;
  maxPrice: string;
  onMinPriceChange: (v: string) => void;
  onMaxPriceChange: (v: string) => void;
  minEcoScore: number;
  onEcoScoreChange: (v: number) => void;
  showBestDeals: boolean;
  bestDealsOnly: boolean;
  onBestDealsToggle: () => void;
  bestDealCount: number;
  showProviderFilter?: boolean;
  providerFilter?: ProviderFilter;
  onProviderFilterChange?: (v: ProviderFilter) => void;
  activeFilterCount: number;
  onClearFilters: () => void;
  ecoLabel: string;
  categoryLabel: string;
  minPriceLabel: string;
  maxPriceLabel: string;
}) {
  return (
    <div className="mb-6 rounded-2xl border border-border bg-card p-4 sm:mb-8 sm:p-5">
      {/* Text search is primary — typing filters name/description immediately */}
      <div className="mb-4">
        <label
          htmlFor="marketplace-product-search"
          className="mb-1.5 block text-sm font-medium text-foreground"
        >
          {searchLabel}
        </label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <input
            id="marketplace-product-search"
            type="search"
            name="q"
            autoComplete="off"
            enterKeyHint="search"
            value={searchTerm}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="h-11 w-full rounded-xl border border-input bg-background py-2.5 pr-12 pl-10 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:text-sm"
            aria-label={searchLabel}
          />
          <button
            type="button"
            onClick={onVoiceSearch}
            disabled={isListening}
            title="Optional: fill search by voice"
            className={`absolute top-1/2 right-1.5 -translate-y-1/2 rounded-lg p-2 transition-all ${
              isListening
                ? "animate-pulse bg-red-100 text-red-600"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
            aria-label="Optional voice fill for search"
          >
            <Mic className="size-4" />
          </button>
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">
          Type to filter by name or description. Mic is optional.
        </p>
      </div>

      {showProviderFilter && onProviderFilterChange && (
        <div className="mb-4">
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">
            Providers
          </p>
          <div
            role="group"
            aria-label="Filter by provider type"
            className="flex flex-wrap gap-2"
          >
            {(
              [
                { id: "all", label: "All providers" },
                { id: "company", label: "Companies" },
                { id: "self_employed", label: "Self-employed" },
              ] as const
            ).map((opt) => {
              const active = providerFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onProviderFilterChange(opt.id)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors sm:text-sm ${
                    active
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            Applies to services and rentals only — not Amazon products.
          </p>
        </div>
      )}

      <div className="grid w-full grid-cols-1 gap-3 min-[400px]:grid-cols-2 md:grid-cols-4 lg:flex lg:flex-wrap lg:items-end">
        <div className="min-[400px]:col-span-2 md:col-span-1 lg:min-w-[11rem] lg:flex-1">
          <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
            {categoryLabel}
          </label>
          <select
            value={selectedCategory}
            onChange={(e) => onCategoryChange(e.target.value)}
            className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value="All">All categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
            {minPriceLabel}
          </label>
          <input
            type="number"
            value={minPrice}
            onChange={(e) => onMinPriceChange(e.target.value)}
            placeholder="0"
            className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
            {maxPriceLabel}
          </label>
          <input
            type="number"
            value={maxPrice}
            onChange={(e) => onMaxPriceChange(e.target.value)}
            placeholder="100"
            className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        <div className="min-[400px]:col-span-2 md:col-span-1 lg:min-w-[10rem]">
          <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
            {ecoLabel}:{" "}
            <span className="font-mono tabular-nums">{minEcoScore}</span>
          </label>
          <input
            type="range"
            min={50}
            max={100}
            step={1}
            value={minEcoScore}
            onChange={(e) => onEcoScoreChange(Number(e.target.value))}
            className="w-full accent-primary"
          />
        </div>
      </div>

      {(showBestDeals || activeFilterCount > 0) && (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
          {showBestDeals && (
            <>
              <button
                type="button"
                onClick={onBestDealsToggle}
                className={`inline-flex w-full items-center justify-center gap-1.5 rounded-full border px-3 py-2 text-sm font-medium transition-colors sm:w-auto sm:justify-start sm:py-1.5 ${
                  bestDealsOnly
                    ? "border-gold bg-gold/20 text-primary"
                    : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <Tag className="size-3.5" />
                Best deals only
                <span className="tabular-nums opacity-70">
                  ({bestDealCount})
                </span>
              </button>
              <p className="text-xs text-muted-foreground sm:max-w-xs">
                Compared with Amazon where we have live partner pricing.
              </p>
            </>
          )}
          {activeFilterCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onClearFilters}
              className="min-h-11 w-full gap-1 sm:w-auto"
            >
              <X className="size-4" /> Clear filters ({activeFilterCount})
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function batchLabel(
  t: (key: string) => string,
  shown: number,
  total: number
): string {
  if (total <= 0) return "";
  if (shown >= total) {
    return t("marketplace.allshown").replace("{total}", String(total));
  }
  return t("marketplace.showingbatch")
    .replace("{shown}", String(shown))
    .replace("{total}", String(total));
}

function ListingResultsBar({
  resultsLabel,
  sortLabel,
  shown,
  total,
  remaining,
  onLoadMore,
  t,
}: {
  resultsLabel: string;
  sortLabel?: string;
  shown: number;
  total: number;
  remaining: number;
  onLoadMore: () => void;
  t: (key: string) => string;
}) {
  return (
    <div className="mb-4 flex flex-col gap-2 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <div>{resultsLabel}</div>
        {total > MARKETPLACE_BATCH_SIZE && (
          <p className="mt-0.5 tabular-nums">{batchLabel(t, shown, total)}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {sortLabel ? (
          <div className="hidden md:block">{sortLabel}</div>
        ) : null}
        {remaining > 0 && (
          <Button
            type="button"
            variant="outline"
            onClick={onLoadMore}
            className="min-h-12 w-full px-4 text-sm sm:hidden"
          >
            {t("marketplace.loadmore")}
          </Button>
        )}
      </div>
    </div>
  );
}

function ListingPager({
  shown,
  total,
  remaining,
  onLoadMore,
  t,
}: {
  shown: number;
  total: number;
  remaining: number;
  onLoadMore: () => void;
  t: (key: string) => string;
}) {
  if (total <= MARKETPLACE_BATCH_SIZE) return null;
  return (
    <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-4 py-4 text-center sm:mt-8 sm:px-6">
      <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
        {batchLabel(t, shown, total)}
      </p>
      {remaining > 0 ? (
        <Button
          type="button"
          onClick={onLoadMore}
          className="min-h-12 w-full max-w-sm px-6 text-base sm:w-auto"
        >
          {t("marketplace.loadmore")}
          <span className="ml-1 tabular-nums opacity-80">
            ({remaining})
          </span>
        </Button>
      ) : null}
    </div>
  );
}

function ListingGrid({
  items,
  emptyLabel,
  clearLabel,
  onClear,
  justAddedId,
  cart,
  t,
  onDetail,
  onAdd,
}: {
  items: Product[];
  emptyLabel: string;
  clearLabel: string;
  onClear: () => void;
  justAddedId: string | null;
  cart: CartItem[];
  t: (key: string) => string;
  onDetail: (p: Product) => void;
  onAdd: (p: Product) => void;
}) {
  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed py-16 text-center">
        <p className="text-muted-foreground">{emptyLabel}</p>
        <Button variant="outline" size="sm" className="mt-4" onClick={onClear}>
          {clearLabel}
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 xl:grid-cols-4">
      {items.map((product) => {
        const isAdded = justAddedId === product.id;
        const cartItem = cart.find((item) => item.id === product.id);
        const qtyInCart = cartItem?.quantity ?? 0;
        const comparison = getPriceComparison(product);
        const isService = isServiceListing(product);
        const isRental = isRentalListing(product);
        const studioTee = isStudioOrganicTee(product);
        const showAddToCart = studioTee || canAddProductToCart(product);
        const isAmazonCard =
          !isService &&
          !isRental &&
          isAffiliateProduct(product) &&
          !studioTee;
        const priceLabel = formatCatalogPrice(product);
        const seePrice = priceLabel === AMAZON_SEE_PRICE_LABEL;
        const ecoScore =
          studioTee && product.sustainabilityScore <= 0
            ? STUDIO_TEE_ECO
            : product.sustainabilityScore;

        return (
          <Card
            key={product.id}
            className={`@container relative flex flex-col ${
              comparison?.isBestDeal
                ? "border-gold/60 bg-gold/5 shadow-sm"
                : "border-border/80"
            }`}
          >
            {comparison?.isBestDeal && !isService && !isRental && (
              <div className="absolute -top-2 left-3 z-10 sm:left-4">
                <Badge className="gap-1 bg-gold text-primary shadow-sm">
                  <Tag className="size-3" />
                  Best deal
                </Badge>
              </div>
            )}
            <div className="absolute top-1.5 right-1.5 z-10">
              <ReportProductButton
                productId={product.id}
                productName={product.name}
                compact
              />
            </div>
            <CardHeader className="px-5 pt-5 sm:px-6">
              <MarketplaceProductImage
                imageUrl={product.imageUrl}
                name={product.name}
                service={isService || isRental}
              />
              <CardTitle className="font-heading line-clamp-4 text-lg leading-snug sm:text-xl">
                {product.name}
              </CardTitle>
              <ProductRatingBadge
                productId={product.id}
                productName={product.name}
                hideDemoReviews={
                  isService || isLeaValleyHireListing(product)
                }
                className="mt-1"
              />
              <CardDescription className="line-clamp-2">
                {product.description}
              </CardDescription>
              {hasProductSpecs(product) && (
                <button
                  type="button"
                  onClick={() => onDetail(product)}
                  className="mt-2 text-left text-xs font-medium text-primary underline-offset-2 hover:underline"
                >
                  {isService
                    ? "Session details & what’s included"
                    : isRental
                      ? "Rental details"
                      : "Materials, care & sizing"}
                </button>
              )}
            </CardHeader>

            <CardContent className="flex flex-1 flex-col gap-2 px-5 sm:px-6">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <Badge variant="outline">{product.category}</Badge>
                {isAffiliateProduct(product) && !isService && !isRental && !studioTee ? (
                  <Badge className="bg-emerald-100 text-xs text-emerald-900">
                    Amazon
                  </Badge>
                ) : isSellerMarketplaceListing(product) ? (
                  <Badge className="bg-primary/10 text-xs text-primary">
                    {product.shopName?.trim() ||
                      product.providerName?.trim() ||
                      "Seller"}
                  </Badge>
                ) : (
                  <Badge
                    variant="secondary"
                    className={
                      isService || isRental
                        ? "bg-sky-100 text-sky-900"
                        : "text-xs"
                    }
                  >
                    {listingTypeLabel(product.listingType)}
                  </Badge>
                )}
                {!isService && !isRental && (
                  <Badge
                    className={
                      ecoScore >= 90
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-gold/15 text-primary"
                    }
                  >
                    {ecoScore}% eco
                  </Badge>
                )}
                {qtyInCart > 0 && showAddToCart && (
                  <Badge className="bg-primary text-primary-foreground">
                    {t("marketplace.incart").replace(
                      "{qty}",
                      qtyInCart.toString()
                    )}
                  </Badge>
                )}
              </div>

              {!isService && !isRental && isAffiliateProduct(product) && !studioTee && (
                <p className="text-[11px] text-muted-foreground">
                  Amazon Associates · opens in a new tab
                </p>
              )}
              {(isService || isRental) && (
                <>
                  <ServiceRentalMeta product={product} compact />
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {BOOKING_AVAILABILITY_DISCLAIMER}
                  </p>
                </>
              )}
              {!isService &&
                !isRental &&
                (product.vehicleMake ||
                  product.vehicleModel ||
                  product.oemNote) && (
                  <p className="text-xs text-muted-foreground">
                    {[
                      product.vehicleMake,
                      product.vehicleModel,
                      product.vehicleYear,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    {product.oemNote
                      ? `${product.vehicleMake || product.vehicleModel ? " · " : ""}OEM: ${product.oemNote}`
                      : ""}
                  </p>
                )}
            </CardContent>

            <CardFooter
              className={`mt-auto flex flex-col gap-3 border-t pt-4 pb-5 sm:pb-4 ${
                isAmazonCard ? "px-4 sm:px-4" : "px-5 sm:px-6"
              }`}
            >
              <div
                className={
                  isAmazonCard
                    ? "flex flex-col gap-3 sm:@min-[19rem]:flex-row sm:@min-[19rem]:flex-nowrap sm:@min-[19rem]:items-end sm:@min-[19rem]:justify-between sm:@min-[19rem]:gap-2"
                    : "flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2"
                }
              >
              {isService ? (
                <span className="text-sm font-medium text-muted-foreground">
                  Details to book
                </span>
              ) : (
                <span
                  className={
                    isAmazonCard
                      ? seePrice
                        ? "min-w-0 flex-1 text-lg font-semibold leading-snug text-primary sm:text-xl sm:@min-[19rem]:text-sm sm:@min-[19rem]:whitespace-normal"
                        : "shrink-0 text-lg font-semibold tabular-nums text-primary sm:text-xl"
                      : "text-lg font-semibold tabular-nums text-primary sm:text-xl"
                  }
                >
                  {priceLabel}
                </span>
              )}
              <div
                className={
                  isAmazonCard
                    ? "flex w-full flex-nowrap items-center gap-1.5 sm:@min-[19rem]:w-auto sm:@min-[19rem]:shrink-0"
                    : "flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0"
                }
              >
                <Button
                  size="sm"
                  variant={
                    showAddToCart ||
                    (isAffiliateProduct(product) && !studioTee)
                      ? "outline"
                      : "default"
                  }
                  className={`min-h-12 text-sm sm:min-h-11 ${
                    isAmazonCard ? "px-3" : "px-4"
                  }`}
                  onClick={() => onDetail(product)}
                >
                  Details
                </Button>
                {showAddToCart && (
                  <Button
                    size="sm"
                    onClick={() => onAdd(product)}
                    disabled={isAdded}
                    className={`min-h-12 px-4 text-base sm:min-h-11 ${isAdded ? "bg-emerald-600 hover:bg-emerald-600" : ""}`}
                  >
                    {isRental
                      ? "Request to rent"
                      : qtyInCart > 0 || isAdded
                        ? t("marketplace.addmore")
                        : t("marketplace.add")}
                  </Button>
                )}
                {isAmazonCard && (
                    <ProductPartnerLinks
                      product={product}
                      compact
                      className="shrink-0 [&_button]:min-h-12 [&_button]:bg-emerald-800 [&_button]:px-2 [&_button]:text-sm [&_button]:text-white sm:[&_button]:min-h-11 [&_svg]:hidden"
                    />
                  )}
              </div>
              </div>
              {isRental ? (
                <p className="w-full text-xs text-muted-foreground">
                  Rental — partner confirms dates.
                </p>
              ) : null}
            </CardFooter>
          </Card>
        );
      })}
    </div>
  );
}
