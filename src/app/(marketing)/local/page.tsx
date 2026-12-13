"use client";

import {
  ChefHat,
  Heart,
  HeartHandshake,
  Leaf,
  MapPin,
  Navigation,
  Recycle,
  ShoppingBag,
  Sparkles,
  Store,
  Tent,
  Trees,
  Wrench,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { MarketplaceBrandBadge } from "@/components/brand/brand-mark";
import { LocalEmptyState } from "@/components/local/local-empty-state";
import { LocalMakerCard } from "@/components/local/local-maker-card";
import { LocalMarketCard } from "@/components/local/local-market-card";
import {
  LocalStoreCard,
  LocalStoreCardSkeleton,
} from "@/components/local/local-store-card";
import {
  LocalStoresMap,
  type LocalMapPin,
} from "@/components/local/local-stores-map";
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
import { useAppToast } from "@/components/ui/app-toast";
import { useCart } from "@/contexts/cart-context";
import {
  LOCAL_CATEGORY_FILTER_LABELS,
  matchesLocalCategoryFilters,
  parseLocalCategoryFilters,
  placesBiasFromLocalCategories,
  serializeLocalCategoryFilters,
  storeMatchesLocalCategoryFilters,
  suggestClosestZeroWasteShops,
  type LocalCategoryFilter,
} from "@/lib/ask-leafy-local-bridge";
import {
  LOCAL_STOCK_DISCLAIMER,
  USER_LOCATION_OPTIONS,
  distanceOptionLabel,
  findNearbyRetailChains,
  formatDistance,
  getLocalListings,
  getNearbyMakers,
  getNearbyMarkets,
  googleMapsDirectionsUrl,
  retailChainToNearbyStore,
  type DistanceUnit,
  type NearbyStore,
  type UserLocationOption,
} from "@/lib/local-commerce";
import {
  getLocalFavourites,
  subscribeLocalFavourites,
  toggleLocalFavourite,
  type LocalFavourite,
} from "@/lib/local-favourites";
import {
  BUY_LOCAL_DEFAULT_MILES,
  BUY_LOCAL_DISTANCE_OPTIONS_MI,
  BUY_LOCAL_MAX_MILES,
  BUY_LOCAL_MIN_MILES,
  getLocalPrefs,
  nextExpandMiles,
  setLocalPrefs,
} from "@/lib/local-prefs";
import { ensureDemoShops } from "@/lib/seller-storage";
import { cn } from "@/lib/utils";
import {
  consumeVoiceNavFocusPayload,
  pickBestNamedMatch,
  scorePlaceNameMatch,
  setVoiceNavPlaces,
} from "@/lib/voice-nav";
import { isSpeechSynthesisSupported, speakFeedback } from "@/lib/leafy-voice";

export default function BuyLocalPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-14 text-muted-foreground">
          Loading local stores…
        </div>
      }
    >
      <BuyLocalPageInner />
    </Suspense>
  );
}

