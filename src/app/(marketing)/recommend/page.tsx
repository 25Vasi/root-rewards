"use client";

import {
  Camera,
  Ear,
  ImagePlus,
  Keyboard,
  Loader2,
  MapPin,
  MessageSquareText,
  Mic,
  Navigation,
  RotateCcw,
  Sparkles,
  Square,
  Store,
  Trees,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from "react";

import { MarketplaceBrandBadge } from "@/components/brand/brand-mark";
import {
  AskLeafyExamples,
  type AskLeafyExample,
} from "@/components/recommend/ask-leafy-examples";
import { AskLeafyHowItWorks } from "@/components/recommend/ask-leafy-how-it-works";
import { AskLeafyPhotoPickerHint } from "@/components/recommend/ask-leafy-photo-picker-hint";
import {
  AskLeafyLoadingPanel,
  VISION_PROGRESS_STAGES,
  type VisionProgressStage,
} from "@/components/recommend/ask-leafy-loading";
import {
  AskLeafyDisclaimer,
  AskLeafyNextSteps,
} from "@/components/recommend/ask-leafy-next-steps";
import { AskLeafyResultCards } from "@/components/recommend/ask-leafy-result-cards";
import { AskLeafySectionNav } from "@/components/recommend/ask-leafy-section-nav";
import { AskLeafySenderNote } from "@/components/recommend/ask-leafy-sender-note";
import { AskLeafyShareButton } from "@/components/recommend/ask-leafy-share-button";
import { AskLeafySharePrivacyNote } from "@/components/recommend/ask-leafy-share-privacy-note";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PartnerOutboundButton } from "@/components/affiliate/PartnerOutboundButton";
import { LocalAvailabilityBadge } from "@/components/local/local-availability-badge";
import { NearbyPlacesStoreCard } from "@/components/local/nearby-places-store-card";
import { ProductPartnerLinks } from "@/components/product/product-partner-links";
import { useAppToast } from "@/components/ui/app-toast";
import { VoiceNavControl } from "@/components/voice/voice-nav-control";
import { useCart } from "@/contexts/cart-context";
import {
  buildAskLeafyBuyLocalHref,
  isEcoProductVision,
  isZeroWastePick,
  mapVisionToLocalCategories,
  rankNearbyStoresForEco,
} from "@/lib/ask-leafy-local-bridge";
import {
  clearAskLeafySession,
  compressAskLeafyPreview,
  loadAskLeafySession,
  saveAskLeafySession,
  serializePicks,
  visionFromPersisted,
} from "@/lib/ask-leafy-session";
import {
  hydrateVisionFromShare,
  parseAskLeafyShareParams,
} from "@/lib/ask-leafy-share";
import {
  VOICE_COMMAND_HINTS,
  buildLeafySpeechScript,
  isSpeechRecognitionSupported,
  loadAutoSpeakPreference,
  loadListenAfterSpeakPreference,
  matchProductBySpokenName,
  parseVoiceCommand,
  saveAutoSpeakPreference,
  saveListenAfterSpeakPreference,
  speakFeedback,
  speakText,
  startListening,
  stopSpeaking,
  unlockSpeechSynthesis,
  type SpeechRecognitionHandle,
} from "@/lib/leafy-voice";
import {
  DISTANCE_OPTIONS_MI,
  STOCK_SIMULATION_DISCLAIMER,
  STORE_FILTER_OPTIONS,
  USER_LOCATION_OPTIONS,
  distanceOptionLabel,
  filterStoresByBucket,
  findLocalStoresForProducts,
  formatDistance,
  getLocationOption,
  type LocalStoreMatch,
  type NearbyStore,
  type StoreFilterBucket,
} from "@/lib/local-commerce";
import {
  getLocalFavourites,
  subscribeLocalFavourites,
  toggleLocalFavourite,
} from "@/lib/local-favourites";
import {
  recommendProductsAsync,
  type ProductRecommendation,
  type RecommendResult,
} from "@/lib/recommendation-agent";
import { consumeRateLimit } from "@/lib/rate-limit";
import { cn } from "@/lib/utils";
import {
  handleSiteVoiceTranscript,
  isSiteNavigationCommand,
} from "@/lib/voice-nav";
import {
  VISION_DEMO_HINTS,
  classifyPhotoAsync,
  type VisionResult,
} from "@/lib/vision-agent";
import type { Product } from "@/types";

function smoothScrollBehavior(): ScrollBehavior {
  if (typeof window === "undefined") return "smooth";
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
}

type AskMode = "text" | "vision";

export default function RecommendPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-5xl px-4 py-14 text-muted-foreground">
          Loading Ask Leafy…
        </div>
      }
    >
      <RecommendPageInner />
    </Suspense>
  );
}

function RecommendPageInner() {
  const { addToCart } = useCart();
  const { showSuccess } = useAppToast();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const queryRef = useRef<HTMLTextAreaElement>(null);
  const photoFileRef = useRef<File | null>(null);
  const resultsSectionRef = useRef<HTMLDivElement>(null);
  const loadingSectionRef = useRef<HTMLDivElement>(null);
  const voiceDetailsRef = useRef<HTMLDetailsElement>(null);
  const visionProgressTimersRef = useRef<number[]>([]);

  const [mode, setMode] = useState<AskMode>("text");
  const [query, setQuery] = useState("");
  const [budget, setBudget] = useState("50");
  const [listening, setListening] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [listenAfterSpeak, setListenAfterSpeak] = useState(true);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [interimHeard, setInterimHeard] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);
  const [visionProgress, setVisionProgress] =
    useState<VisionProgressStage | null>(null);
  const [result, setResult] = useState<RecommendResult | null>(null);
  const [vision, setVision] = useState<VisionResult | null>(null);
  const [addedId, setAddedId] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const listenHandleRef = useRef<SpeechRecognitionHandle | null>(null);
  const picksRef = useRef<ProductRecommendation[]>([]);
  const modeRef = useRef<AskMode>("text");
  const resultRef = useRef<RecommendResult | null>(null);
  const visionRef = useRef<VisionResult | null>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileSize, setFileSize] = useState<number | undefined>();
  const [visionNote, setVisionNote] = useState("");
  const [visionError, setVisionError] = useState<string | null>(null);
  const [visionReady, setVisionReady] = useState<"unknown" | "grok" | "mock">(
    "unknown"
  );
  const [selectedExampleId, setSelectedExampleId] = useState<string | null>(
    null
  );
  const [queryHighlight, setQueryHighlight] = useState(false);
  const [voiceClientReady, setVoiceClientReady] = useState(false);
  const queryHighlightTimerRef = useRef<number | null>(null);

  const [showLocal, setShowLocal] = useState(false);
  const [locationId, setLocationId] = useState(USER_LOCATION_OPTIONS[0].id);
  const [maxMiles, setMaxMiles] =
    useState<(typeof DISTANCE_OPTIONS_MI)[number]>(50);
  const [localMatches, setLocalMatches] = useState<LocalStoreMatch[] | null>(
    null
  );
  const [nearbyStores, setNearbyStores] = useState<NearbyStore[] | null>(null);
  const [placesEngine, setPlacesEngine] = useState<
    | "unknown"
    | "mock"
    | "hybrid"
    | "forest-buddies"
    | "google-places"
    | "not_configured"
    | "error"
    | "zero_results"
  >("unknown");
  const [placesGoogleStatus, setPlacesGoogleStatus] = useState<
    "ok" | "not_configured" | "error" | "zero_results" | null
  >(null);
  const [placesGoogleMessage, setPlacesGoogleMessage] = useState<string | null>(
    null
  );
  const [findingStores, setFindingStores] = useState(false);
  const [geoOverride, setGeoOverride] = useState<{
    lat: number;
    lng: number;
    label: string;
  } | null>(null);
  const [favouriteStoreIds, setFavouriteStoreIds] = useState<Set<string>>(
    () => new Set()
  );
  const [storeFilter, setStoreFilter] = useState<StoreFilterBucket>("all");
  /** Recipient opened a share link — original photo omitted for privacy */
  const [sharedWithoutPhoto, setSharedWithoutPhoto] = useState(false);
  /** Optional plain-text note from the share link sender */
  const [senderNote, setSenderNote] = useState<string | null>(null);
  /** True only on first open of a share URL (not session restore) */
  const [fromShareLink, setFromShareLink] = useState(false);
  const [sessionHydrated, setSessionHydrated] = useState(false);
  const sessionHydrateRef = useRef(false);
  const autoNearbyFromShareRef = useRef(false);
  /** Last compressed preview that successfully fit in storage */
  const compressedPreviewRef = useRef<string | null>(null);
  const persistGenerationRef = useRef(0);
  /** Cleared on Start over / Remove photo so effect cleanup cannot re-save */
  const allowPersistRef = useRef(true);
  const activeLocation = getLocationOption(locationId);

  useEffect(() => {
    function syncFavourites() {
      setFavouriteStoreIds(
        new Set(
          getLocalFavourites()
            .filter((f) => f.kind === "store")
            .map((f) => f.id)
        )
      );
    }
    syncFavourites();
    return subscribeLocalFavourites(syncFavourites);
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    setAutoSpeak(loadAutoSpeakPreference());
    setListenAfterSpeak(loadListenAfterSpeakPreference());
    setVoiceClientReady(true);
    return () => {
      listenHandleRef.current?.stop();
      stopSpeaking();
      if (queryHighlightTimerRef.current != null) {
        window.clearTimeout(queryHighlightTimerRef.current);
      }
      for (const id of visionProgressTimersRef.current) {
        window.clearTimeout(id);
      }
      visionProgressTimersRef.current = [];
    };
  }, []);

  // Restore share-link payload or last photo-match session (client-only)
  useEffect(() => {
    if (sessionHydrateRef.current) return;
    sessionHydrateRef.current = true;

    const parsed = parseAskLeafyShareParams(searchParams);
    if (parsed.question) {
      setQuery((prev) => (prev.trim() ? prev : parsed.question));
    }

    if (parsed.hasMatchPayload) {
      const sharedVision = hydrateVisionFromShare(parsed);
      if (sharedVision) {
        setMode("vision");
        setVision(sharedVision);
        setSharedWithoutPhoto(true);
        setFromShareLink(true);
        setSenderNote(parsed.senderNote);
        setPreviewUrl(null);
        setFileName(null);
        photoFileRef.current = null;
        if (parsed.cityId) setLocationId(parsed.cityId);
        if (
          parsed.maxMiles != null &&
          DISTANCE_OPTIONS_MI.includes(
            parsed.maxMiles as (typeof DISTANCE_OPTIONS_MI)[number]
          )
        ) {
          setMaxMiles(parsed.maxMiles as (typeof DISTANCE_OPTIONS_MI)[number]);
        }
        setSessionHydrated(true);
        return;
      }
    }

    // Note-only deep link (rare): still surface q/note without matches
    if (parsed.senderNote) {
      setSenderNote(parsed.senderNote);
    }

    const snap = loadAskLeafySession();
    if (snap) {
      const restored = visionFromPersisted(snap);
      setMode("vision");
      setVision(restored);
      setSharedWithoutPhoto(Boolean(snap.sharedWithoutPhoto));
      if (snap.previewDataUrl) {
        compressedPreviewRef.current = snap.previewDataUrl;
        setPreviewUrl(snap.previewDataUrl);
      }
      if (snap.fileName) setFileName(snap.fileName);
      if (snap.visionNote) setVisionNote(snap.visionNote);
      if (snap.query) setQuery((prev) => (prev.trim() ? prev : snap.query!));
      if (snap.locationId) setLocationId(snap.locationId);
      if (
        DISTANCE_OPTIONS_MI.includes(
          snap.maxMiles as (typeof DISTANCE_OPTIONS_MI)[number]
        )
      ) {
        setMaxMiles(snap.maxMiles as (typeof DISTANCE_OPTIONS_MI)[number]);
      }
      if (snap.storeFilter) setStoreFilter(snap.storeFilter);
      if (snap.showLocal) setShowLocal(true);
      if (snap.nearbyStores) setNearbyStores(snap.nearbyStores);
      if (snap.placesEngine) {
        setPlacesEngine(
          snap.placesEngine as
            | "mock"
            | "hybrid"
            | "forest-buddies"
            | "google-places"
            | "not_configured"
            | "error"
            | "zero_results"
        );
      }
      if (snap.placesGoogleStatus) {
        setPlacesGoogleStatus(snap.placesGoogleStatus);
      }
      if (snap.placesGoogleMessage) {
        setPlacesGoogleMessage(snap.placesGoogleMessage);
      }
    }
    setSessionHydrated(true);
  }, [searchParams]);

  // Persist last photo-match so Buy Local / cart / back restores results.
  // Do not cancel in-flight saves on unmount (that raced navigation). Flush a
  // sync snapshot on pagehide / tab hide so bfcache and hard navigations keep state.
  useEffect(() => {
    if (!sessionHydrated || mode !== "vision" || !vision) return;

    allowPersistRef.current = true;
    const generation = ++persistGenerationRef.current;

    const buildPayload = (previewDataUrl: string | null) => ({
      mode: "vision" as const,
      query,
      visionNote,
      fileName,
      previewDataUrl: sharedWithoutPhoto ? null : previewDataUrl,
      summary: vision.summary,
      labels: vision.labels,
      categoryHint: vision.categoryHint,
      productIds: vision.productIds,
      picks: serializePicks(vision.picks),
      engine: vision.engine,
      confidence: vision.confidence,
      sourceName: vision.sourceName,
      fallback: vision.fallback,
      fallbackReason: vision.fallbackReason,
      locationId,
      maxMiles,
      storeFilter,
      showLocal,
      nearbyStores,
      placesEngine,
      placesGoogleStatus,
      placesGoogleMessage,
      sharedWithoutPhoto,
    });

    const flushSync = () => {
      if (!allowPersistRef.current) return;
      if (mode !== "vision" || !vision) return;
      const preview =
        sharedWithoutPhoto
          ? null
          : compressedPreviewRef.current ??
            (previewUrl?.startsWith("data:") && previewUrl.length <= 48_000
              ? previewUrl
              : null);
      saveAskLeafySession(buildPayload(preview));
    };

    void (async () => {
      let previewDataUrl: string | null = compressedPreviewRef.current;
      if (!sharedWithoutPhoto && previewUrl) {
        if (previewUrl.startsWith("data:") && previewUrl.length <= 48_000) {
          previewDataUrl = previewUrl;
        } else if (
          previewUrl.startsWith("data:") ||
          previewUrl.startsWith("blob:")
        ) {
          previewDataUrl =
            (await compressAskLeafyPreview(previewUrl)) ?? previewDataUrl;
        }
      } else if (sharedWithoutPhoto) {
        previewDataUrl = null;
      }

      // Only skip if a newer state-change effect superseded this one — never
      // skip solely because the component unmounted mid-compress.
      if (generation !== persistGenerationRef.current) return;
      if (!allowPersistRef.current) return;

      if (previewDataUrl) compressedPreviewRef.current = previewDataUrl;
      saveAskLeafySession(buildPayload(previewDataUrl));
    })();

    const onPageHide = () => flushSync();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushSync();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      // bfcache restore: React state is usually intact; if storage was the
      // source of truth after a soft wipe, re-apply from disk. Also backfill
      // nearby stores when matches survived but stores did not.
      if (!event.persisted) return;
      const snap = loadAskLeafySession();
      if (!snap) return;
      allowPersistRef.current = true;
      if (!vision) {
        setMode("vision");
        setVision(visionFromPersisted(snap));
        setSharedWithoutPhoto(Boolean(snap.sharedWithoutPhoto));
        if (snap.previewDataUrl) {
          compressedPreviewRef.current = snap.previewDataUrl;
          setPreviewUrl(snap.previewDataUrl);
        }
        if (snap.fileName) setFileName(snap.fileName);
      }
      if (snap.nearbyStores && (!nearbyStores || nearbyStores.length === 0)) {
        setNearbyStores(snap.nearbyStores);
      }
      if (snap.showLocal) setShowLocal(true);
      if (snap.locationId) setLocationId(snap.locationId);
      if (
        DISTANCE_OPTIONS_MI.includes(
          snap.maxMiles as (typeof DISTANCE_OPTIONS_MI)[number]
        )
      ) {
        setMaxMiles(snap.maxMiles as (typeof DISTANCE_OPTIONS_MI)[number]);
      }
      if (snap.storeFilter) setStoreFilter(snap.storeFilter);
    };

    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", onPageShow);

    return () => {
      // Flush once more on cleanup (navigating to Buy Local / cart) so we
      // never rely only on the async compress path finishing after unmount.
      flushSync();
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [
    sessionHydrated,
    mode,
    vision,
    previewUrl,
    sharedWithoutPhoto,
    query,
    visionNote,
    fileName,
    locationId,
    maxMiles,
    storeFilter,
    showLocal,
    nearbyStores,
    placesEngine,
    placesGoogleStatus,
    placesGoogleMessage,
  ]);

  useEffect(() => {
    if (
      (listening || dictating || speaking || voiceError) &&
      voiceDetailsRef.current
    ) {
      voiceDetailsRef.current.open = true;
    }
  }, [listening, dictating, speaking, voiceError]);

  // Share-link recipients: re-run nearest stores once matches are hydrated
  useEffect(() => {
    if (!sessionHydrated || !fromShareLink || !vision) return;
    if (autoNearbyFromShareRef.current) return;
    if (vision.productIds.length === 0) return;
    autoNearbyFromShareRef.current = true;
    void (async () => {
      setFindingStores(true);
      setShowLocal(true);
      try {
        const res = await fetch("/api/places/nearby", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            locationId,
            maxMiles,
            productIds: vision.productIds,
            productNames: vision.picks.map((p) => p.product.name),
            categoryHint: vision.categoryHint,
            labels: vision.labels.map((l) => l.label),
            limit: 6,
          }),
        });
        const data = (await res.json()) as {
          stores?: NearbyStore[];
          engine?: string;
          googleStatus?: "ok" | "not_configured" | "error" | "zero_results";
          googleMessage?: string;
        };
        if (!res.ok) return;
        setNearbyStores(data.stores ?? []);
        if (
          data.engine === "hybrid" ||
          data.engine === "mock" ||
          data.engine === "forest-buddies" ||
          data.engine === "google-places" ||
          data.engine === "not_configured" ||
          data.engine === "error" ||
          data.engine === "zero_results"
        ) {
          setPlacesEngine(data.engine);
        }
        if (data.googleStatus) setPlacesGoogleStatus(data.googleStatus);
        if (data.googleMessage) setPlacesGoogleMessage(data.googleMessage);
      } catch {
        // Keep matches visible even if Places fails for the recipient
      } finally {
        setFindingStores(false);
      }
    })();
  }, [sessionHydrated, fromShareLink, vision, locationId, maxMiles]);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/vision/analyze")
      .then((r) => r.json())
      .then((data: { engine?: string }) => {
        if (cancelled) return;
        setVisionReady(data.engine === "grok-vision" ? "grok" : "mock");
      })
      .catch(() => {
        if (!cancelled) setVisionReady("mock");
      });
    void fetch("/api/places/nearby")
      .then((r) => r.json())
      .then(
        (data: {
          configured?: boolean;
          engine?: string;
          googleStatus?: "ok" | "not_configured" | "error" | "zero_results";
        }) => {
          if (cancelled) return;
          if (data.configured) {
            setPlacesEngine("google-places");
            setPlacesGoogleStatus(data.googleStatus ?? "ok");
            setPlacesGoogleMessage(null);
          } else {
            setPlacesEngine("not_configured");
            setPlacesGoogleStatus("not_configured");
            setPlacesGoogleMessage(
              "Google Places isn’t configured yet. Add GOOGLE_MAPS_API_KEY (Places API New) on the server to show live shops near you."
            );
          }
        }
      )
      .catch(() => {
        if (!cancelled) {
          setPlacesEngine("not_configured");
          setPlacesGoogleStatus("not_configured");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activePicks: ProductRecommendation[] =
    mode === "vision" && vision ? vision.picks : (result?.picks ?? []);
  const productIdsForLocal =
    mode === "vision" && vision
      ? vision.productIds
      : (result?.picks.map((p) => p.product.id) ?? []);

  picksRef.current = activePicks;
  modeRef.current = mode;
  resultRef.current = result;
  visionRef.current = vision;

  function leafyReplyScript(
    nextResult: RecommendResult | null = result,
    nextVision: VisionResult | null = vision
  ): string | null {
    if (nextVision) {
      return buildLeafySpeechScript({
        message: nextVision.summary,
        picks: nextVision.picks.map((p) => ({
          name: p.product.name,
          price: p.product.price,
          reason: `${Math.round(p.score)} percent match`,
        })),
        includeVoiceHint: true,
      });
    }
    if (nextResult) {
      return buildLeafySpeechScript({
        message: nextResult.message,
        picks: nextResult.picks.map((p) => ({
          name: p.product.name,
          price: p.product.price,
        })),
        includeVoiceHint: true,
      });
    }
    return null;
  }

  function speakLeafyReply(
    nextResult: RecommendResult | null = result,
    nextVision: VisionResult | null = vision,
    opts?: { listenAfter?: boolean }
  ) {
    const script = leafyReplyScript(nextResult, nextVision);
    if (!script) {
      setVoiceError("Ask Leafy a question first — then tap Speak.");
      return;
    }
    unlockSpeechSynthesis();
    listenHandleRef.current?.stop();
    setListening(false);
    setInterimHeard(null);
    setVoiceError(null);
    setVoiceStatus("Leafy is speaking…");
    const shouldListenAfter =
      opts?.listenAfter ?? (listenAfterSpeak && isSpeechRecognitionSupported());
    speakText(script, {
      onStart: () => setSpeaking(true),
      onEnd: () => {
        setSpeaking(false);
        setVoiceStatus(
          shouldListenAfter
            ? "Your turn — say Add to cart, or Add pick 2…"
            : null
        );
        if (shouldListenAfter) {
          window.setTimeout(() => startVoiceListen({ forCommands: true }), 350);
        }
      },
      onError: (message) => {
        setSpeaking(false);
        setVoiceStatus(null);
        setVoiceError(message);
      },
    });
  }

  function stopLeafyVoice() {
    listenHandleRef.current?.stop();
    listenHandleRef.current = null;
    stopSpeaking();
    setListening(false);
    setDictating(false);
    setSpeaking(false);
    setVoiceStatus(null);
    setInterimHeard(null);
  }

  function confirmAdded(product: Product) {
    addToCart(product);
    setAddedId(product.id);
    window.setTimeout(() => setAddedId(null), 1600);
    showSuccess("Added to cart", product.name, { accent: "cart" });
    const line = `Added ${product.name} to your cart. About £${product.price.toFixed(0)}.`;
    setVoiceStatus(line);
    setVoiceError(null);
    speakFeedback(line, {
      onEnd: () => {
        if (listenAfterSpeak && isSpeechRecognitionSupported()) {
          setVoiceStatus("Say Add pick 2, or another product name…");
          window.setTimeout(() => startVoiceListen({ forCommands: true }), 300);
        }
      },
    });
  }

  function handleVoiceTranscript(transcript: string) {
    // Site navigation wins over free-form shopping (except leafy cart/help when picks exist)
    if (isSiteNavigationCommand(transcript)) {
      const action = handleSiteVoiceTranscript(transcript, {
        pathname,
        navigate: (href) => router.push(href),
      });
      setVoiceError(null);
      setInterimHeard(null);
      setVoiceStatus(
        action.showHelp
          ? `${action.status} Open Site voice help → Commands for the full list.`
          : action.status
      );
      return;
    }

    const picks = picksRef.current;
    const names = picks.map((p) => p.product.name);
    const command = parseVoiceCommand(transcript, names);

    setVoiceStatus(`Heard: “${transcript}”`);
    setInterimHeard(null);

    if (command.type === "stop") {
      stopLeafyVoice();
      setVoiceStatus("Okay — voice paused. Tap Speak whenever you’re ready again.");
      speakFeedback("Okay. Voice paused.");
      return;
    }

    if (command.type === "help") {
      setVoiceStatus(VOICE_COMMAND_HINTS);
      speakFeedback(
        "Happy to help. You can say Add to cart, Add pick 2, say a product name, Find nearest store, or ask a new shopping question."
      );
      return;
    }

    if (command.type === "speak_again") {
      speakLeafyReply(resultRef.current, visionRef.current, {
        listenAfter: true,
      });
      return;
    }

    if (command.type === "find_stores") {
      // Prefer Buy Local site nav when not in a photo match flow
      if (!(modeRef.current === "vision" && visionRef.current)) {
        const action = handleSiteVoiceTranscript("find local stores", {
          pathname,
          navigate: (href) => router.push(href),
        });
        setVoiceStatus(action.status);
        return;
      }
      setVoiceStatus("Finding nearest stores…");
      speakFeedback("Looking for the nearest store for your photo.");
      void findNearestStoreFromVision();
      return;
    }

    if (command.type === "add_cart" || command.type === "add_cart_by_name") {
      if (picks.length === 0) {
        setVoiceError(
          "Ask Leafy for a few picks first — then say Add to cart anytime."
        );
        speakFeedback(
          "I don’t have picks yet. Tell me what you’re shopping for, and I’ll help."
        );
        return;
      }
      const index =
        command.type === "add_cart"
          ? command.pickIndex
          : matchProductBySpokenName(command.productQuery, names);
      if (index < 0 || index >= picks.length) {
        setVoiceError(
          `I couldn’t quite match that. Try “Add pick 1” through “Add pick ${picks.length}”.`
        );
        speakFeedback(
          `I couldn’t find that product. Say add pick 1 through pick ${picks.length}, or say Help.`
        );
        return;
      }
      confirmAdded(picks[index].product);
      return;
    }

    // Free-form shopping question only
    setMode("text");
    setQuery(command.query);
    const money = command.query.match(/\$?\s*(\d{1,3})\b/);
    if (money) setBudget(money[1]);
    void runRecommend(command.query, money?.[1] ?? budget, { fromVoice: true });
  }

  function startVoiceListen(opts?: { forCommands?: boolean }) {
    if (!isSpeechRecognitionSupported()) {
      setVoiceError(
        "Voice input isn’t supported in this browser. Try Chrome or Edge, or type your question."
      );
      return;
    }

    unlockSpeechSynthesis();
    listenHandleRef.current?.stop();
    stopSpeaking();
    setSpeaking(false);
    setDictating(false);
    setVoiceError(null);
    setInterimHeard(null);

    const hasPicks = picksRef.current.length > 0;
    const forCommands = Boolean(opts?.forCommands && hasPicks);
    setVoiceStatus(
      forCommands
        ? "Listening for a command… Add to cart, or a new question"
        : "Listening… say what you’re shopping for"
    );
    setListening(true);

    const handle = startListening({
      continuous: forCommands,
      onInterim: (text) => setInterimHeard(text),
      onSpeechStart: () =>
        setVoiceStatus(
          forCommands ? "Hearing you…" : "Hearing your question…"
        ),
      onResult: (transcript) => {
        handleVoiceTranscript(transcript);
      },
      onError: (message) => {
        setVoiceError(message);
        setVoiceStatus(null);
        setInterimHeard(null);
      },
      onEnd: () => {
        setListening(false);
        setInterimHeard(null);
        listenHandleRef.current = null;
      },
    });
    listenHandleRef.current = handle;

    // End continuous command window after ~8s so mic doesn't stay open forever
    if (forCommands && handle) {
      window.setTimeout(() => {
        if (listenHandleRef.current === handle) {
          handle.stop();
        }
      }, 8000);
    }
  }

  function toggleListen() {
    unlockSpeechSynthesis();
    if (listening) {
      listenHandleRef.current?.stop();
      listenHandleRef.current = null;
      setListening(false);
      setVoiceStatus(null);
      setInterimHeard(null);
      return;
    }
    startVoiceListen({ forCommands: picksRef.current.length > 0 });
  }

  /** Speak → dictate into the question input (speech recognition). */
  function toggleSpeakForInput() {
    unlockSpeechSynthesis();
    if (dictating) {
      listenHandleRef.current?.stop();
      listenHandleRef.current = null;
      setDictating(false);
      setVoiceStatus(null);
      setInterimHeard(null);
      return;
    }

    if (!isSpeechRecognitionSupported()) {
      setVoiceError(
        "Speech recognition isn’t available in this browser. Type your question below — that still works."
      );
      setVoiceStatus(null);
      return;
    }

    listenHandleRef.current?.stop();
    stopSpeaking();
    setListening(false);
    setSpeaking(false);
    setMode("text");
    setVoiceError(null);
    setInterimHeard(null);
    setDictating(true);
    setVoiceStatus("Listening… speak your question");

    const handle = startListening({
      continuous: false,
      onInterim: (text) => setInterimHeard(text),
      onSpeechStart: () => setVoiceStatus("Hearing you… keep talking"),
      onResult: (transcript) => {
        const text = transcript.trim();
        if (!text) return;

        // Site commands must navigate — never paste into the question box
        if (isSiteNavigationCommand(text)) {
          const action = handleSiteVoiceTranscript(text, {
            pathname,
            navigate: (href) => router.push(href),
          });
          setVoiceStatus(action.status);
          setVoiceError(null);
          if (action.showHelp) {
            setVoiceStatus(
              `${action.status} Use Site voice help below for the full command list.`
            );
          }
          return;
        }

        setQuery(text);
        const money = text.match(/\$?\s*(\d{1,3})\b/);
        if (money) setBudget(money[1]);
        setVoiceStatus(`Added to your question: “${text}”`);
      },
      onError: (message) => {
        setVoiceError(message);
        setVoiceStatus(null);
        setInterimHeard(null);
        setDictating(false);
      },
      onEnd: () => {
        setDictating(false);
        setInterimHeard(null);
        listenHandleRef.current = null;
      },
    });
    listenHandleRef.current = handle;
  }

  async function runRecommend(
    nextQuery = query,
    nextBudget = budget,
    opts?: { fromVoice?: boolean }
  ) {
    setThinking(true);
    setVoiceError(null);
    setVision(null);
    setLocalMatches(null);
    setNearbyStores(null);
    setShowLocal(false);
    stopSpeaking();
    setSpeaking(false);
    const parsedBudget = Number(nextBudget);
    const out = await recommendProductsAsync({
      query: nextQuery,
      budget:
        Number.isFinite(parsedBudget) && parsedBudget > 0
          ? parsedBudget
          : undefined,
      limit: 4,
    });
    setResult(out);
    setThinking(false);
    scrollToResults();
    if (autoSpeak || opts?.fromVoice) {
      // Small pause so screen readers / UI settle before TTS
      window.setTimeout(() => speakLeafyReply(out, null), 400);
    }
  }

  function clearVisionProgressTimers() {
    for (const id of visionProgressTimersRef.current) {
      window.clearTimeout(id);
    }
    visionProgressTimersRef.current = [];
  }

  function startVisionProgress() {
    clearVisionProgressTimers();
    setVisionProgress(VISION_PROGRESS_STAGES[0]);
    // Staged copy while the request runs — keep short so late stages still show
    const t1 = window.setTimeout(() => {
      setVisionProgress(VISION_PROGRESS_STAGES[1]);
    }, 450);
    const t2 = window.setTimeout(() => {
      setVisionProgress(VISION_PROGRESS_STAGES[2]);
    }, 1400);
    visionProgressTimersRef.current = [t1, t2];
  }

  /**
   * Remove uploaded photo and photo-derived results/nearby.
   * Keeps the typed question + budget. Resets the file input so the same
   * file can be chosen again.
   */
  function clearPhoto() {
    clearVisionProgressTimers();
    setVisionProgress(null);
    allowPersistRef.current = false;
    persistGenerationRef.current += 1;
    if (previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setFileName(null);
    setFileSize(undefined);
    photoFileRef.current = null;
    compressedPreviewRef.current = null;
    setVision(null);
    setVisionError(null);
    setVisionNote("");
    setLocalMatches(null);
    setNearbyStores(null);
    setShowLocal(false);
    setGeoOverride(null);
    setPlacesGoogleMessage(null);
    setSharedWithoutPhoto(false);
    setSenderNote(null);
    setFromShareLink(false);
    setStoreFilter("all");
    clearAskLeafySession();
    if (mode === "vision") {
      setMode("text");
    }
    // Allow the same file to be chosen again from either picker.
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (galleryInputRef.current) galleryInputRef.current.value = "";
  }

  /**
   * Full results reset after matches (photo or typed). Clears session /
   * persisted state and returns focus to the ask area — keeps question + budget.
   */
  function startOver() {
    clearPhoto();
    setResult(null);
    setAddedId(null);
    window.requestAnimationFrame(() => {
      document.getElementById("ask-leafy-ask")?.scrollIntoView({
        behavior: smoothScrollBehavior(),
        block: "start",
      });
    });
  }

  function onFileChosen(file: File | null) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setVisionError("Please upload an image (JPG, PNG, WebP…).");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setVisionError("Keep photos under 8 MB.");
      return;
    }
    if (previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    allowPersistRef.current = false;
    persistGenerationRef.current += 1;
    photoFileRef.current = file;
    compressedPreviewRef.current = null;
    setPreviewUrl(URL.createObjectURL(file));
    setFileName(file.name);
    setFileSize(file.size);
    setVisionError(null);
    setVision(null);
    setLocalMatches(null);
    setNearbyStores(null);
    setShowLocal(false);
    setSharedWithoutPhoto(false);
    setSenderNote(null);
    setFromShareLink(false);
    clearAskLeafySession();
  }

  /** Shared by the camera input and the gallery input. */
  function onPhotoInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    // Clear so the same photo can be picked again from either control.
    event.target.value = "";
    onFileChosen(file);
  }

  async function runVision(overrideName?: string, overrideNote?: string) {
    const name = overrideName ?? fileName;
    if (!name && !photoFileRef.current) {
      setVisionError("Upload a photo (or tap a demo chip) first.");
      return;
    }

    const rate = consumeRateLimit("vision");
    if (!rate.allowed) {
      setVisionError(rate.message);
      return;
    }

    setMode("vision");
    setThinking(true);
    startVisionProgress();
    setResult(null);
    setVoiceError(null);
    setVisionError(null);
    setLocalMatches(null);
    setNearbyStores(null);
    setShowLocal(false);
    setSharedWithoutPhoto(false);
    setSenderNote(null);
    setFromShareLink(false);

    const usingDemoChip = Boolean(overrideName && !photoFileRef.current);
    if (usingDemoChip && overrideName) {
      setFileName(overrideName);
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }
    }

    // Scroll to loading panel so skeletons are in view (no layout jump later)
    window.requestAnimationFrame(() => {
      loadingSectionRef.current?.scrollIntoView({
        behavior: smoothScrollBehavior(),
        block: "start",
      });
    });

    const note = (overrideNote ?? visionNote).trim() || undefined;
    try {
      const out = await classifyPhotoAsync({
        file: usingDemoChip ? null : photoFileRef.current,
        fileName: name ?? "photo.jpg",
        fileSize,
        note,
        limit: 4,
      });
      clearVisionProgressTimers();
      setVisionProgress(VISION_PROGRESS_STAGES[2]);
      setVision(out);
      setThinking(false);
      setVisionProgress(null);
      scrollToResults();
      if (autoSpeak) {
        window.setTimeout(() => speakLeafyReply(null, out), 400);
      }
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : "Photo matching failed. Please try again.";
      clearVisionProgressTimers();
      setVisionProgress(null);
      setVision(null);
      setVisionError(message);
      setThinking(false);
    }
  }

  function findLocalStores() {
    if (productIdsForLocal.length === 0) return;
    const user =
      USER_LOCATION_OPTIONS.find((l) => l.id === locationId) ??
      USER_LOCATION_OPTIONS[0];
    const matches = findLocalStoresForProducts(
      productIdsForLocal,
      user,
      maxMiles
    );
    setLocalMatches(matches);
    setShowLocal(true);
  }

  /** Snap & Match → Forest Buddies makers + Google Places (when configured). */
  async function findNearestStoreFromVision(opts?: {
    locationId?: string;
    maxMiles?: (typeof DISTANCE_OPTIONS_MI)[number];
    geo?: { lat: number; lng: number } | null;
  }) {
    if (!vision || vision.productIds.length === 0) return;
    const locId = opts?.locationId ?? locationId;
    const miles = opts?.maxMiles ?? maxMiles;
    const geo = opts?.geo === undefined ? geoOverride : opts.geo;
    setFindingStores(true);
    setShowLocal(true);
    try {
      const res = await fetch("/api/places/nearby", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationId: geo ? undefined : locId,
          lat: geo?.lat,
          lng: geo?.lng,
          maxMiles: miles,
          productIds: vision.productIds,
          productNames: vision.picks.map((p) => p.product.name),
          categoryHint: vision.categoryHint,
          labels: vision.labels.map((l) => l.label),
          limit: 6,
        }),
      });
      const data = (await res.json()) as {
        stores?: NearbyStore[];
        engine?: string;
        error?: string;
        googleConfigured?: boolean;
        googleStatus?: "ok" | "not_configured" | "error" | "zero_results";
        googleMessage?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Could not find nearby stores.");
      }
      setNearbyStores(data.stores ?? []);
      if (
        data.engine === "hybrid" ||
        data.engine === "mock" ||
        data.engine === "forest-buddies" ||
        data.engine === "google-places" ||
        data.engine === "not_configured" ||
        data.engine === "error" ||
        data.engine === "zero_results"
      ) {
        setPlacesEngine(data.engine);
      }
      setPlacesGoogleStatus(data.googleStatus ?? null);
      setPlacesGoogleMessage(data.googleMessage ?? null);
    } catch {
      setNearbyStores([]);
      setPlacesEngine("error");
      setPlacesGoogleStatus("error");
      setPlacesGoogleMessage(
        "We couldn’t reach Google Places right now. Try again in a moment, or pick another city."
      );
    } finally {
      setFindingStores(false);
    }
  }

  function handleAdd(product: Product, opts?: { speak?: boolean }) {
    addToCart(product);
    setAddedId(product.id);
    window.setTimeout(() => setAddedId(null), 1600);
    showSuccess("Added to cart", product.name, { accent: "cart" });
    if (opts?.speak) {
      const line = `Added ${product.name} to your cart.`;
      setVoiceStatus(line);
      speakFeedback(line);
    }
  }

  function fillExampleQuestion(
    example: Pick<AskLeafyExample, "query" | "budget"> &
      Partial<Pick<AskLeafyExample, "id">>
  ) {
    setMode("text");
    setQuery(example.query);
    setBudget(String(example.budget));
    if (example.id) setSelectedExampleId(example.id);
    setQueryHighlight(false);
    if (queryHighlightTimerRef.current != null) {
      window.clearTimeout(queryHighlightTimerRef.current);
    }
    window.requestAnimationFrame(() => {
      const el = queryRef.current;
      if (!el) return;
      el.focus();
      const end = example.query.length;
      el.setSelectionRange(end, end);
      setQueryHighlight(true);
      queryHighlightTimerRef.current = window.setTimeout(() => {
        setQueryHighlight(false);
        queryHighlightTimerRef.current = null;
      }, 1200);
    });
  }

  function scrollToResults() {
    window.requestAnimationFrame(() => {
      resultsSectionRef.current?.scrollIntoView({
        behavior: smoothScrollBehavior(),
        block: "start",
      });
    });
  }

  const showResultsSection =
    !thinking &&
    ((mode === "vision" && Boolean(vision)) ||
      (mode === "text" && Boolean(result)));
  const showNearbySection =
    showResultsSection &&
    ((mode === "vision" &&
      Boolean(vision) &&
      (vision!.productIds.length > 0 || showLocal)) ||
      (mode === "text" &&
        Boolean(result) &&
        (showLocal || activePicks.length > 0)));

  return (
    <div className="relative overflow-hidden">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_70%_60%_at_50%_-10%,rgba(149,213,178,0.45),transparent)]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -right-24 top-32 size-72 rounded-full bg-[radial-gradient(circle,rgba(212,163,115,0.18),transparent_70%)]"
        aria-hidden
      />

      <AskLeafySectionNav
        showResults={showResultsSection}
        showNearby={showNearbySection}
      />

      <div className="relative mx-auto max-w-5xl px-3.5 py-5 pb-[max(5.5rem,calc(env(safe-area-inset-bottom)+4.5rem))] sm:px-6 sm:py-12 sm:pb-14">
        <header className="max-w-3xl">
          <div className="mb-2 flex flex-wrap items-center gap-2 sm:mb-2.5 sm:gap-2.5">
            <MarketplaceBrandBadge />
            <Badge className="gap-1 bg-emerald-800/10 font-normal text-emerald-900">
              <Wand2 className="size-3.5" />
              Ask Leafy
            </Badge>
          </div>
          <h1 className="font-heading text-4xl font-semibold leading-[1.08] tracking-tight text-primary sm:text-5xl md:text-6xl lg:text-7xl">
            Ask Leafy
          </h1>
          <p className="mt-2 max-w-xl text-base leading-relaxed text-muted-foreground sm:mt-3 sm:text-lg md:text-xl">
            Your friendly forest guide for eco swaps, local finds, and photo
            matches.
          </p>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted-foreground/90 sm:text-sm">
            Guidance only — not medical or legal advice.
          </p>
          <div className="mt-2.5 sm:mt-3">
            <Button
              nativeButton={false}
              render={<Link href="/dashboard/my-forest" />}
              variant="outline"
              size="sm"
              className="h-10 min-h-10 gap-1.5 border-emerald-200/90 bg-white/90 text-emerald-950 sm:h-9 sm:min-h-9"
            >
              <Trees className="size-3.5 text-emerald-800" aria-hidden />
              My Forest
            </Button>
          </div>
        </header>

        {/* Top: question + photo side by side on desktop */}
        <section
          id="ask-leafy-ask"
          aria-label="Ask with a question or photo"
          className="mt-5 scroll-mt-24 border-t border-emerald-200/70 pt-4 sm:mt-7 sm:pt-6"
        >
          <div className="mb-2.5 flex flex-wrap items-end justify-between gap-2 sm:mb-3.5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800/70">
                Start here
              </p>
              <h2 className="font-heading mt-0.5 text-lg font-semibold text-emerald-950 sm:text-xl">
                Ask a question or match a photo
              </h2>
            </div>
            <p className="text-xs text-muted-foreground sm:text-sm">
              Type a question · Upload a photo
            </p>
          </div>

          <div className="grid items-stretch gap-2.5 lg:grid-cols-2 lg:gap-4">
            <form
              className="flex h-full flex-col space-y-2.5 rounded-2xl border border-emerald-200/80 bg-white/95 p-3 shadow-sm sm:space-y-3.5 sm:p-4"
              onSubmit={(e) => {
                e.preventDefault();
                void runRecommend();
              }}
            >
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-800/10 text-emerald-900 sm:size-9">
                  <MessageSquareText className="size-4 sm:size-5" aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-semibold text-emerald-950">
                    Type a question
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Alternatives, gifts, materials, local ideas
                  </p>
                </div>
              </div>

              <AskLeafyExamples
                compact
                selectedId={selectedExampleId}
                onSelect={(example) => {
                  fillExampleQuestion(example);
                }}
              />

              <div className="flex-1">
                <label
                  htmlFor="rec-query"
                  className="mb-1 block text-sm font-semibold text-emerald-950"
                >
                  Your question
                </label>
                <textarea
                  ref={queryRef}
                  id="rec-query"
                  rows={3}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setSelectedExampleId(null);
                  }}
                  placeholder='e.g. "reusable alternatives to plastic wrap under £40"'
                  className={`min-h-[6rem] w-full resize-y rounded-2xl border bg-cream/40 px-3 py-2.5 text-base leading-relaxed shadow-inner transition-[box-shadow,border-color] focus:outline-none focus:ring-2 focus:ring-ring sm:min-h-[6.75rem] ${
                    queryHighlight
                      ? "animate-fb-query-glow border-emerald-600"
                      : "border-input"
                  }`}
                />
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
                <div className="w-full max-w-[8.5rem]">
                  <label
                    htmlFor="rec-budget"
                    className="mb-1 block text-sm font-semibold text-emerald-950"
                  >
                    Budget (£)
                  </label>
                  <input
                    id="rec-budget"
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    placeholder="50"
                    className="h-11 min-h-11 w-full rounded-2xl border border-input bg-background px-3 text-base focus:outline-none focus:ring-2 focus:ring-ring sm:h-12 sm:min-h-12"
                  />
                </div>
                <Button
                  type="submit"
                  size="lg"
                  className="h-12 min-h-12 w-full flex-1 gap-2 rounded-2xl bg-emerald-800 text-base font-semibold text-cream shadow-lg hover:bg-emerald-900 hover:shadow-xl sm:h-12 sm:min-h-12 sm:text-lg"
                  disabled={thinking || !query.trim()}
                >
                  <Sparkles className="size-5" />
                  {thinking && mode === "text"
                    ? "Leafy is thinking…"
                    : "Ask Leafy"}
                </Button>
              </div>
            </form>

            <div className="flex h-full flex-col space-y-2.5 rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/70 via-white/95 to-sky-50/40 p-3 shadow-sm sm:space-y-3.5 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-800/10 text-emerald-900 sm:size-9">
                    <Camera className="size-4 sm:size-5" aria-hidden />
                  </span>
                  <div>
                    <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-950">
                      Upload a photo
                      {visionReady === "grok" && (
                        <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-900">
                          Grok
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {visionReady === "grok"
                        ? "Powered by Grok Vision"
                        : visionReady === "mock"
                          ? "Demo mode (add XAI_API_KEY for live Grok)"
                          : "Checking vision…"}
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-900/70">
                  Try a demo photo
                </p>
                <div className="flex flex-wrap gap-2">
                  {VISION_DEMO_HINTS.map((h) => (
                    <button
                      key={h.fileName}
                      type="button"
                      onClick={() => {
                        photoFileRef.current = null;
                        setFileName(h.fileName);
                        setVisionNote(h.label.toLowerCase());
                        void runVision(h.fileName, h.label.toLowerCase());
                      }}
                      className="min-h-11 rounded-full border border-emerald-200 bg-white px-3.5 py-2 text-sm font-medium text-emerald-950 shadow-xs hover:bg-emerald-100"
                    >
                      Try “{h.label}”
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <p className="block text-sm font-semibold text-emerald-950">
                    Product photo
                  </p>
                </div>
                <div className="mb-2">
                  <AskLeafyHowItWorks />
                </div>
                {/* Camera-first on mobile. Gallery and desktop use the input with no capture attribute. */}
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={onPhotoInputChange}
                />
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={onPhotoInputChange}
                />
                {previewUrl ? (
                  <div className="overflow-hidden rounded-2xl border border-emerald-200/80 bg-[radial-gradient(ellipse_at_top,_rgba(149,213,178,0.25),transparent_60%)]">
                    <div className="relative">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={previewUrl}
                        alt="Upload preview"
                        className="max-h-52 w-full object-contain sm:max-h-48"
                      />
                      <button
                        type="button"
                        onClick={clearPhoto}
                        className="absolute top-2 right-2 flex size-11 items-center justify-center rounded-full bg-cream/95 text-foreground shadow-sm hover:bg-white"
                        aria-label="Remove photo"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-cream/80 px-3 py-2">
                      <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                        {fileName ? `${fileName} · ready to match` : "Ready to match"}
                      </p>
                      <button
                        type="button"
                        onClick={clearPhoto}
                        className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-emerald-200/90 bg-white px-3 text-xs font-semibold text-emerald-950 shadow-xs hover:bg-emerald-50"
                      >
                        <X className="size-3.5" aria-hidden />
                        Remove photo
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex min-h-[8.5rem] w-full flex-col justify-center gap-2.5 rounded-2xl border border-dashed border-emerald-400/80 bg-white/80 px-3 py-4 shadow-inner sm:hidden">
                      <Button
                        type="button"
                        variant="outline"
                        className="h-12 min-h-12 w-full gap-2 rounded-2xl border-emerald-300/90 bg-white text-base font-semibold text-emerald-950"
                        onClick={() => cameraInputRef.current?.click()}
                      >
                        <Camera className="size-5" />
                        Take a photo
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-12 min-h-12 w-full gap-2 rounded-2xl border-emerald-300/90 bg-white text-base font-semibold text-emerald-950"
                        onClick={() => galleryInputRef.current?.click()}
                      >
                        <ImagePlus className="size-5" />
                        Choose from gallery
                      </Button>
                      <span className="text-center text-xs leading-relaxed text-muted-foreground">
                        JPG or PNG · marketplace twins via Grok Vision
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => galleryInputRef.current?.click()}
                      className="hidden min-h-[9rem] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-emerald-400/80 bg-white/80 px-4 py-6 text-center shadow-inner transition hover:border-emerald-500 hover:bg-emerald-50/80 sm:flex"
                    >
                      <ImagePlus className="size-7 text-emerald-800 sm:size-8" />
                      <span className="text-sm font-medium text-primary sm:text-base">
                        Drop or choose a photo
                      </span>
                      <span className="max-w-xs text-xs leading-relaxed text-muted-foreground">
                        JPG or PNG · marketplace twins via Grok Vision
                      </span>
                    </button>
                  </>
                )}
                {!previewUrl && fileName && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-muted-foreground">
                      Demo cue: <span className="font-medium">{fileName}</span>
                    </p>
                    <button
                      type="button"
                      onClick={clearPhoto}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-emerald-200/90 bg-white px-3 text-xs font-semibold text-emerald-950 shadow-xs hover:bg-emerald-50"
                    >
                      Start over
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="vision-note"
                  className="mb-1 block text-sm font-medium"
                >
                  Optional hint for Leafy
                </label>
                <input
                  id="vision-note"
                  value={visionNote}
                  onChange={(e) => setVisionNote(e.target.value)}
                  placeholder="e.g. water bottle, rain jacket, tote…"
                  className="h-11 min-h-11 w-full rounded-2xl border border-input bg-background px-3 text-base focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              {visionError && (
                <p
                  role="alert"
                  className="rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-2 text-sm text-amber-950"
                >
                  {visionError}
                </p>
              )}

              <div className="mt-auto flex flex-col gap-2">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-stretch">
                  {!previewUrl && (
                    <div className="hidden sm:block">
                      <Button
                        type="button"
                        variant="outline"
                        className="h-12 min-h-12 gap-1.5 rounded-2xl border-emerald-300/90 text-base"
                        onClick={() => galleryInputRef.current?.click()}
                      >
                        <Camera className="size-5" />
                        Choose photo
                      </Button>
                    </div>
                  )}
                  <Button
                    type="button"
                    size="lg"
                    className="h-12 min-h-12 w-full flex-1 gap-2 rounded-2xl bg-emerald-800 text-base font-semibold text-cream shadow-lg hover:bg-emerald-900 hover:shadow-xl sm:h-12 sm:min-h-12 sm:text-lg"
                    disabled={thinking || (!fileName && !previewUrl)}
                    aria-busy={thinking && mode === "vision"}
                    onClick={() => void runVision()}
                  >
                    {thinking && mode === "vision" ? (
                      <Loader2
                        className="size-5 animate-spin motion-reduce:animate-none"
                        aria-hidden
                      />
                    ) : (
                      <Camera className="size-5" />
                    )}
                    {thinking && mode === "vision"
                      ? visionProgress ?? "Leafy is looking…"
                      : "Match photo"}
                  </Button>
                </div>
                {!previewUrl && <AskLeafyPhotoPickerHint />}
              </div>
            </div>
          </div>

          {/* Voice help — closed by default; slim summary row only when collapsed */}
          <details
            ref={voiceDetailsRef}
            className="group mt-3 rounded-xl border border-emerald-200/70 bg-emerald-50/40 open:rounded-2xl open:bg-gradient-to-br open:from-emerald-50/90 open:via-cream open:to-white"
          >
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-sm font-medium text-emerald-950 marker:content-none [&::-webkit-details-marker]:hidden sm:px-3.5">
              <span className="inline-flex items-center gap-2">
                <Mic className="size-3.5 text-emerald-800" aria-hidden />
                Voice help
                <span className="hidden text-xs font-normal text-muted-foreground sm:inline">
                  Speak · Listen · site commands
                </span>
              </span>
              <span className="text-xs font-normal text-muted-foreground group-open:hidden">
                Show
              </span>
              <span className="hidden text-xs font-normal text-muted-foreground group-open:inline">
                Hide
              </span>
            </summary>
            <div
              className="border-t border-emerald-200/60 px-3.5 pb-4 pt-3 sm:px-4"
              role="region"
              aria-label="Voice controls for Ask Leafy"
            >
              <p className="text-xs text-muted-foreground sm:text-sm">
                Speak writes into the question box; Listen waits for commands
                like Add to cart. Site voice help opens pages and never fills
                the box.
              </p>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <Button
                    type="button"
                    size="lg"
                    variant={dictating ? "default" : "outline"}
                    className={`min-h-11 w-full gap-2 text-sm sm:text-base ${
                      dictating
                        ? "bg-red-600 text-white hover:bg-red-600/90"
                        : "border-emerald-300 bg-white"
                    }`}
                    aria-pressed={dictating}
                    aria-label={
                      dictating
                        ? "Stop speaking into the question"
                        : "Speak — dictate your question into the input"
                    }
                    disabled={thinking}
                    onClick={toggleSpeakForInput}
                  >
                    {dictating ? (
                      <>
                        <Mic className="size-4 animate-pulse" />
                        Dictating… tap to stop
                      </>
                    ) : (
                      <>
                        <Keyboard className="size-4" />
                        Speak
                      </>
                    )}
                  </Button>
                  <p className="px-1 text-xs leading-snug text-muted-foreground">
                    <strong className="font-medium text-foreground">
                      Speak
                    </strong>{" "}
                    — dictate your shopping question into the box.
                  </p>
                </div>
                <div className="space-y-1">
                  <Button
                    type="button"
                    size="lg"
                    variant={listening ? "default" : "outline"}
                    className={`min-h-11 w-full gap-2 text-sm sm:text-base ${
                      listening
                        ? "bg-red-600 text-white hover:bg-red-600/90"
                        : "border-emerald-300 bg-white"
                    }`}
                    aria-pressed={listening}
                    aria-label={
                      listening
                        ? "Stop listening"
                        : "Listen — speak a question or Add to cart"
                    }
                    disabled={thinking}
                    onClick={toggleListen}
                  >
                    <Ear
                      className={`size-4 ${listening ? "animate-pulse" : ""}`}
                    />
                    {listening ? "Listening… tap to stop" : "Listen"}
                  </Button>
                  <p className="px-1 text-xs leading-snug text-muted-foreground">
                    <strong className="font-medium text-foreground">
                      Listen
                    </strong>{" "}
                    — hear commands &amp; follow-ups after Leafy answers.
                  </p>
                </div>
              </div>
              <p className="mt-2.5 rounded-xl border border-emerald-100 bg-white/70 px-3 py-2 text-xs leading-relaxed text-emerald-950">
                {VOICE_COMMAND_HINTS}
              </p>
              <div className="mt-2.5 flex flex-col gap-1.5">
                <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm text-foreground">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={autoSpeak}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setAutoSpeak(on);
                      saveAutoSpeakPreference(on);
                      setVoiceStatus(
                        on
                          ? "Auto-speak on — Leafy will read answers aloud"
                          : "Auto-speak off"
                      );
                    }}
                  />
                  <span>Always read Leafy’s answers aloud</span>
                </label>
                <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm text-foreground">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={listenAfterSpeak}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setListenAfterSpeak(on);
                      saveListenAfterSpeakPreference(on);
                      setVoiceStatus(
                        on
                          ? "After reading aloud, Leafy will listen for Add to cart"
                          : "Won’t auto-listen after reading aloud"
                      );
                    }}
                  />
                  <span>After speaking, listen for “Add to cart”</span>
                </label>
                {(listening || dictating || speaking) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-10 gap-1.5 self-start"
                    onClick={stopLeafyVoice}
                  >
                    <VolumeX className="size-4" />
                    Stop all voice
                  </Button>
                )}
              </div>
              <div
                className="mt-2 min-h-[1.25rem] space-y-1 text-sm"
                role="status"
                aria-live="polite"
                aria-atomic="true"
              >
                {interimHeard && (listening || dictating) && (
                  <p className="text-muted-foreground">
                    Hearing:{" "}
                    <span className="text-foreground">“{interimHeard}”</span>
                  </p>
                )}
                {voiceStatus && (
                  <p className="text-emerald-900">{voiceStatus}</p>
                )}
                {voiceError && <p className="text-amber-900">{voiceError}</p>}
                {voiceClientReady && !isSpeechRecognitionSupported() && (
                  <p className="text-muted-foreground">
                    Speech recognition isn’t available here — type your
                    question above. Hearing answers aloud may still work in
                    some browsers.
                  </p>
                )}
              </div>
              <div className="mt-3">
                <VoiceNavControl variant="panel" />
              </div>
            </div>
          </details>
        </section>

        {thinking && (
          <div
            ref={loadingSectionRef}
            className="mt-5 animate-fb-fade-up motion-reduce:animate-none sm:mt-8"
          >
            <AskLeafyLoadingPanel
              mode={mode}
              progressLabel={mode === "vision" ? visionProgress : null}
              visionEngine={visionReady}
            />
          </div>
        )}

        {!thinking && mode === "vision" && vision && (
          <div
            ref={resultsSectionRef}
            id="ask-leafy-results"
            className="mt-5 space-y-4 scroll-mt-24 animate-fb-fade-up border-t border-emerald-200/70 pt-4 sm:mt-7 sm:space-y-6 sm:pt-6"
          >
            <div className="flex flex-wrap items-end justify-between gap-2.5 sm:gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800/70">
                  Results
                </p>
                <h2 className="font-heading mt-1 text-xl font-semibold text-emerald-950 sm:text-2xl">
                  {sharedWithoutPhoto
                    ? "Shared matches to gift"
                    : "Matches for your photo"}
                </h2>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                <AskLeafyStartOverButton onClick={startOver} />
                <AskLeafyShareButton
                  kind="vision"
                  question={
                    visionNote.trim() ||
                    vision.labels.map((l) => l.label).slice(0, 3).join(", ") ||
                    query
                  }
                  summary={vision.summary}
                  productIds={vision.productIds}
                  productNames={vision.picks.map((p) => p.product.name)}
                  categoryHint={vision.categoryHint}
                  labels={vision.labels.map((l) => l.label)}
                  cityId={geoOverride ? undefined : locationId}
                  maxMiles={maxMiles}
                  matchCount={vision.picks.length}
                />
              </div>
            </div>

            {senderNote ? <AskLeafySenderNote note={senderNote} /> : null}
            {sharedWithoutPhoto ? <AskLeafySharePrivacyNote /> : null}

            {/* Summary */}
            <section className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-cream to-sky-50/40 px-3.5 py-3.5 sm:px-5 sm:py-4">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800/70">
                Summary
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge
                  className={
                    vision.engine === "grok-vision"
                      ? "bg-emerald-800 text-cream"
                      : "bg-amber-800 text-white"
                  }
                >
                  {vision.engine === "grok-vision"
                    ? "Grok Vision"
                    : "Demo vision"}
                </Badge>
                {vision.categoryHint && (
                  <Badge variant="outline">{vision.categoryHint}</Badge>
                )}
                {typeof vision.confidence === "number" && (
                  <Badge
                    variant="secondary"
                    className="tabular-nums"
                    title="Overall look confidence"
                  >
                    {Math.round(vision.confidence * 100)}% sure
                  </Badge>
                )}
              </div>

              <p
                className="font-heading mt-3 text-lg font-semibold leading-snug text-emerald-950 sm:text-xl"
                id="leafy-vision-reply"
              >
                {vision.summary}
              </p>

              <div className="mt-3">
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  className="h-11 min-h-11 gap-2 border-emerald-300 bg-white text-base"
                  aria-label="Speak Leafy’s photo reply"
                  onClick={() => {
                    if (speaking) stopLeafyVoice();
                    else speakLeafyReply(null, vision);
                  }}
                >
                  {speaking ? (
                    <>
                      <Square className="size-4" />
                      Stop
                    </>
                  ) : (
                    <>
                      <Volume2 className="size-4" />
                      Speak this reply
                    </>
                  )}
                </Button>
              </div>

              {typeof vision.confidence === "number" && (
                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                    <span>Match confidence (estimate)</span>
                    <span className="tabular-nums font-medium text-emerald-900">
                      {Math.round(vision.confidence * 100)}%
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-emerald-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-primary transition-all motion-reduce:transition-none"
                      style={{
                        width: `${Math.max(8, Math.round(vision.confidence * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-1.5">
                {vision.labels.map((l) => (
                  <Badge
                    key={l.label}
                    variant="secondary"
                    className="capitalize"
                  >
                    {l.label} · {Math.round(l.confidence * 100)}%
                  </Badge>
                ))}
              </div>

              <p className="mt-2 text-xs text-muted-foreground">
                Source: {vision.sourceName}
                {vision.fallback && vision.fallbackReason
                  ? ` · ${vision.fallbackReason}`
                  : ""}
              </p>

              <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
                <Button
                  type="button"
                  size="lg"
                  className="h-11 min-h-11 flex-1 gap-2 bg-emerald-800 text-cream hover:bg-emerald-900 sm:flex-none"
                  disabled={findingStores || vision.productIds.length === 0}
                  onClick={() => {
                    void findNearestStoreFromVision();
                    window.requestAnimationFrame(() => {
                      document
                        .getElementById("ask-leafy-nearest-store")
                        ?.scrollIntoView({
                          behavior: smoothScrollBehavior(),
                          block: "start",
                        });
                    });
                  }}
                >
                  <MapPin className="size-4" />
                  {findingStores
                    ? "Looking nearby…"
                    : showLocal
                      ? "Refresh nearest store"
                      : "Find nearest store"}
                </Button>
                <p className="text-xs text-muted-foreground sm:max-w-[14rem]">
                  {placesEngine === "google-places" || placesEngine === "hybrid"
                    ? "Live Google Maps + Forest Buddies® makers"
                    : placesEngine === "not_configured"
                      ? "Set GOOGLE_MAPS_API_KEY for live nearby stores"
                      : placesEngine === "error"
                        ? "Places lookup failed — try again"
                        : "Confirm stock in store before you go"}
                </p>
              </div>
            </section>

            {/* Matches → nearby as one connected block */}
            <div className="overflow-hidden rounded-2xl border border-emerald-200/80 bg-gradient-to-b from-white/95 via-emerald-50/25 to-cream/80 shadow-sm">
              <div className="space-y-2.5 p-2.5 sm:space-y-5 sm:p-5">
                <AskLeafyResultCards
                  picks={vision.picks}
                  addedId={addedId}
                  onAdd={handleAdd}
                  photoPreviewUrl={previewUrl}
                  photoPreviewAlt={
                    sharedWithoutPhoto
                      ? "Photo omitted from shared link"
                      : "Your uploaded photo"
                  }
                  showGiftGuidance={sharedWithoutPhoto}
                />
              </div>

              {(vision.productIds.length > 0 || showLocal) && (
                <section
                  id="ask-leafy-nearest-store"
                  aria-label="Nearest store for your photo"
                  className="scroll-mt-24 space-y-2 border-t border-dashed border-emerald-300/70 bg-emerald-50/30 px-2.5 py-3 sm:space-y-3 sm:px-5 sm:py-5"
                >
                  <div className="sticky top-16 z-[12] -mx-2.5 flex flex-wrap items-start justify-between gap-2 border-b border-emerald-200/50 bg-emerald-50/95 px-2.5 py-2 backdrop-blur-sm sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0 sm:backdrop-blur-none">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800/70">
                        Nearby · continue from your matches
                      </p>
                      <h2 className="font-heading mt-0.5 text-lg font-semibold text-emerald-950 sm:text-xl">
                        Shop these nearby
                      </h2>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        Same photo matches — find a store that stocks similar eco
                        finds.
                      </p>
                    </div>
                    <AskLeafyStartOverButton
                      onClick={startOver}
                      className="shrink-0"
                    />
                  </div>
                  <VisionNearestStorePanel
                    showLocal={showLocal}
                    finding={findingStores}
                    locationId={locationId}
                    maxMiles={maxMiles}
                    stores={nearbyStores}
                    placesEngine={placesEngine}
                    googleStatus={placesGoogleStatus}
                    googleMessage={placesGoogleMessage}
                    photoPreviewUrl={previewUrl}
                    sharedWithoutPhoto={sharedWithoutPhoto}
                    storeFilter={storeFilter}
                    onStoreFilterChange={setStoreFilter}
                    country={activeLocation.country}
                    geoLabel={geoOverride?.label ?? null}
                    disabled={vision.productIds.length === 0}
                    photoLabels={vision.labels.map((l) => l.label)}
                    ecoMode={isEcoProductVision({
                      categoryHint: vision.categoryHint,
                      labels: vision.labels.map((l) => l.label),
                      productNames: vision.picks.map((p) => p.product.name),
                    })}
                    favouriteStoreIds={favouriteStoreIds}
                    askLeafyShare={{
                      productIds: vision.productIds,
                      summary: vision.summary,
                      labels: vision.labels.map((l) => l.label),
                      categoryHint: vision.categoryHint,
                      cityId: geoOverride ? undefined : locationId,
                      maxMiles,
                      question:
                        visionNote.trim() ||
                        vision.labels
                          .map((l) => l.label)
                          .slice(0, 3)
                          .join(", ") ||
                        query,
                    }}
                    onToggleFavourite={(store) => {
                      const { saved } = toggleLocalFavourite({
                        kind: "store",
                        id: store.id,
                        name: store.name,
                      });
                      showSuccess(
                        saved
                          ? "Saved to Buy Local favourites"
                          : "Removed from favourites",
                        store.name
                      );
                    }}
                    buyLocalHref={buildAskLeafyBuyLocalHref({
                      cityId: geoOverride ? undefined : locationId,
                      maxMiles,
                      categoryHint: vision.categoryHint,
                      labels: vision.labels.map((l) => l.label),
                      productNames: vision.picks.map((p) => p.product.name),
                      productId: vision.productIds[0] ?? null,
                    })}
                    onLocationChange={(id) => {
                      setLocationId(id);
                      setGeoOverride(null);
                      if (showLocal) {
                        void findNearestStoreFromVision({
                          locationId: id,
                          geo: null,
                        });
                      }
                    }}
                    onMilesChange={(mi) => {
                      setMaxMiles(mi);
                      if (showLocal) {
                        void findNearestStoreFromVision({ maxMiles: mi });
                      }
                    }}
                    onUseMyLocation={() => {
                      if (!navigator.geolocation) {
                        setVisionError(
                          "Location isn’t available — pick a UK city instead."
                        );
                        return;
                      }
                      navigator.geolocation.getCurrentPosition(
                        (pos) => {
                          const geo = {
                            lat: pos.coords.latitude,
                            lng: pos.coords.longitude,
                            label: "Your current location",
                          };
                          setGeoOverride(geo);
                          void findNearestStoreFromVision({
                            geo: { lat: geo.lat, lng: geo.lng },
                          });
                        },
                        () => {
                          setVisionError(
                            "Couldn’t read your location. Allow access, or pick London / Manchester."
                          );
                        },
                        { enableHighAccuracy: false, timeout: 10000 }
                      );
                    }}
                    onFind={() => void findNearestStoreFromVision()}
                  />
                </section>
              )}
            </div>

            <section
              id="ask-leafy-next-steps"
              aria-label="Next steps and other tools"
              className="scroll-mt-24 space-y-4 border-t border-emerald-200/70 pt-6"
            >
              <AskLeafyNextSteps
                highlightHref="/local"
                buyLocalHref={buildAskLeafyBuyLocalHref({
                  cityId: geoOverride ? undefined : locationId,
                  maxMiles,
                  categoryHint: vision.categoryHint,
                  labels: vision.labels.map((l) => l.label),
                  productNames: vision.picks.map((p) => p.product.name),
                  productId: vision.productIds[0] ?? null,
                })}
                buyLocalHint={(() => {
                  const cats = mapVisionToLocalCategories({
                    categoryHint: vision.categoryHint,
                    labels: vision.labels.map((l) => l.label),
                    productNames: vision.picks.map((p) => p.product.name),
                  });
                  if (cats.length === 0) {
                    return "Check nearby stores & makers";
                  }
                  return `Filtered for ${cats
                    .slice(0, 2)
                    .map((c) =>
                      c === "zero-waste"
                        ? "zero-waste"
                        : c === "refill"
                          ? "refill"
                          : c
                    )
                    .join(" · ")}`;
                })()}
              />
              <AskLeafyDisclaimer />
              <p className="text-center text-xs text-muted-foreground">
                {vision.engine === "grok-vision"
                  ? placesEngine === "hybrid" ||
                    placesEngine === "google-places"
                    ? "Live Grok Vision · live Google Places nearby"
                    : "Live Grok Vision · set GOOGLE_MAPS_API_KEY for live nearby stores"
                  : "Demo vision · set XAI_API_KEY and GOOGLE_MAPS_API_KEY for the full stack"}
              </p>
            </section>
          </div>
        )}

        {!thinking && mode === "text" && result && (
          <div
            ref={resultsSectionRef}
            id="ask-leafy-results"
            className="mt-5 space-y-4 scroll-mt-24 animate-fb-fade-up border-t border-emerald-200/70 pt-4 sm:mt-7 sm:space-y-6 sm:pt-6"
          >
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800/70">
                  Results
                </p>
                <h2 className="font-heading mt-1 text-xl font-semibold text-emerald-950 sm:text-2xl">
                  Leafy’s picks for you
                </h2>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                <AskLeafyStartOverButton onClick={startOver} />
                <AskLeafyShareButton
                  kind="text"
                  question={query}
                  summary={result.message}
                  productIds={result.picks.map((p) => p.product.id)}
                  productNames={result.picks.map((p) => p.product.name)}
                  matchCount={result.picks.length}
                />
              </div>
            </div>

            {/* Summary */}
            <section className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-cream to-sky-50/40 px-4 py-4 sm:px-5">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800/70">
                Summary
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge className="bg-emerald-800 text-cream">
                  {result.engine === "mock" ? "Leafy guidance" : "Grok"}
                </Badge>
                {result.parsed.budget != null && (
                  <Badge variant="outline">≤ £{result.parsed.budget}</Badge>
                )}
                {result.parsed.isGift && (
                  <Badge variant="secondary">Gift mode</Badge>
                )}
                {result.parsed.themes.map((t) => (
                  <Badge key={t} variant="outline" className="capitalize">
                    {t}
                  </Badge>
                ))}
              </div>
              <p
                className="font-heading mt-3 text-lg font-semibold leading-snug text-emerald-950 sm:text-xl"
                id="leafy-text-reply"
              >
                {result.message}
              </p>
              <div className="mt-3">
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  className="h-11 min-h-11 gap-2 border-emerald-300 bg-white text-base"
                  aria-label="Speak Leafy’s reply"
                  onClick={() => {
                    if (speaking) stopLeafyVoice();
                    else speakLeafyReply(result, null);
                  }}
                >
                  {speaking ? (
                    <>
                      <Square className="size-4" />
                      Stop
                    </>
                  ) : (
                    <>
                      <Volume2 className="size-4" />
                      Speak this reply
                    </>
                  )}
                </Button>
              </div>
            </section>

            <div className="overflow-hidden rounded-2xl border border-emerald-200/80 bg-gradient-to-b from-white/95 via-emerald-50/25 to-cream/80 shadow-sm">
              <div className="space-y-2.5 p-2.5 sm:space-y-5 sm:p-5">
                <AskLeafyResultCards
                  picks={result.picks}
                  addedId={addedId}
                  onAdd={handleAdd}
                />
              </div>

              {(showLocal || activePicks.length > 0) && (
                <section
                  id="ask-leafy-nearest-store"
                  aria-label="Find local stores"
                  className="scroll-mt-24 space-y-2 border-t border-dashed border-emerald-300/70 bg-emerald-50/30 px-2.5 py-3 sm:space-y-3 sm:px-5 sm:py-5"
                >
                  <div className="sticky top-16 z-[12] -mx-2.5 flex flex-wrap items-start justify-between gap-2 border-b border-emerald-200/50 bg-emerald-50/95 px-2.5 py-2 backdrop-blur-sm sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0 sm:backdrop-blur-none">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800/70">
                        Nearby · continue from your matches
                      </p>
                      <h2 className="font-heading mt-0.5 text-lg font-semibold text-emerald-950 sm:text-xl">
                        Shop these nearby
                      </h2>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        Check makers near you for similar eco picks.
                      </p>
                    </div>
                    <AskLeafyStartOverButton
                      onClick={startOver}
                      className="shrink-0"
                    />
                  </div>
                  <LocalStoresPanel
                    showLocal={showLocal}
                    locationId={locationId}
                    maxMiles={maxMiles}
                    localMatches={localMatches}
                    country={activeLocation.country}
                    disabled={activePicks.length === 0}
                    onLocationChange={setLocationId}
                    onMilesChange={setMaxMiles}
                    onFind={findLocalStores}
                  />
                </section>
              )}
            </div>

            <section
              id="ask-leafy-next-steps"
              aria-label="Next steps and other tools"
              className="scroll-mt-24 space-y-4 border-t border-emerald-200/70 pt-6"
            >
              <AskLeafyNextSteps
                highlightHref={
                  /local|nearby|refill/i.test(query) ? "/local" : undefined
                }
              />
              <AskLeafyDisclaimer />
              <p className="text-center text-xs text-muted-foreground">
                Guidance from the Forest Buddies® marketplace catalog — always
                check product details before you buy.
              </p>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

/** Clearer Start over control — used in results header and near Nearby. */
function AskLeafyStartOverButton({
  onClick,
  className,
}: {
  onClick: () => void;
  className?: string;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      className={cn(
        "min-h-11 gap-1.5 rounded-2xl border-2 border-emerald-700/35 bg-white text-sm font-semibold text-emerald-950 shadow-sm hover:border-emerald-700/55 hover:bg-emerald-50",
        className
      )}
      onClick={onClick}
      aria-label="Start over — clear matches and try again"
    >
      <RotateCcw className="size-3.5 shrink-0" aria-hidden />
      Start over
    </Button>
  );
}

function VisionNearestStorePanel({
  showLocal,
  finding,
  locationId,
  maxMiles,
  stores,
  placesEngine,
  googleStatus,
  googleMessage,
  photoPreviewUrl,
  sharedWithoutPhoto = false,
  storeFilter,
  onStoreFilterChange,
  country,
  geoLabel,
  disabled,
  photoLabels,
  ecoMode = false,
  favouriteStoreIds,
  askLeafyShare = null,
  onToggleFavourite,
  buyLocalHref = "/local",
  onLocationChange,
  onMilesChange,
  onUseMyLocation,
  onFind,
}: {
  showLocal: boolean;
  finding: boolean;
  locationId: string;
  maxMiles: (typeof DISTANCE_OPTIONS_MI)[number];
  stores: NearbyStore[] | null;
  placesEngine: string;
  googleStatus: "ok" | "not_configured" | "error" | "zero_results" | null;
  googleMessage: string | null;
  photoPreviewUrl?: string | null;
  sharedWithoutPhoto?: boolean;
  storeFilter: StoreFilterBucket;
  onStoreFilterChange: (next: StoreFilterBucket) => void;
  country: "gb" | "us";
  geoLabel: string | null;
  disabled: boolean;
  photoLabels: string[];
  ecoMode?: boolean;
  favouriteStoreIds?: Set<string>;
  askLeafyShare?: {
    productIds?: string[];
    summary?: string | null;
    labels?: string[];
    categoryHint?: string | null;
    cityId?: string | null;
    maxMiles?: number | null;
    question?: string | null;
  } | null;
  onToggleFavourite?: (store: NearbyStore) => void;
  buyLocalHref?: string;
  onLocationChange: (id: string) => void;
  onMilesChange: (mi: (typeof DISTANCE_OPTIONS_MI)[number]) => void;
  onUseMyLocation: () => void;
  onFind: () => void;
}) {
  const makerStores = (stores ?? []).filter((s) => s.source === "forest-buddies");
  const livePlaces =
    googleStatus === "ok" ||
    placesEngine === "hybrid" ||
    placesEngine === "google-places";
  const ranked = rankNearbyStoresForEco(stores ?? [], Boolean(ecoMode));
  const filtered = filterStoresByBucket(ranked, storeFilter);
  // Prefer eco / zero-waste picks when ranking is on; else prefer live Google
  const nearest =
    (ecoMode
      ? filtered[0]
      : livePlaces
        ? filtered.find((s) => s.source === "google")
        : null) ??
    filtered[0] ??
    null;
  const others = filtered.filter((s) => s.id !== nearest?.id);
  const engineLabel =
    placesEngine === "hybrid"
      ? "Forest Buddies® + Google Maps"
      : placesEngine === "google-places"
        ? "Google Maps Places"
        : placesEngine === "forest-buddies"
          ? "Forest Buddies® makers"
          : placesEngine === "not_configured"
            ? "Places not configured"
            : placesEngine === "error"
              ? "Places unavailable"
              : placesEngine === "zero_results"
                ? "No Maps matches in range"
                : "Waiting for Places";

  const statusTone =
    googleStatus === "error"
      ? "border-rose-200 bg-rose-50/90 text-rose-950"
      : googleStatus === "not_configured"
        ? "border-amber-200 bg-amber-50/90 text-amber-950"
        : googleStatus === "zero_results"
          ? "border-sky-200 bg-sky-50/90 text-sky-950"
          : "border-emerald-200 bg-emerald-50/80 text-emerald-950";

  const showStatusBanner =
    Boolean(googleMessage) &&
    (googleStatus === "not_configured" ||
      googleStatus === "error" ||
      googleStatus === "zero_results");

  const showDemoMakersOnly =
    !livePlaces &&
    makerStores.length > 0 &&
    (googleStatus === "not_configured" || googleStatus === "error");

  const emptyBecauseFilter =
    (stores?.length ?? 0) > 0 && filtered.length === 0 && storeFilter !== "all";

  return (
    <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-white via-emerald-50/40 to-cream p-3 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2.5 sm:gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-heading text-base font-semibold text-primary sm:text-lg">
            <Navigation className="size-5 shrink-0 text-emerald-800" />
            Nearest store for your photo
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Hours, phone, directions, and open-now hints — {engineLabel}.
          </p>
          {photoLabels.length > 0 && (
            <p className="mt-2 text-xs text-emerald-900/80">
              Looking for:{" "}
              <span className="font-medium capitalize">
                {photoLabels.slice(0, 3).join(", ")}
              </span>
            </p>
          )}
          {geoLabel && (
            <p className="mt-1 text-xs font-medium text-emerald-900">
              Using: {geoLabel}
            </p>
          )}
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="min-h-11 flex-1 gap-1.5 touch-manipulation sm:flex-none"
            disabled={disabled || finding}
            onClick={onUseMyLocation}
          >
            <Navigation className="size-3.5" />
            Use my location
          </Button>
          <Button
            type="button"
            className="min-h-11 flex-1 gap-1.5 touch-manipulation sm:flex-none"
            disabled={disabled || finding}
            onClick={onFind}
          >
            <MapPin className="size-3.5" />
            {finding
              ? "Finding…"
              : showLocal
                ? "Update results"
                : "Find Nearest Store"}
          </Button>
        </div>
      </div>

      {photoPreviewUrl ? (
        <div className="mt-3 flex items-center gap-2.5 rounded-2xl border border-emerald-200/80 bg-white/90 px-2.5 py-2 sm:mt-4 sm:gap-4 sm:px-4 sm:py-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photoPreviewUrl}
            alt="Your uploaded photo"
            className="size-14 shrink-0 rounded-xl object-cover sm:size-20"
          />
          <div className="min-w-0">
            <p className="text-sm font-medium text-primary">Your photo</p>
            <p className="text-xs leading-snug text-muted-foreground">
              Nearby stores are matched from this Snap &amp; Match upload.
            </p>
          </div>
        </div>
      ) : sharedWithoutPhoto ? (
        <div className="mt-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/70 px-2.5 py-2.5 sm:mt-4 sm:px-4 sm:py-3">
          <p className="text-sm font-medium text-emerald-950">
            Browsing without a photo
          </p>
          <p className="mt-0.5 text-xs leading-snug text-emerald-900/75">
            Nearby stores are matched from the shared catalog finds - the
            original Snap &amp; Match photo stayed private. Add a match to the
            cart if you&apos;d like to gift it.
          </p>
        </div>
      ) : null}

      <div className="mt-3 flex flex-col gap-2.5 sm:mt-4 sm:flex-row sm:items-end sm:gap-3">
        <div className="flex-1">
          <label className="mb-1 block text-xs font-medium text-muted-foreground">
            Near
          </label>
          <select
            value={geoLabel ? "__geo__" : locationId}
            onChange={(e) => {
              const next = e.target.value;
              if (next === "__geo__") return;
              onLocationChange(next);
            }}
            className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-sm"
          >
            {geoLabel && (
              <option value="__geo__">{geoLabel}</option>
            )}
            {USER_LOCATION_OPTIONS.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.label}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:w-36">
          <label className="mb-1 block text-xs font-medium text-muted-foreground">
            Within
          </label>
          <select
            value={maxMiles}
            onChange={(e) =>
              onMilesChange(
                Number(e.target.value) as (typeof DISTANCE_OPTIONS_MI)[number]
              )
            }
            className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-sm"
          >
            {DISTANCE_OPTIONS_MI.map((mi) => (
              <option key={mi} value={mi}>
                {distanceOptionLabel(mi, country)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {showLocal && finding && (
        <p className="mt-3 text-sm text-muted-foreground sm:mt-4">
          Searching nearby…
        </p>
      )}

      {showLocal && !finding && stores && (
        <div className="mt-3 space-y-2.5 sm:mt-4 sm:space-y-3">
          {showStatusBanner && googleMessage ? (
            <div
              role="status"
              className={`rounded-xl border px-3.5 py-3 text-sm leading-relaxed ${statusTone}`}
            >
              {googleMessage}
            </div>
          ) : null}

          {showDemoMakersOnly ? (
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-900/80">
              Demo catalog makers (not live Google Maps)
            </p>
          ) : null}

          {(stores.length > 0 || storeFilter !== "all") && (
            <div
              className="-mx-0.5 flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              role="group"
              aria-label="Filter nearby stores"
            >
              {STORE_FILTER_OPTIONS.map((opt) => {
                const active = storeFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onStoreFilterChange(opt.id)}
                    className={`min-h-11 shrink-0 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors ${
                      active
                        ? "border-emerald-700 bg-emerald-800 text-cream"
                        : "border-emerald-200/90 bg-white/90 text-emerald-950 hover:border-emerald-400 hover:bg-emerald-50"
                    }`}
                    aria-pressed={active}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          {ecoMode && filtered.length > 0 ? (
            <p className="text-xs leading-relaxed text-emerald-900/85">
              Eco ranking on — zero-waste, refill, and independent makers rise
              above large supermarket chains. All / Zero-waste / Markets / Other
              chips still apply.
            </p>
          ) : null}

          {nearest ? (
            <>
              <NearbyPlacesStoreCard
                store={nearest}
                country={country}
                featured
                zeroWastePick={isZeroWastePick(nearest, ecoMode)}
                saved={favouriteStoreIds?.has(nearest.id) ?? false}
                askLeafyShare={askLeafyShare}
                onToggleFavourite={
                  onToggleFavourite
                    ? () => onToggleFavourite(nearest)
                    : undefined
                }
              />

              {others.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Other nearby stores
                  </p>
                  {others.map((store) => (
                    <NearbyPlacesStoreCard
                      key={store.id}
                      store={store}
                      country={country}
                      compact
                      zeroWastePick={isZeroWastePick(store, ecoMode)}
                      saved={favouriteStoreIds?.has(store.id) ?? false}
                      askLeafyShare={askLeafyShare}
                      onToggleFavourite={
                        onToggleFavourite
                          ? () => onToggleFavourite(store)
                          : undefined
                      }
                    />
                  ))}
                </div>
              )}
            </>
          ) : (
            <div
              role="status"
              className="rounded-xl border border-dashed border-emerald-200/80 bg-emerald-50/40 px-4 py-5 text-center sm:px-5"
            >
              <MapPin className="mx-auto size-5 text-emerald-800/70" />
              <p className="mt-2 font-medium text-primary">
                {emptyBecauseFilter
                  ? `No ${STORE_FILTER_OPTIONS.find((o) => o.id === storeFilter)?.label.toLowerCase() ?? "matching"} stores nearby`
                  : showStatusBanner
                    ? "No store cards to show yet"
                    : "No stores found in this range"}
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                {emptyBecauseFilter
                  ? "Try All, or another filter chip — results are guessed from place types and name keywords."
                  : showStatusBanner
                    ? "Adjust the city or radius after Places is available, then tap Update results."
                    : "Widen the radius or try another city — or browse "}
                {!showStatusBanner && !emptyBecauseFilter ? (
                  <>
                    <Link
                      href={buyLocalHref}
                      className="font-medium text-primary underline-offset-2 hover:underline"
                    >
                      Buy Local
                    </Link>
                    .
                  </>
                ) : null}
              </p>
              {emptyBecauseFilter ? (
                <Button
                  type="button"
                  variant="outline"
                  className="mt-3 min-h-10"
                  onClick={() => onStoreFilterChange("all")}
                >
                  Show all stores
                </Button>
              ) : null}
            </div>
          )}
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {livePlaces
              ? "Google results show live Maps data (hours/phone when available); product shelf status is not verified. Filters use place types and name keywords."
              : googleStatus === "not_configured"
                ? "Live nearby stores need GOOGLE_MAPS_API_KEY with Places API (New) enabled on Vercel."
                : googleStatus === "error"
                  ? "Fix the Places request (key, billing, or API enablement), then tap Update results."
                  : STOCK_SIMULATION_DISCLAIMER}
          </p>
        </div>
      )}
    </div>
  );
}

function LocalStoresPanel({
  showLocal,
  locationId,
  maxMiles,
  localMatches,
  country,
  disabled,
  onLocationChange,
  onMilesChange,
  onFind,
}: {
  showLocal: boolean;
  locationId: string;
  maxMiles: (typeof DISTANCE_OPTIONS_MI)[number];
  localMatches: LocalStoreMatch[] | null;
  country: "gb" | "us";
  disabled: boolean;
  onLocationChange: (id: string) => void;
  onMilesChange: (mi: (typeof DISTANCE_OPTIONS_MI)[number]) => void;
  onFind: () => void;
}) {
  const primaryProduct =
    localMatches?.[0]?.matchingProducts[0]?.product.id;

  return (
    <div className="rounded-2xl border border-border/70 bg-white/90 p-3 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2.5 sm:gap-3">
        <div>
          <p className="flex items-center gap-2 font-heading text-base font-semibold text-primary sm:text-lg">
            <Store className="size-5 text-emerald-800" />
            Find local stores
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Simulated shelf status near you — in stock, limited, or pickup —
            plus partner links when local is thin.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="min-h-11 gap-1.5 touch-manipulation"
          disabled={disabled}
          onClick={onFind}
        >
          <MapPin className="size-3.5" />
          {showLocal ? "Refresh nearby" : "Find nearby stores"}
        </Button>
      </div>

      <p className="mt-3 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-amber-950 sm:text-sm">
        {STOCK_SIMULATION_DISCLAIMER}
      </p>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <label className="mb-1 block text-xs font-medium text-muted-foreground">
            Your area
          </label>
          <select
            value={locationId}
            onChange={(e) => onLocationChange(e.target.value)}
            className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-sm"
          >
            {USER_LOCATION_OPTIONS.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.label}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:w-36">
          <label className="mb-1 block text-xs font-medium text-muted-foreground">
            Within
          </label>
          <select
            value={maxMiles}
            onChange={(e) =>
              onMilesChange(
                Number(e.target.value) as (typeof DISTANCE_OPTIONS_MI)[number]
              )
            }
            className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-sm"
          >
            {DISTANCE_OPTIONS_MI.map((mi) => (
              <option key={mi} value={mi}>
                {distanceOptionLabel(mi, country)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {showLocal && localMatches && (
        <div className="mt-4 space-y-3">
          {localMatches.length === 0 ? (
            <div className="space-y-3 rounded-xl border border-dashed border-border bg-secondary/30 px-4 py-3">
              <p className="text-sm text-muted-foreground">
                No makers in range carry these items yet. Try a wider radius,
                another city, or check Amazon UK while we grow local stock
                access.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  nativeButton={false}
                  render={
                    <Link
                      href={buildAskLeafyBuyLocalHref({
                        cityId: locationId,
                        maxMiles,
                      })}
                    />
                  }
                >
                  Open Buy Local
                </Button>
                <PartnerOutboundButton
                  platformId="amazon"
                  productName="eco sustainable products"
                />
              </div>
            </div>
          ) : (
            localMatches.map(
              ({ maker, distanceMi, matchingProducts, bestAvailability }) => (
                <div
                  key={maker.id}
                  className="rounded-xl border border-border/70 bg-cream/60 px-4 py-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium text-primary">{maker.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {maker.city} · {formatDistance(distanceMi, country)}
                        {maker.services[0] ? ` · ${maker.services[0]}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <LocalAvailabilityBadge
                        availability={
                          matchingProducts[0]?.availability ?? {
                            status: bestAvailability,
                            etaNote: "Simulated",
                          }
                        }
                      />
                      {maker.shopSlug && (
                        <Button
                          size="sm"
                          variant="outline"
                          nativeButton={false}
                          render={<Link href={`/shop/${maker.shopSlug}`} />}
                        >
                          Visit shop
                        </Button>
                      )}
                    </div>
                  </div>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    {maker.blurb}
                  </p>
                  <ul className="mt-3 space-y-2.5">
                    {matchingProducts.map(({ product, availability }) => (
                      <li
                        key={product.id}
                        className="rounded-lg border border-border/50 bg-white/70 px-3 py-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-primary">
                              {product.name}
                            </p>
                            <LocalAvailabilityBadge
                              availability={availability}
                              showNote
                              className="mt-1"
                            />
                          </div>
                          <span className="text-sm font-semibold tabular-nums text-primary">
                            £{product.price.toFixed(2)}
                          </span>
                        </div>
                        <div className="mt-2">
                          <p className="mb-1 text-[11px] font-medium text-muted-foreground">
                            If local is thin — check big stores
                          </p>
                          <ProductPartnerLinks product={product} />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            )
          )}
          <Button
            size="sm"
            variant="ghost"
            className="gap-1.5 text-primary"
            nativeButton={false}
            render={
              <Link
                href={buildAskLeafyBuyLocalHref({
                  cityId: locationId,
                  maxMiles,
                  productId: primaryProduct ?? null,
                })}
              />
            }
          >
            <MapPin className="size-3.5" />
            Open full Buy Local map
          </Button>
        </div>
      )}
    </div>
  );
}