function BuyLocalPageInner() {
  const { addToCart } = useCart();
  const { showSuccess } = useAppToast();
  const router = useRouter();
  const searchParams = useSearchParams();
  const cityParam = searchParams.get("city");
  const productParam = searchParams.get("product");
  const ingredientParam = searchParams.get("ingredient");
  const partParam = searchParams.get("part");
  const fromParam = searchParams.get("from");
  const categoriesParam = searchParams.get("categories");
  const radiusParam = searchParams.get("radius") ?? searchParams.get("miles");
  const fromKitchen = fromParam === "kitchen";
  const fromParts = fromParam === "parts";
  const fromAskLeafy = fromParam === "ask-leafy";
  const storesSectionRef = useRef<HTMLElement>(null);
  const makersSectionRef = useRef<HTMLElement>(null);
  const marketsSectionRef = useRef<HTMLElement>(null);
  const productsSectionRef = useRef<HTMLElement>(null);
  const askLeafyScrollDoneRef = useRef(false);

  const initialCity =
    USER_LOCATION_OPTIONS.find((l) => l.id === cityParam)?.id ??
    USER_LOCATION_OPTIONS[0].id;
  const initialCategories = parseLocalCategoryFilters(categoriesParam);
  const initialRadius = (() => {
    const n = radiusParam ? Number(radiusParam) : NaN;
    if (!Number.isFinite(n)) return null;
    return Math.min(
      BUY_LOCAL_MAX_MILES,
      Math.max(BUY_LOCAL_MIN_MILES, Math.round(n))
    );
  })();

  const [locationId, setLocationId] = useState(initialCity);
  const [maxMiles, setMaxMiles] = useState(
    initialRadius ?? BUY_LOCAL_DEFAULT_MILES
  );
  const [categoryFilters, setCategoryFilters] =
    useState<LocalCategoryFilter[]>(initialCategories);
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnit>("mi");
  const [prefsReady, setPrefsReady] = useState(false);
  const [geoCentre, setGeoCentre] = useState<{
    lat: number;
    lng: number;
    label: string;
  } | null>(null);
  const [geoStatus, setGeoStatus] = useState<string | null>(null);
  const [addedId, setAddedId] = useState<string | null>(null);
  const [onlineProductId, setOnlineProductId] = useState<string | null>(null);
  const [nearbyStores, setNearbyStores] = useState<NearbyStore[]>([]);
  const [storesLoading, setStoresLoading] = useState(true);
  const [placesEngine, setPlacesEngine] = useState<string>("mock");
  const [placesGoogleStatus, setPlacesGoogleStatus] = useState<
    "ok" | "not_configured" | "error" | "zero_results" | null
  >(null);
  const [placesGoogleMessage, setPlacesGoogleMessage] = useState<string | null>(
    null
  );
  const [usingStaticFallback, setUsingStaticFallback] = useState(false);
  const [focusProductName, setFocusProductName] = useState<string | null>(null);
  const [contextMode, setContextMode] = useState<"kitchen" | "parts" | "product" | null>(
    null
  );
  const [favourites, setFavourites] = useState<LocalFavourite[]>([]);
  const [showFavouritesOnly, setShowFavouritesOnly] = useState(false);
  const [voiceHighlightId, setVoiceHighlightId] = useState<string | null>(null);
  const [voiceBanner, setVoiceBanner] = useState<string | null>(null);
  const voiceFocusTimersRef = useRef<{
    scroll?: number;
    clearHighlight?: number;
    clearBanner?: number;
  }>({});

  useEffect(() => {
    ensureDemoShops();
  }, []);

  useEffect(() => {
    return () => {
      const timers = voiceFocusTimersRef.current;
      if (timers.scroll) window.clearTimeout(timers.scroll);
      if (timers.clearHighlight) window.clearTimeout(timers.clearHighlight);
      if (timers.clearBanner) window.clearTimeout(timers.clearBanner);
    };
  }, []);

  useEffect(() => {
    setFavourites(getLocalFavourites());
    return subscribeLocalFavourites(() => {
      setFavourites(getLocalFavourites());
    });
  }, []);

  useEffect(() => {
    const prefs = getLocalPrefs();
    const cityFromQuery =
      cityParam && USER_LOCATION_OPTIONS.some((l) => l.id === cityParam)
        ? cityParam
        : null;
    if (cityFromQuery) {
      setLocationId(cityFromQuery);
    } else if (
      prefs.locationId &&
      USER_LOCATION_OPTIONS.some((l) => l.id === prefs.locationId)
    ) {
      setLocationId(prefs.locationId);
    }
    // Prefer Ask Leafy / deep-link radius over saved prefs
    if (initialRadius != null) {
      setMaxMiles(initialRadius);
    } else if (typeof prefs.maxMiles === "number") {
      setMaxMiles(prefs.maxMiles);
    }
    // Default miles (with mi/km toggle); restore saved unit when present
    setDistanceUnit(prefs.distanceUnit ?? "mi");
    setPrefsReady(true);
  }, [cityParam, initialRadius]);

  useEffect(() => {
    if (!prefsReady) return;
    setLocalPrefs({
      maxMiles,
      distanceUnit,
      locationId,
    });
  }, [prefsReady, maxMiles, distanceUnit, locationId]);

  useEffect(() => {
    if (cityParam && USER_LOCATION_OPTIONS.some((l) => l.id === cityParam)) {
      setLocationId(cityParam);
      setGeoCentre(null);
    }
  }, [cityParam]);

  useEffect(() => {
    setCategoryFilters(parseLocalCategoryFilters(categoriesParam));
  }, [categoriesParam]);

  useEffect(() => {
    if (!radiusParam) return;
    const n = Number(radiusParam);
    if (!Number.isFinite(n)) return;
    setMaxMiles(
      Math.min(
        BUY_LOCAL_MAX_MILES,
        Math.max(BUY_LOCAL_MIN_MILES, Math.round(n))
      )
    );
  }, [radiusParam]);

  useEffect(() => {
    const ingredient = ingredientParam?.trim() || null;
    const part = partParam?.trim() || null;

    if (fromKitchen || ingredient) {
      setContextMode("kitchen");
      if (ingredient) setFocusProductName(ingredient);
      window.setTimeout(() => {
        storesSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 200);
      return;
    }

    if (fromParts || part) {
      setContextMode("parts");
      if (part) setFocusProductName(part);
      window.setTimeout(() => {
        storesSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 200);
      return;
    }

    if (fromAskLeafy || productParam || categoryFilters.length > 0) {
      setContextMode("product");
      // Scroll once on entry from Ask Leafy / product deep-link — not when chips change
      if (
        (fromAskLeafy || productParam) &&
        !askLeafyScrollDoneRef.current
      ) {
        askLeafyScrollDoneRef.current = true;
        window.setTimeout(() => {
          // Prefer the filter banner at top so chips stay visible
          window.scrollTo({ top: 0, behavior: "smooth" });
        }, 50);
      }
      return;
    }

    askLeafyScrollDoneRef.current = false;
    setContextMode(null);
    setFocusProductName(null);
  }, [
    ingredientParam,
    partParam,
    fromKitchen,
    fromParts,
    fromAskLeafy,
    productParam,
    categoryFilters.length,
  ]);

  const city = useMemo(
    () =>
      USER_LOCATION_OPTIONS.find((l) => l.id === locationId) ??
      USER_LOCATION_OPTIONS[0],
    [locationId]
  );

  /** City preset, or a one-shot browser location centre (not live tracking). */
  const user = useMemo((): UserLocationOption => {
    if (!geoCentre) return city;
    return {
      ...city,
      id: "geo",
      label: geoCentre.label,
      region: "Near you",
      lat: geoCentre.lat,
      lng: geoCentre.lng,
    };
  }, [city, geoCentre]);

  const makers = useMemo(
    () => getNearbyMakers(user, maxMiles),
    [user, maxMiles]
  );

  const markets = useMemo(
    () => getNearbyMarkets(user, maxMiles),
    [user, maxMiles]
  );

  function updateMaxMiles(miles: number) {
    const next = Math.min(
      BUY_LOCAL_MAX_MILES,
      Math.max(BUY_LOCAL_MIN_MILES, Math.round(miles))
    );
    setMaxMiles(next);
  }

  function handleUseMyLocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoStatus(
        "Location isn’t available in this browser — pick a city instead."
      );
      return;
    }
    setGeoStatus("Getting a one-time location fix…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoCentre({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: "Your current location",
        });
        setGeoStatus(
          "Using your current location once — not live tracking. You can switch back to a city anytime."
        );
      },
      () => {
        setGeoStatus(
          "Couldn’t read your location. Allow access in the browser, or pick a city."
        );
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60_000 }
    );
  }

  const favouriteStoreIds = useMemo(
    () =>
      new Set(
        favourites.filter((f) => f.kind === "store").map((f) => f.id)
      ),
    [favourites]
  );
  const favouriteMakerIds = useMemo(
    () =>
      new Set(
        favourites.filter((f) => f.kind === "maker").map((f) => f.id)
      ),
    [favourites]
  );

  const visibleStores = useMemo(() => {
    let list = nearbyStores;
    if (categoryFilters.length > 0) {
      list = list.filter((s) =>
        storeMatchesLocalCategoryFilters(s, categoryFilters)
      );
    }
    if (!showFavouritesOnly) return list;
    return list.filter((s) => favouriteStoreIds.has(s.id));
  }, [
    nearbyStores,
    showFavouritesOnly,
    favouriteStoreIds,
    categoryFilters,
  ]);

  const visibleMakers = useMemo(() => {
    let list = makers;
    if (categoryFilters.length > 0) {
      list = list.filter(({ maker }) =>
        matchesLocalCategoryFilters(
          `${maker.name} ${maker.blurb} ${maker.tags.join(" ")} ${maker.services.join(" ")}`,
          categoryFilters
        )
      );
    }
    if (!showFavouritesOnly) return list;
    return list.filter(({ maker }) => favouriteMakerIds.has(maker.id));
  }, [makers, showFavouritesOnly, favouriteMakerIds, categoryFilters]);

  /** Markets are curated listings — still respect distance; favourites filter hides them. */
  const visibleMarkets = useMemo(() => {
    if (showFavouritesOnly) return [];
    return markets;
  }, [markets, showFavouritesOnly]);

  // Publish nearby places for site voice navigation (How far / Directions)
  useEffect(() => {
    const storePlaces = nearbyStores.map((store) => ({
      id: store.id,
      name: store.name,
      kind: "store" as const,
      distanceMi: store.distanceMi,
      distanceLabel: formatDistance(store.distanceMi, distanceUnit),
      directionsUrl: store.directionsUrl,
    }));
    const makerPlaces = makers.map(({ maker, distanceMi }) => ({
      id: maker.id,
      name: maker.name,
      kind: "maker" as const,
      distanceMi,
      distanceLabel: formatDistance(distanceMi, distanceUnit),
      directionsUrl: googleMapsDirectionsUrl(maker, user),
    }));
    setVoiceNavPlaces([...storePlaces, ...makerPlaces]);
  }, [nearbyStores, makers, user, distanceUnit]);

  // Honour pending voice-nav focus (e.g. “Where is Tesco near me” / nearest store)
  useEffect(() => {
    if (storesLoading) return;

    function clearVoiceFocusTimers() {
      const timers = voiceFocusTimersRef.current;
      if (timers.scroll) window.clearTimeout(timers.scroll);
      if (timers.clearHighlight) window.clearTimeout(timers.clearHighlight);
      if (timers.clearBanner) window.clearTimeout(timers.clearBanner);
      voiceFocusTimersRef.current = {};
    }

    function scrollToMatchedCard(id: string, kind: "store" | "maker") {
      const el =
        document.getElementById(`local-${kind}-${id}`) ??
        document.getElementById(`local-store-${id}`) ??
        document.getElementById(`local-maker-${id}`);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    function applyVoiceFocus() {
      const payload = consumeVoiceNavFocusPayload();
      if (!payload) return;

      clearVoiceFocusTimers();

      // Ensure the matched card is in the list (favourites-only can hide it)
      if (showFavouritesOnly) {
        setShowFavouritesOnly(false);
      }

      const q = (payload.query ?? "").trim();
      let matchedStore: (typeof nearbyStores)[number] | null = null;
      let matchedMaker: (typeof makers)[number] | null = null;
      let matchKind: "store" | "maker" = "store";

      if (payload.placeId) {
        if (payload.kind === "maker") {
          matchedMaker =
            makers.find(({ maker }) => maker.id === payload.placeId) ?? null;
          if (matchedMaker) matchKind = "maker";
        } else {
          matchedStore =
            nearbyStores.find((s) => s.id === payload.placeId) ?? null;
          if (matchedStore) matchKind = "store";
        }
      }

      // Named query: score all candidates and keep the single best match
      if (!matchedStore && !matchedMaker && q) {
        const bestStore = pickBestNamedMatch(q, nearbyStores, 48);
        const bestMakerHit = pickBestNamedMatch(
          q,
          makers.map(({ maker, distanceMi }) => ({
            id: maker.id,
            name: maker.name,
            distanceMi,
          })),
          48
        );

        if (bestStore && bestMakerHit) {
          const storeScore = scorePlaceNameMatch(q, bestStore.name);
          const makerScore = scorePlaceNameMatch(q, bestMakerHit.name);
          if (
            storeScore > makerScore ||
            (storeScore === makerScore &&
              bestStore.distanceMi <= bestMakerHit.distanceMi)
          ) {
            matchedStore = bestStore;
            matchKind = "store";
          } else {
            matchedMaker =
              makers.find(({ maker }) => maker.id === bestMakerHit.id) ?? null;
            matchKind = "maker";
          }
        } else if (bestStore) {
          matchedStore = bestStore;
          matchKind = "store";
        } else if (bestMakerHit) {
          matchedMaker =
            makers.find(({ maker }) => maker.id === bestMakerHit.id) ?? null;
          matchKind = "maker";
        }
      }

      if (
        !matchedStore &&
        !matchedMaker &&
        (payload.intent === "nearest" || payload.intent === "directions")
      ) {
        matchedStore = nearbyStores[0] ?? null;
        if (matchedStore) matchKind = "store";
        else {
          matchedMaker = makers[0] ?? null;
          if (matchedMaker) matchKind = "maker";
        }
      }

      let banner =
        payload.confirmation ?? "Here are nearby stores on Buy Local.";
      let highlightId: string | null = null;

      if (matchedStore) {
        const dist = formatDistance(matchedStore.distanceMi, distanceUnit);
        banner = `Showing nearby stores — ${matchedStore.name} is about ${dist} away`;
        highlightId = matchedStore.id;
        matchKind = "store";
      } else if (matchedMaker) {
        const dist = formatDistance(matchedMaker.distanceMi, distanceUnit);
        banner = `Showing nearby stores — ${matchedMaker.maker.name} is about ${dist} away`;
        highlightId = matchedMaker.maker.id;
        matchKind = "maker";
      } else if (payload.intent === "browse" || payload.intent === "named") {
        banner = "Here are nearby stores on Buy Local.";
      }

      setVoiceBanner(banner);
      setVoiceHighlightId(highlightId);

      if (
        isSpeechSynthesisSupported() &&
        !payload.confirmation &&
        (matchedStore || matchedMaker)
      ) {
        const spoken = matchedStore
          ? `${matchedStore.name} is about ${formatDistance(matchedStore.distanceMi, distanceUnit)} away.`
          : `${matchedMaker!.maker.name} is about ${formatDistance(matchedMaker!.distanceMi, distanceUnit)} away.`;
        speakFeedback(spoken);
      }

      // Wait for favourites filter / highlight paint, then scroll the matched card
      voiceFocusTimersRef.current.scroll = window.setTimeout(() => {
        if (highlightId) {
          scrollToMatchedCard(highlightId, matchKind);
          // Second pass after layout settles (esp. after un-filtering favourites)
          window.setTimeout(
            () => scrollToMatchedCard(highlightId!, matchKind),
            280
          );
        } else {
          storesSectionRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
        }
      }, 200);

      voiceFocusTimersRef.current.clearHighlight = window.setTimeout(() => {
        setVoiceHighlightId(null);
      }, 7000);
      voiceFocusTimersRef.current.clearBanner = window.setTimeout(() => {
        setVoiceBanner(null);
      }, 12000);
    }

    applyVoiceFocus();
    window.addEventListener("fb-voice-nav-focus", applyVoiceFocus);
    return () => {
      window.removeEventListener("fb-voice-nav-focus", applyVoiceFocus);
    };
  }, [storesLoading, nearbyStores, makers, user.country, showFavouritesOnly]);

  const listings = useMemo(() => {
    let all = getLocalListings(user, maxMiles);
    if (categoryFilters.length > 0) {
      all = all.filter((l) =>
        matchesLocalCategoryFilters(
          `${l.product.name} ${l.product.category} ${l.product.description} ${l.maker.name} ${l.maker.tags.join(" ")} ${l.maker.services.join(" ")}`,
          categoryFilters
        )
      );
    }
    if (!productParam) return all;
    const focused = all.filter((l) => l.product.id === productParam);
    const rest = all.filter((l) => l.product.id !== productParam);
    return [...focused, ...rest];
  }, [user, maxMiles, productParam, categoryFilters]);

  const highlightName = listings.find(
    (l) => l.product.id === productParam
  )?.product.name;

  const zeroWasteSuggestions = useMemo(() => {
    const fromPlaces = suggestClosestZeroWasteShops(nearbyStores, 3);
    if (fromPlaces.length >= 3) return fromPlaces;

    // When Places is thin / unset, also surface catalog makers with refill /
    // zero-waste tags so empty product ranges still get shop suggestions.
    const makerHints = makers
      .filter(({ maker }) =>
        /zero[\s-]?waste|refill|package[\s-]?free|eco|byo/.test(
          `${maker.name} ${maker.blurb} ${maker.tags.join(" ")} ${maker.services.join(" ")}`.toLowerCase()
        )
      )
      .map(({ maker, distanceMi }) => ({
        id: maker.id,
        name: maker.name,
        city: maker.city,
        address: maker.address,
        distanceMi,
        lat: maker.lat,
        lng: maker.lng,
        blurb: maker.blurb,
        source: "forest-buddies" as const,
        availabilityHint: maker.hoursHint ?? "Confirm hours before you go.",
        matchingProductNames: [],
        mapsUrl: googleMapsDirectionsUrl(maker, user),
        directionsUrl: googleMapsDirectionsUrl(maker, user),
        websiteUrl: maker.websiteUrl,
        shopSlug: maker.shopSlug,
      }));

    const seen = new Set(fromPlaces.map((s) => s.id));
    const merged = [...fromPlaces];
    for (const m of makerHints) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      merged.push(m);
      if (merged.length >= 3) break;
    }
    return merged.sort((a, b) => a.distanceMi - b.distanceMi).slice(0, 3);
  }, [nearbyStores, makers, user]);

  const placesQuery = useMemo(() => {
    if (contextMode === "parts") {
      return {
        categoryHint: "auto parts recycler scrap yard breaker salvage",
        productNames: focusProductName
          ? [focusProductName, "auto parts", "recycler"]
          : ["auto parts", "recycler", "breaker"],
        labels: ["Auto recycler", "Breaker", "Salvage"],
      };
    }
    const bias = placesBiasFromLocalCategories(categoryFilters);
    if (bias) {
      return {
        categoryHint: bias.categoryHint,
        productNames: focusProductName
          ? [focusProductName]
          : bias.labels,
        labels: bias.labels,
      };
    }
    return {
      categoryHint: "grocery supermarket retail",
      productNames: focusProductName
        ? [focusProductName]
        : ["eco household", "sustainable grocery"],
      labels: ["Sainsbury's", "Tesco", "Waitrose"],
    };
  }, [contextMode, focusProductName, categoryFilters]);

  const loadNearbyStores = useCallback(async () => {
    setStoresLoading(true);
    const retailFallback = findNearbyRetailChains(user, maxMiles, locationId)
      .slice(0, 8)
      .map((s) => retailChainToNearbyStore(s, user));

    // Location is always a city preset or geolocation centre — load live Places.
    // Static retail chains are fallback only when Places isn’t live.
    try {
      const res = await fetch("/api/places/nearby", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationId: geoCentre ? undefined : locationId,
          lat: user.lat,
          lng: user.lng,
          maxMiles,
          limit: 8,
          categoryHint: placesQuery.categoryHint,
          productNames: placesQuery.productNames,
          labels: placesQuery.labels,
        }),
      });
      const data = (await res.json()) as {
        stores?: NearbyStore[];
        engine?: string;
        googleConfigured?: boolean;
        googleStatus?: "ok" | "not_configured" | "error" | "zero_results";
        googleMessage?: string;
        googleCount?: number;
      };

      const fromApi = data.stores ?? [];
      const googleStatus = data.googleStatus ?? null;
      setPlacesEngine(data.engine ?? "mock");
      setPlacesGoogleStatus(googleStatus);
      setPlacesGoogleMessage(data.googleMessage ?? null);

      const livePlaces =
        googleStatus === "ok" ||
        data.engine === "google-places" ||
        data.engine === "hybrid";
      const googleFromApi = fromApi.filter((s) => s.source === "google");

      if (livePlaces && googleFromApi.length > 0) {
        // Prefer live Places (+ any Forest Buddies makers from the API)
        const seen = new Set<string>();
        const merged: NearbyStore[] = [];
        for (const store of fromApi) {
          const key = store.name.toLowerCase().replace(/[^a-z0-9]/g, "");
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push(store);
        }
        merged.sort((a, b) => a.distanceMi - b.distanceMi);
        setNearbyStores(merged.slice(0, 10));
        setUsingStaticFallback(false);
      } else {
        // Honest static catalog fallback when Places missing / failed / empty
        const seen = new Set<string>();
        const merged: NearbyStore[] = [];
        for (const store of [...fromApi, ...retailFallback]) {
          const key = store.name.toLowerCase().replace(/[^a-z0-9]/g, "");
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push(store);
        }
        merged.sort((a, b) => a.distanceMi - b.distanceMi);
        setNearbyStores(merged.slice(0, 10));
        setUsingStaticFallback(
          retailFallback.length > 0 && googleFromApi.length === 0
        );
      }
    } catch {
      setPlacesEngine("error");
      setPlacesGoogleStatus("error");
      setPlacesGoogleMessage(
        "We couldn’t reach Google Places right now. Showing catalog pins instead — not live Maps results."
      );
      setNearbyStores(retailFallback);
      setUsingStaticFallback(retailFallback.length > 0);
    } finally {
      setStoresLoading(false);
    }
  }, [user, maxMiles, locationId, placesQuery, geoCentre]);

  useEffect(() => {
    void loadNearbyStores();
  }, [loadNearbyStores]);

  function handleAdd(productId: string, product: (typeof listings)[0]["product"]) {
    addToCart(product);
    setAddedId(productId);
    showSuccess("Added to cart", product.name);
    window.setTimeout(() => setAddedId(null), 1200);
  }

  function scrollToStores(productName?: string) {
    if (productName) setFocusProductName(productName);
    storesSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function clearContext() {
    setContextMode(null);
    setFocusProductName(null);
    setCategoryFilters([]);
    router.replace("/local", { scroll: false });
  }

  function removeCategoryFilter(id: LocalCategoryFilter) {
    const next = categoryFilters.filter((c) => c !== id);
    setCategoryFilters(next);
    const params = new URLSearchParams(searchParams.toString());
    if (next.length === 0) params.delete("categories");
    else params.set("categories", serializeLocalCategoryFilters(next));
    const qs = params.toString();
    router.replace(qs ? `/local?${qs}` : "/local", { scroll: false });
  }

  function clearCategoryFilters() {
    setCategoryFilters([]);
    const params = new URLSearchParams(searchParams.toString());
    params.delete("categories");
    params.delete("from");
    const qs = params.toString();
    router.replace(qs ? `/local?${qs}` : "/local", { scroll: false });
  }

  function handleToggleStoreFavourite(store: NearbyStore) {
    const { saved } = toggleLocalFavourite({
      kind: "store",
      id: store.id,
      name: store.name,
    });
    showSuccess(
      saved ? "Saved to favourites" : "Removed from favourites",
      store.name
    );
  }

  function handleToggleMakerFavourite(makerId: string, makerName: string) {
    const { saved } = toggleLocalFavourite({
      kind: "maker",
      id: makerId,
      name: makerName,
    });
    showSuccess(
      saved ? "Saved to favourites" : "Removed from favourites",
      makerName
    );
  }

  const hasContext =
    contextMode != null ||
    Boolean(focusProductName || highlightName) ||
    categoryFilters.length > 0;

  const sectionNav = [
    {
      href: "#local-stores",
      label: "Stores",
      count: storesLoading ? null : visibleStores.length,
      icon: Store,
    },
    {
      href: "#local-makers",
      label: "Makers",
      count: visibleMakers.length,
      icon: HeartHandshake,
    },
    {
      href: "#local-markets",
      label: "Markets",
      count: showFavouritesOnly ? null : visibleMarkets.length,
      icon: Tent,
    },
    {
      href: "#local-favourites",
      label: "Saved",
      count: favourites.length,
      icon: Heart,
    },
    {
      href: "#local-products",
      label: "Products",
      count: listings.length,
      icon: ShoppingBag,
    },
  ] as const;

  const mapPins = useMemo(() => {
    const pins: LocalMapPin[] = [
      {
        id: "you",
        name: "You",
        lat: user.lat,
        lng: user.lng,
        distanceMi: 0,
        kind: "you",
      },
    ];
    let markerIndex = 1;
    for (const s of visibleStores) {
      pins.push({
        id: s.id,
        name: s.name,
        lat: s.lat,
        lng: s.lng,
        distanceMi: s.distanceMi,
        kind: "store",
        markerIndex: markerIndex++,
      });
    }
    for (const { maker, distanceMi } of visibleMakers.slice(0, 3)) {
      if (pins.some((p) => p.id === maker.id)) continue;
      pins.push({
        id: maker.id,
        name: maker.name,
        lat: maker.lat,
        lng: maker.lng,
        distanceMi,
        kind: "maker",
        markerIndex: markerIndex++,
      });
    }
    for (const { market, distanceMi } of visibleMarkets.slice(0, 3)) {
      if (pins.some((p) => p.id === market.id)) continue;
      pins.push({
        id: market.id,
        name: market.name,
        lat: market.lat,
        lng: market.lng,
        distanceMi,
        kind: "maker",
        markerIndex: markerIndex++,
      });
    }
    return pins;
  }, [user, visibleStores, visibleMakers, visibleMarkets]);

  const markerIndexById = useMemo(() => {
    const map = new Map<string, number>();
    for (const pin of mapPins) {
      if (pin.markerIndex != null) map.set(pin.id, pin.markerIndex);
    }
    return map;
  }, [mapPins]);

  function handleSelectPin(id: string) {
    const el =
      document.getElementById(`local-store-${id}`) ??
      document.getElementById(`local-maker-${id}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  return (
    <div className="relative overflow-hidden">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_80%_55%_at_50%_-5%,rgba(149,213,178,0.4),transparent)]"
        aria-hidden
      />

      <div className="relative mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-14">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <MarketplaceBrandBadge />
          <Badge className="gap-1 bg-emerald-800/10 font-normal text-emerald-900">
            <HeartHandshake className="size-3.5" />
            Buy Local
          </Badge>
        </div>

        <h1 className="font-heading max-w-3xl text-3xl font-semibold tracking-tight text-primary sm:text-4xl lg:text-5xl">
          Find nearby stores, makers &amp; markets
        </h1>
        <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-muted-foreground sm:mt-3 sm:text-lg">
          Source ingredients, household goods, and parts from shops, makers, and
          open markets close by — then plan the trip and verify before you go.
        </p>

        <div className="mt-4">
          <Button
            nativeButton={false}
            render={<Link href="/dashboard/my-forest" />}
            variant="outline"
            size="sm"
            className="h-10 gap-1.5 border-emerald-200/90 bg-white/90 text-emerald-950 sm:h-9"
          >
            <Trees className="size-3.5 text-emerald-800" aria-hidden />
            My Forest
          </Button>
        </div>

        {/* Stock / Places honesty notice */}
        <div
          role="status"
          className="mt-5 flex gap-3 rounded-xl border border-amber-300/90 bg-amber-50 px-3.5 py-3 text-sm text-amber-950 shadow-sm sm:items-start sm:px-4"
        >
          <Store className="mt-0.5 size-5 shrink-0 text-amber-800" />
          <p className="font-medium leading-relaxed">
            {usingStaticFallback
              ? "Showing catalog / chain pins — not live Google Maps results. Stock is not verified. Set a city (or use your location) and configure GOOGLE_MAPS_API_KEY for live nearby stores."
              : placesGoogleStatus === "ok" ||
                  placesEngine === "google-places" ||
                  placesEngine === "hybrid"
                ? `${LOCAL_STOCK_DISCLAIMER} Live Maps pins may include hours, phone, and website when Google returns them.`
                : LOCAL_STOCK_DISCLAIMER}
          </p>
        </div>

        {placesGoogleMessage &&
        (placesGoogleStatus === "not_configured" ||
          placesGoogleStatus === "error" ||
          placesGoogleStatus === "zero_results") ? (
          <div
            role="status"
            className={`mt-3 rounded-xl border px-3.5 py-3 text-sm leading-relaxed sm:px-4 ${
              placesGoogleStatus === "error"
                ? "border-rose-200 bg-rose-50/90 text-rose-950"
                : placesGoogleStatus === "not_configured"
                  ? "border-amber-200 bg-amber-50/90 text-amber-950"
                  : "border-sky-200 bg-sky-50/90 text-sky-950"
            }`}
          >
            {placesGoogleMessage}
          </div>
        ) : null}

        {/* Section jump */}
        <nav
          className="mt-6 -mx-0.5 flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] sm:flex-wrap [&::-webkit-scrollbar]:hidden"
          aria-label="Buy Local sections"
        >
          {sectionNav.map((item) => {
            const Icon = item.icon;
            return (
              <a
                key={item.href}
                href={item.href}
                className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-emerald-200/90 bg-white/90 px-3.5 py-2 text-sm font-medium text-emerald-950 shadow-sm transition-all hover:border-emerald-400 hover:bg-emerald-50 active:scale-[0.98] sm:min-h-0 sm:py-1.5"
              >
                <Icon className="size-3.5 text-emerald-800" />
                {item.label}
                {item.count != null && (
                  <span className="rounded-full bg-emerald-800/10 px-1.5 py-0.5 text-[11px] tabular-nums text-emerald-900">
                    {item.count}
                  </span>
                )}
              </a>
            );
          })}
        </nav>

        {hasContext && (
          <div
            className={cn(
              "mt-4 rounded-2xl border px-3.5 py-3.5 shadow-xs sm:px-4 sm:py-4",
              contextMode === "parts"
                ? "border-sky-200 bg-sky-50/80"
                : "border-emerald-200 bg-emerald-50/80"
            )}
          >
            <div className="flex gap-3">
              <span
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-full text-cream shadow-sm",
                  contextMode === "parts" ? "bg-sky-800" : "bg-emerald-800"
                )}
              >
                {contextMode === "parts" ? (
                  <Recycle className="size-4" />
                ) : contextMode === "kitchen" ? (
                  <ChefHat className="size-4" />
                ) : fromAskLeafy || categoryFilters.length > 0 ? (
                  <Sparkles className="size-4" />
                ) : (
                  <Wrench className="size-4" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-emerald-950">
                  {contextMode === "kitchen" && (
                    <>
                      From Leafy Kitchen
                      {focusProductName || ingredientParam ? (
                        <>
                          {" "}
                          · looking for{" "}
                          <span className="font-bold">
                            {focusProductName || ingredientParam}
                          </span>
                        </>
                      ) : null}
                    </>
                  )}
                  {contextMode === "parts" && (
                    <>
                      From Leafy Parts Finder
                      {focusProductName || partParam ? (
                        <>
                          {" "}
                          · ask recyclers for{" "}
                          <span className="font-bold">
                            {focusProductName || partParam}
                          </span>
                        </>
                      ) : (
                        <> · local recyclers &amp; breakers</>
                      )}
                    </>
                  )}
                  {contextMode === "product" &&
                    (fromAskLeafy || categoryFilters.length > 0) && (
                    <>
                      From Ask Leafy
                      {highlightName ? (
                        <>
                          {" "}
                          · matches for{" "}
                          <span className="font-bold">{highlightName}</span>
                        </>
                      ) : (
                        <> · photo categories applied</>
                      )}
                    </>
                  )}
                  {contextMode === "product" &&
                    !fromAskLeafy &&
                    categoryFilters.length === 0 && (
                    <>
                      Focusing on matches for{" "}
                      <span className="font-bold">
                        {highlightName ?? "your selected product"}
                      </span>
                    </>
                  )}
                  {!contextMode && (focusProductName || highlightName) && (
                    <>
                      Looking for{" "}
                      <span className="font-bold">
                        {focusProductName || highlightName}
                      </span>{" "}
                      nearby
                    </>
                  )}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-emerald-900/85 sm:text-sm">
                  {contextMode === "parts"
                    ? "We’ll emphasise nearby options that may carry used or recycled parts. Confirm the part before you go."
                    : contextMode === "kitchen"
                      ? "Stores and markets below are a starting point for this ingredient — ask about fresh or organic options in person."
                      : categoryFilters.length > 0
                        ? "Active filters below come from your Ask Leafy photo — tap × on a chip to remove it."
                        : "Use Check on site or Directions on a card, or browse every local option below."}
                </p>
                {categoryFilters.length > 0 && (
                  <div
                    className="mt-3 flex flex-wrap gap-2"
                    role="group"
                    aria-label="Active Ask Leafy category filters"
                  >
                    {categoryFilters.map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => removeCategoryFilter(id)}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-emerald-700 bg-emerald-800 px-3 py-1.5 text-sm font-medium text-cream shadow-sm transition-colors hover:bg-emerald-900"
                        aria-label={`Remove ${LOCAL_CATEGORY_FILTER_LABELS[id]} filter`}
                      >
                        {LOCAL_CATEGORY_FILTER_LABELS[id]}
                        <X className="size-3.5 opacity-90" aria-hidden />
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={clearCategoryFilters}
                      className="inline-flex min-h-10 items-center rounded-full border border-emerald-200 bg-white/90 px-3 py-1.5 text-sm font-medium text-emerald-950 hover:bg-emerald-50"
                    >
                      Clear filters
                    </button>
                  </div>
                )}
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  {contextMode === "kitchen" && (
                    <Button
                      nativeButton={false}
                      render={<Link href="/kitchen" />}
                      variant="outline"
                      className="h-11 gap-1.5 border-emerald-300/90 bg-white/90 text-emerald-950 sm:h-9"
                    >
                      <Leaf className="size-3.5" />
                      Back to Leafy Kitchen
                    </Button>
                  )}
                  {contextMode === "parts" && (
                    <Button
                      nativeButton={false}
                      render={<Link href="/parts" />}
                      variant="outline"
                      className="h-11 gap-1.5 border-sky-300/90 bg-white/90 text-sky-950 sm:h-9"
                    >
                      <Wrench className="size-3.5" />
                      Back to Parts Finder
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-11 text-emerald-950 sm:h-9"
                    onClick={clearContext}
                  >
                    Browse all local options
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="mt-7 grid gap-3 sm:mt-8 sm:gap-6 lg:grid-cols-5">
          <Card className="border-border/70 bg-white/90 lg:col-span-2">
            <CardHeader className="space-y-1.5 px-3.5 pb-3 sm:px-6 sm:pb-4">
              <CardTitle className="flex items-center gap-2 text-lg sm:text-xl">
                <Navigation className="size-4 text-primary" />
                Your area
              </CardTitle>
              <CardDescription className="text-sm">
                Choose a city (or a one-time location fix) and how far to search.
                Stock is not live on Forest Buddies®.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3.5 px-3.5 pb-4 sm:space-y-4 sm:px-6 sm:pb-6">
              <div>
                <label
                  className="mb-1.5 block text-sm font-medium"
                  htmlFor="local-city"
                >
                  City
                </label>
                <select
                  id="local-city"
                  value={locationId}
                  onChange={(e) => {
                    setLocationId(e.target.value);
                    setGeoCentre(null);
                    setGeoStatus(null);
                  }}
                  className="h-11 w-full rounded-xl border border-input bg-background px-3 py-2.5 text-base focus:outline-none focus:ring-2 focus:ring-ring sm:h-auto"
                >
                  {USER_LOCATION_OPTIONS.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.label} · {loc.region}
                    </option>
                  ))}
                </select>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-10 gap-1.5"
                    onClick={handleUseMyLocation}
                  >
                    <Navigation className="size-3.5" />
                    Use my location
                  </Button>
                  {geoCentre ? (
                    <button
                      type="button"
                      className="text-xs font-medium text-emerald-900 underline-offset-2 hover:underline"
                      onClick={() => {
                        setGeoCentre(null);
                        setGeoStatus(null);
                      }}
                    >
                      Use city centre instead
                    </button>
                  ) : null}
                </div>
                {geoStatus ? (
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    {geoStatus}
                  </p>
                ) : null}
                {geoCentre ? (
                  <p className="mt-1 text-xs font-medium text-emerald-900">
                    Searching from: {geoCentre.label}
                  </p>
                ) : null}
              </div>

              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">Search within</p>
                  <div
                    className="inline-flex rounded-full border border-emerald-200 bg-emerald-50/60 p-0.5"
                    role="group"
                    aria-label="Distance units"
                  >
                    {(["mi", "km"] as const).map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setDistanceUnit(u)}
                        className={cn(
                          "min-h-8 rounded-full px-2.5 text-xs font-semibold uppercase transition-colors",
                          distanceUnit === u
                            ? "bg-emerald-800 text-white"
                            : "text-emerald-950 hover:bg-white/80"
                        )}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {BUY_LOCAL_DISTANCE_OPTIONS_MI.map((mi) => (
                    <button
                      key={mi}
                      type="button"
                      onClick={() => updateMaxMiles(mi)}
                      className={cn(
                        "min-h-11 rounded-full border px-3.5 py-2.5 text-sm font-medium transition-all duration-200 active:scale-[0.98] sm:min-h-0 sm:px-3 sm:py-1.5",
                        maxMiles === mi
                          ? "border-emerald-800 bg-emerald-800 text-white shadow-sm"
                          : "border-emerald-200 bg-emerald-50/80 text-emerald-950 hover:border-emerald-400 hover:bg-emerald-100 hover:shadow-sm"
                      )}
                    >
                      {distanceOptionLabel(mi, distanceUnit)}
                    </button>
                  ))}
                </div>
                <div className="mt-3">
                  <label
                    className="mb-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground"
                    htmlFor="local-radius-slider"
                  >
                    <span>Custom distance</span>
                    <span className="font-medium text-foreground">
                      {distanceOptionLabel(maxMiles, distanceUnit)}
                    </span>
                  </label>
                  <input
                    id="local-radius-slider"
                    type="range"
                    min={BUY_LOCAL_MIN_MILES}
                    max={BUY_LOCAL_MAX_MILES}
                    step={1}
                    value={maxMiles}
                    onChange={(e) => updateMaxMiles(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer accent-emerald-800"
                  />
                  <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
                    <span>
                      {distanceOptionLabel(BUY_LOCAL_MIN_MILES, distanceUnit)}
                    </span>
                    <span>
                      {distanceOptionLabel(BUY_LOCAL_MAX_MILES, distanceUnit)}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <p className="mb-2 text-sm font-medium">Show</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setShowFavouritesOnly(false)}
                    className={cn(
                      "min-h-11 rounded-full border px-3.5 py-2.5 text-sm font-medium transition-all active:scale-[0.98] sm:min-h-0 sm:py-1.5",
                      !showFavouritesOnly
                        ? "border-emerald-800 bg-emerald-800 text-white shadow-sm"
                        : "border-emerald-200 bg-white text-emerald-950 hover:bg-emerald-50"
                    )}
                  >
                    All nearby
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFavouritesOnly(true)}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 py-2.5 text-sm font-medium transition-all active:scale-[0.98] sm:min-h-0 sm:py-1.5",
                      showFavouritesOnly
                        ? "border-rose-700 bg-rose-700 text-white shadow-sm"
                        : "border-rose-200 bg-white text-rose-900 hover:bg-rose-50"
                    )}
                  >
                    <Heart
                      className={cn(
                        "size-3.5",
                        showFavouritesOnly && "fill-current"
                      )}
                    />
                    Favourites
                    {favourites.length > 0 && (
                      <span className="tabular-nums opacity-90">
                        ({favourites.length})
                      </span>
                    )}
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-3 text-sm text-emerald-950 sm:px-4">
                <p className="font-medium">Near {user.label}</p>
                <p className="mt-1 text-emerald-800/85">
                  {storesLoading
                    ? (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-3.5 animate-spin rounded-full border-2 border-emerald-800/30 border-t-emerald-800" />
                        Finding stores…
                      </span>
                    )
                    : showFavouritesOnly
                      ? `${visibleStores.length} store${visibleStores.length === 1 ? "" : "s"} · ${visibleMakers.length} maker${visibleMakers.length === 1 ? "" : "s"} saved nearby`
                      : `${visibleStores.length} store${visibleStores.length === 1 ? "" : "s"} · ${visibleMakers.length} maker${visibleMakers.length === 1 ? "" : "s"} · ${visibleMarkets.length} market${visibleMarkets.length === 1 ? "" : "s"}`}
                  {placesEngine === "hybrid" || placesEngine === "google-places"
                    ? " · Google Maps"
                    : " · map preview"}
                </p>
              </div>

              <ul className="space-y-2 text-sm text-muted-foreground">
                <li className="flex gap-2">
                  <Leaf className="mt-0.5 size-4 shrink-0 text-primary" />
                  Stores, makers, then markets — jump with the chips above
                </li>
                <li className="flex gap-2">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-primary" />
                  Use Directions or Visit website to verify before you travel
                </li>
              </ul>
            </CardContent>
          </Card>

          <LocalStoresMap
            user={user}
            pins={mapPins}
            placesEngine={placesEngine}
            unit={distanceUnit}
            onSelectPin={handleSelectPin}
          />
        </div>

        {/* Nearby stores */}
        <section
          ref={storesSectionRef}
          id="local-stores"
          className="mt-10 scroll-mt-24 sm:mt-12"
        >
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-5">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-800/70">
                1 · Stores
              </p>
              <h2 className="font-heading mt-1 text-2xl font-semibold text-primary sm:text-3xl">
                {contextMode === "parts"
                  ? "Recyclers & nearby shops"
                  : "Check stock in person"}
              </h2>
              <p className="mt-2 text-sm text-muted-foreground sm:text-base">
                {contextMode === "parts"
                  ? "Start with local recyclers and breakers when you can — then confirm the part before you go. Grocery chains may still appear as fallbacks."
                  : "Grocery chains and local shops with distance, store type, and next steps to verify on their site."}
              </p>
            </div>
            {!storesLoading && visibleStores.length > 0 && (
              <Badge className="bg-emerald-800/10 font-normal text-emerald-900">
                {visibleStores.length}{" "}
                {showFavouritesOnly ? "saved nearby" : "nearby"}
              </Badge>
            )}
          </div>

          {voiceBanner && (
            <div
              role="status"
              className="mb-4 rounded-xl border border-emerald-300/90 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-950 shadow-sm sm:px-4"
            >
              <p className="font-medium leading-relaxed">{voiceBanner}</p>
            </div>
          )}

          {storesLoading ? (
            <div
              className="grid gap-4 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3"
              aria-busy="true"
              aria-label="Loading nearby stores"
            >
              {[0, 1, 2].map((i) => (
                <LocalStoreCardSkeleton key={i} />
              ))}
            </div>
          ) : visibleStores.length === 0 ? (
            <LocalEmptyState
              icon={showFavouritesOnly ? Heart : MapPin}
              title={
                showFavouritesOnly
                  ? "No saved stores nearby"
                  : placesGoogleStatus === "zero_results"
                    ? "No Google Maps stores found"
                    : "No places in this range"
              }
              description={
                showFavouritesOnly
                  ? favourites.some((f) => f.kind === "store")
                    ? "You’ve saved stores, but none are in this city or distance. Widen the radius, switch cities, or show all nearby."
                    : "Tap the heart on a store card to save it here for quick access next time."
                  : placesGoogleStatus === "zero_results"
                    ? "No live Maps stores matched in this range. Widen the radius or try another city."
                    : placesGoogleStatus === "not_configured"
                      ? "Google Places isn’t configured yet — add GOOGLE_MAPS_API_KEY (Places API New) for live nearby stores, or widen the search for catalog pins."
                      : "No places in this range — try a larger area or another location."
              }
              country={city.country}
              unit={distanceUnit}
              currentCityId={locationId}
              maxMiles={maxMiles}
              onExpandRadius={updateMaxMiles}
              onSelectCity={(id) => {
                setLocationId(id);
                setGeoCentre(null);
              }}
              secondaryAction={
                showFavouritesOnly
                  ? {
                      label: "Show all nearby stores",
                      onClick: () => setShowFavouritesOnly(false),
                    }
                  : hasContext
                    ? {
                        label: "Browse all local options",
                        onClick: clearContext,
                      }
                    : undefined
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visibleStores.map((store) => (
                <LocalStoreCard
                  key={store.id}
                  store={store}
                  country={city.country}
                  unit={distanceUnit}
                  focusLabel={focusProductName}
                  markerIndex={markerIndexById.get(store.id)}
                  saved={favouriteStoreIds.has(store.id)}
                  highlighted={voiceHighlightId === store.id}
                  onToggleFavourite={() => handleToggleStoreFavourite(store)}
                />
              ))}
            </div>
          )}
        </section>

        {/* Eco makers */}
        <section
          ref={makersSectionRef}
          id="local-makers"
          className="mt-12 scroll-mt-24 sm:mt-14"
        >
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-5">
            <div className="max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-800/70">
                2 · Makers
              </p>
              <h2 className="font-heading mt-1 text-2xl font-semibold text-primary sm:text-3xl">
                Eco businesses near you
              </h2>
              <p className="mt-2 text-sm text-muted-foreground sm:text-base">
                Independent makers with the same distance and next steps as big
                stores — View maker, Directions, or Visit website.
              </p>
            </div>
            {visibleMakers.length > 0 && (
              <Badge className="bg-emerald-800/10 font-normal text-emerald-900">
                {visibleMakers.length}{" "}
                {showFavouritesOnly ? "saved nearby" : "nearby"}
              </Badge>
            )}
          </div>
          {visibleMakers.length === 0 ? (
            <LocalEmptyState
              icon={showFavouritesOnly ? Heart : HeartHandshake}
              title={
                showFavouritesOnly
                  ? "No saved makers nearby"
                  : "No places in this range"
              }
              description={
                showFavouritesOnly
                  ? favourites.some((f) => f.kind === "maker")
                    ? "Your saved makers aren’t in this city or distance. Widen the search, try another city, or show all nearby."
                    : "Tap the heart on a maker card to save refill shops, studios, and producers you like."
                  : "No places in this range — try a larger area or another location."
              }
              country={city.country}
              unit={distanceUnit}
              currentCityId={locationId}
              maxMiles={maxMiles}
              onExpandRadius={updateMaxMiles}
              onSelectCity={(id) => {
                setLocationId(id);
                setGeoCentre(null);
              }}
              secondaryAction={
                showFavouritesOnly
                  ? {
                      label: "Show all nearby makers",
                      onClick: () => setShowFavouritesOnly(false),
                    }
                  : undefined
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visibleMakers.map(({ maker, distanceMi }) => (
                <LocalMakerCard
                  key={maker.id}
                  maker={maker}
                  distanceMi={distanceMi}
                  country={city.country}
                  unit={distanceUnit}
                  from={user}
                  markerIndex={markerIndexById.get(maker.id)}
                  saved={favouriteMakerIds.has(maker.id)}
                  highlighted={voiceHighlightId === maker.id}
                  onToggleFavourite={() =>
                    handleToggleMakerFavourite(maker.id, maker.name)
                  }
                />
              ))}
            </div>
          )}
        </section>

        {/* Markets */}
        <section
          ref={marketsSectionRef}
          id="local-markets"
          className="mt-12 scroll-mt-24 sm:mt-14"
        >
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-5">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-lime-800/70">
                3 · Markets
              </p>
              <h2 className="font-heading mt-1 text-2xl font-semibold text-primary sm:text-3xl">
                Open markets &amp; farmers markets
              </h2>
              <p className="mt-2 text-sm text-muted-foreground sm:text-base">
                Curated nearby markets with typical days and hours. Availability
                is variable — confirm on the day before you travel.
              </p>
            </div>
            {!showFavouritesOnly && visibleMarkets.length > 0 ? (
              <Badge className="bg-lime-800/10 font-normal text-lime-950">
                {visibleMarkets.length} nearby
              </Badge>
            ) : null}
          </div>
          {showFavouritesOnly ? (
            <LocalEmptyState
              icon={Tent}
              title="Markets aren’t in Saved yet"
              description="Favourites currently cover stores and makers. Clear the Favourites filter to browse open markets nearby."
              country={city.country}
              unit={distanceUnit}
              currentCityId={locationId}
              maxMiles={maxMiles}
              secondaryAction={{
                label: "Show all nearby",
                onClick: () => setShowFavouritesOnly(false),
              }}
            />
          ) : visibleMarkets.length === 0 ? (
            <LocalEmptyState
              icon={Tent}
              title="No places in this range"
              description="No places in this range — try a larger area or another location."
              country={city.country}
              unit={distanceUnit}
              currentCityId={locationId}
              maxMiles={maxMiles}
              onExpandRadius={updateMaxMiles}
              onSelectCity={(id) => {
                setLocationId(id);
                setGeoCentre(null);
              }}
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visibleMarkets.map(({ market, distanceMi }) => (
                <LocalMarketCard
                  key={market.id}
                  market={market}
                  distanceMi={distanceMi}
                  country={city.country}
                  unit={distanceUnit}
                  from={user}
                />
              ))}
            </div>
          )}
        </section>

        {/* Saved favourites overview */}
        <section
          id="local-favourites"
          className="mt-12 scroll-mt-24 sm:mt-14"
        >
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-5">
            <div className="max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-rose-800/70">
                Saved
              </p>
              <h2 className="font-heading mt-1 text-2xl font-semibold text-primary sm:text-3xl">
                Your favourites
              </h2>
              <p className="mt-2 text-sm text-muted-foreground sm:text-base">
                Stores and makers you heart — kept on this device for quick
                revisits. Filter above to show only favourites nearby.
              </p>
            </div>
            {favourites.length > 0 && (
              <Badge className="bg-rose-100 font-normal text-rose-900">
                {favourites.length} saved
              </Badge>
            )}
          </div>

          {favourites.length === 0 ? (
            <LocalEmptyState
              icon={Heart}
              title="No favourites yet"
              description="Tap the heart on any store or maker card to save it. Your list stays on this device — handy when you shop the same neighbourhood again."
              country={city.country}
              unit={distanceUnit}
              currentCityId={locationId}
              maxMiles={maxMiles}
              secondaryAction={{
                label: "Browse stores nearby",
                onClick: () => {
                  setShowFavouritesOnly(false);
                  storesSectionRef.current?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  });
                },
              }}
            />
          ) : (
            <div className="space-y-3">
              <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {favourites.map((fav) => {
                  const inRange =
                    fav.kind === "store"
                      ? nearbyStores.some((s) => s.id === fav.id)
                      : makers.some((m) => m.maker.id === fav.id);
                  return (
                    <li
                      key={`${fav.kind}-${fav.id}`}
                      className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-border/70 bg-white px-3.5 py-3 shadow-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {fav.name}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {fav.kind === "store" ? "Store" : "Maker"}
                          {inRange
                            ? " · nearby now"
                            : " · outside current filters"}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          className="h-11 px-3 text-xs sm:h-8"
                          onClick={() => {
                            setShowFavouritesOnly(true);
                            if (!inRange && maxMiles < BUY_LOCAL_MAX_MILES) {
                              updateMaxMiles(BUY_LOCAL_MAX_MILES);
                            }
                            const target =
                              fav.kind === "store"
                                ? storesSectionRef
                                : makersSectionRef;
                            window.setTimeout(() => {
                              target.current?.scrollIntoView({
                                behavior: "smooth",
                                block: "start",
                              });
                              handleSelectPin(fav.id);
                            }, 50);
                          }}
                        >
                          View
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-11 text-rose-700 sm:size-9"
                          aria-label={`Remove ${fav.name} from favourites`}
                          onClick={() => {
                            toggleLocalFavourite({
                              kind: fav.kind,
                              id: fav.id,
                              name: fav.name,
                            });
                            showSuccess("Removed from favourites", fav.name);
                          }}
                        >
                          <Heart className="size-4 fill-current" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {!showFavouritesOnly && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 w-full sm:h-9 sm:w-auto"
                  onClick={() => setShowFavouritesOnly(true)}
                >
                  <Heart className="size-3.5" />
                  Show only favourites nearby
                </Button>
              )}
            </div>
          )}
        </section>

        {/* Products */}
        <section
          ref={productsSectionRef}
          id="local-products"
          className="mt-12 scroll-mt-24 sm:mt-14"
        >
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-5">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-800/70">
                3 · Products
              </p>
              <h2 className="font-heading mt-1 text-2xl font-semibold text-primary sm:text-3xl">
                Buy online or check locally
              </h2>
              <p className="mt-2 text-sm text-muted-foreground sm:text-base">
                Two clear paths per product — partner checkout when you need it
                now, or nearby stores when you&apos;d rather shop in person.
              </p>
            </div>
            {listings.length > 0 && (
              <Badge className="bg-emerald-800/10 font-normal text-emerald-900">
                {Math.min(listings.length, 12)} shown
              </Badge>
            )}
          </div>

          {listings.length === 0 ? (
            <Card className="border-dashed border-emerald-200/80 bg-emerald-50/30">
              <CardContent className="flex flex-col items-center px-3.5 py-10 text-center sm:py-12">
                <span className="mb-3 flex size-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-900">
                  <ShoppingBag className="size-5" />
                </span>
                <p className="font-medium">No local products in range</p>
                <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                  Expand your radius, try a nearby zero-waste shop, or browse
                  the marketplace for more eco options.
                </p>
                <div className="mt-4 flex w-full max-w-sm flex-col gap-2 sm:flex-row sm:justify-center">
                  {nextExpandMiles(maxMiles) != null && (
                    <Button
                      type="button"
                      className="h-11 sm:h-10"
                      onClick={() => {
                        const next = nextExpandMiles(maxMiles);
                        if (next != null) updateMaxMiles(next);
                      }}
                    >
                      Expand to{" "}
                      {distanceOptionLabel(
                        nextExpandMiles(maxMiles)!,
                        distanceUnit
                      )}
                    </Button>
                  )}
                  <Button
                    className="h-11 sm:h-10"
                    variant="outline"
                    nativeButton={false}
                    render={<Link href="/marketplace" />}
                  >
                    Browse marketplace
                  </Button>
                </div>
                {zeroWasteSuggestions.length > 0 ? (
                  <div className="mt-6 w-full max-w-md text-left">
                    <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800/80">
                      Closest zero-waste shops
                    </p>
                    <ul className="mt-2 space-y-2">
                      {zeroWasteSuggestions.map((store) => (
                        <li
                          key={store.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/90 bg-white/90 px-3.5 py-3"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-primary">
                              {store.name}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {store.city} ·{" "}
                              {formatDistance(store.distanceMi, distanceUnit)}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            className="shrink-0 gap-1"
                            nativeButton={false}
                            render={
                              <a
                                href={store.directionsUrl || store.mapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                              />
                            }
                          >
                            <Navigation className="size-3.5" />
                            Directions
                          </Button>
                        </li>
                      ))}
                    </ul>
                    <Button
                      type="button"
                      variant="ghost"
                      className="mt-2 h-10 w-full text-emerald-950 sm:h-9"
                      onClick={() => {
                        storesSectionRef.current?.scrollIntoView({
                          behavior: "smooth",
                          block: "start",
                        });
                      }}
                    >
                      View all nearby stores
                    </Button>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
              {listings.slice(0, 12).map(({ maker, product, distanceMi }) => {
                const isOnlineOpen = onlineProductId === product.id;
                return (
                  <Card
                    key={`${maker.id}-${product.id}`}
                    className={`border bg-white transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                      productParam === product.id
                        ? "border-emerald-400 ring-2 ring-emerald-200"
                        : "border-border/70"
                    }`}
                  >
                    <CardHeader className="px-3.5 pb-2 sm:px-6">
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant="outline">{product.category}</Badge>
                        <span className="text-xs font-medium text-emerald-800">
                          Maker {formatDistance(distanceMi, distanceUnit)} away
                        </span>
                      </div>
                      {productParam === product.id && (
                        <Badge className="mt-2 w-fit bg-emerald-800 text-white">
                          From your photo match
                        </Badge>
                      )}
                      <CardTitle className="mt-2 text-lg">{product.name}</CardTitle>
                      <CardDescription className="line-clamp-2">
                        {product.description}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3 px-3.5 sm:px-6">
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Store className="size-3.5 text-primary" />
                        Listed with {maker.name}
                      </p>
                      <div className="flex flex-col gap-2">
                        <Button
                          className="h-11 w-full justify-center gap-2 shadow-sm transition-transform active:scale-[0.98] sm:h-9"
                          onClick={() => scrollToStores(product.name)}
                        >
                          <MapPin className="size-3.5" />
                          Find nearby stores
                        </Button>
                        <Button
                          variant={isOnlineOpen ? "secondary" : "outline"}
                          className="h-11 w-full justify-center gap-2 transition-transform active:scale-[0.98] sm:h-9"
                          onClick={() =>
                            setOnlineProductId(isOnlineOpen ? null : product.id)
                          }
                        >
                          <ShoppingBag className="size-3.5" />
                          {isOnlineOpen ? "Hide online options" : "Buy Online"}
                        </Button>
                      </div>
                      {isOnlineOpen && (
                        <div className="rounded-xl border border-border/60 bg-muted/30 p-3">
                          <ProductPartnerLinks product={product} compact />
                          <div className="mt-3 flex flex-col gap-2 border-t border-border/50 pt-3 sm:flex-row sm:items-center sm:justify-between">
                            <span className="font-heading text-lg font-semibold tabular-nums text-primary">
                              ${product.price.toFixed(2)}
                              <span className="ml-1 text-xs font-normal text-muted-foreground">
                                on Forest Buddies
                              </span>
                            </span>
                            <Button
                              className="h-11 sm:h-9"
                              onClick={() => handleAdd(product.id, product)}
                            >
                              {addedId === product.id ? "Added!" : "Add to cart"}
                            </Button>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </section>

        <Card className="mt-12 border-emerald-200 bg-gradient-to-br from-emerald-50 via-cream to-sky-50/40 sm:mt-14">
          <CardHeader className="px-3.5 text-center sm:px-6">
            <CardTitle className="text-xl text-emerald-950 sm:text-2xl">
              Shop closer, travel smarter
            </CardTitle>
            <CardDescription className="mx-auto max-w-lg text-emerald-900/80">
              Buying nearby can cut shipping miles. Use Directions and Visit
              website on any card when you&apos;re ready to go.
            </CardDescription>
          </CardHeader>
          <CardFooter className="flex flex-col justify-center gap-2 border-t-0 bg-transparent px-3.5 sm:flex-row sm:px-6">
            <Button
              className="h-11 w-full sm:h-9 sm:w-auto"
              nativeButton={false}
              render={<Link href="/marketplace" />}
            >
              Browse full marketplace
            </Button>
            <Button
              variant="outline"
              className="h-11 w-full sm:h-9 sm:w-auto"
              nativeButton={false}
              render={<Link href="#local-markets" />}
            >
              Browse markets
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}

