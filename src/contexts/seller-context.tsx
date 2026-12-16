"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useAuth } from "@/contexts/auth-context";
import { requestSellerApplicationEmail } from "@/lib/email/client";
import {
  deleteAdminCatalogProduct,
  saveSellerFirstPartyListing,
} from "@/lib/admin-catalog-products";
import {
  adoptSignedInShopApplication,
  pickOwnShopApplication,
  watchShopApplications,
  type AdminShopApplication,
} from "@/lib/admin-seller-shops";
import { freshFetch } from "@/lib/fresh-fetch";
import { useForegroundRefresh } from "@/hooks/use-foreground-refresh";
import { saveNewLeaValleyHireListing } from "@/lib/lea-valley-hire-listings";
import { isLeaValleySeller } from "@/lib/lea-valley-guest";
import {
  countOpenReportsForSeller,
  evaluateListing,
  recordFlagHits,
  resolveFlagsForProduct,
  resolveListingDecision,
} from "@/lib/moderation";
import {
  isDurableListingPhoto,
  localListingPhotoCandidate,
  prepareDurableListingImage,
} from "@/lib/listing-photo-validation";
import {
  isStudioTeeName,
  studioProductFromApplication,
} from "@/lib/studio-listing";
import {
  SELLERS_STORAGE_KEY,
  emptyAnalytics,
  emptyEarnings,
  emptyPayouts,
  emptySellerImpact,
  ensureDemoShops,
  loadAllSellers,
  normalizeSeller,
  saveAllSellers,
  slugifyShopName,
  setProductApproval as storageSetProductApproval,
  setSellerAccountStatus as storageSetSellerAccountStatus,
  setSellerTrustOverride as storageSetSellerTrustOverride,
  pauseSellerAccount as storagePauseSeller,
  resumeSellerAccount as storageResumeSeller,
  cancelSellerAccount as storageCancelSeller,
  uniqueShopSlug,
} from "@/lib/seller-storage";
import type {
  ProductApprovalStatus,
  SellerApplicationInput,
  SellerProduct,
  SellerProfile,
  SellerStatus,
  SellerTrustTier,
  SellerType,
} from "@/types";

interface SellerContextValue {
  seller: SellerProfile | null;
  loading: boolean;
  /** All seller profiles (for admin moderation) */
  allSellers: SellerProfile[];
  refreshSellers: () => void;
  applyAsSeller: (application: SellerApplicationInput) => Promise<void>;
  /** Re-POST a local pending application to Firestore (recovery / resubmit). */
  resyncPendingApplication: () => Promise<{ ok: boolean; error?: string }>;
  /**
   * Cancel a Pending seller application (server + local). Fail-loud.
   * Approved/rejected cannot be cancelled this way.
   */
  cancelPendingApplication: () => Promise<{ ok: boolean; error?: string }>;
  /** True after a durable Firestore save (or successful re-sync) this session. */
  applicationSynced: boolean;
  applicationSyncError: string | null;
  updateSellerProfile: (fields: {
    shopName?: string;
    bio?: string;
    story?: string;
    sellerType?: SellerType;
    tradingName?: string;
    servicesOffered?: string;
    professionalBackground?: string;
    companyName?: string;
    location?: string;
  }) => void;
  pauseSeller: () => void;
  resumeSeller: () => void;
  cancelSeller: () => void;
  setSellerAccountStatus: (
    uid: string,
    status: Extract<
      SellerStatus,
      "approved" | "rejected" | "pending" | "paused" | "none"
    >
  ) => void;
  setSellerTrustOverride: (
    uid: string,
    trustOverride: SellerTrustTier | null
  ) => void;
  setProductApproval: (
    sellerUid: string,
    productId: string,
    status: ProductApprovalStatus,
    reviewNote?: string
  ) => Promise<{
    ok: boolean;
    error?: string;
    liveEmail?: {
      ok: boolean;
      skipped?: boolean;
      mode?: string;
      error?: string;
    };
  }>;
  addProduct: (
    product: Omit<SellerProduct, "id" | "createdAt">
  ) => Promise<void>;
  addProducts: (
    products: Omit<SellerProduct, "id" | "createdAt">[]
  ) => Promise<number>;
  updateProduct: (
    id: string,
    product: Omit<SellerProduct, "id" | "createdAt">
  ) => Promise<void>;
  /**
   * Live listing ids whose durable shopApplications row has no marketplace
   * photo (anonymous visitors still see the placeholder).
   */
  listingsMissingDurableImage: string[];
  /** Push a local/gallery photo (or provided data URL) onto a Live listing. */
  backfillListingPhoto: (
    productId: string,
    imageUrl?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteProduct: (id: string) => void;
  requestPayout: (amount?: number) => boolean;
}

const SellerContext = createContext<SellerContextValue | undefined>(undefined);

function publishHireListingTerms(product: {
  id: string;
  listingType?: string;
  hireTerms?: string;
}) {
  if (product.listingType !== "rental") return;
  void fetch("/api/hire-listing-terms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      listingId: product.id,
      terms: product.hireTerms?.trim() ?? "",
    }),
  }).catch(() => {});
}

function prepareProduct(
  seller: SellerProfile,
  product: Omit<SellerProduct, "id" | "createdAt">,
  id: string,
  options?: { keepApprovedHire?: boolean }
): SellerProduct {
  const hits = evaluateListing(product);
  const openReports = countOpenReportsForSeller(seller.uid);
  const decision = resolveListingDecision(seller, product, hits, openReports);
  const isHire = product.listingType === "rental";
  const status = isHire
    ? options?.keepApprovedHire
      ? "approved"
      : "pending"
    : decision.status;
  const autoApproved = isHire ? false : decision.autoApproved;

  recordFlagHits({
    hits,
    productId: id,
    productName: product.name,
    sellerUid: seller.uid,
    shopName: seller.shopName,
    source: "rule",
  });

  return {
    ...product,
    subtitle: product.subtitle ?? "",
    tags: product.tags ?? [],
    status,
    autoApproved,
    reviewNote: isHire ? undefined : decision.reviewNote,
    reviewedAt: autoApproved ? new Date().toISOString() : undefined,
    flagHits: hits,
    views: product.views ?? 0,
    sales: product.sales ?? 0,
    id,
    createdAt: new Date().toISOString(),
  };
}

const STUDIO_ACCOUNT = "paarolimited@gmail.com";
const STUDIO_NAME = "forest buddies studio";

function shopNameKey(name?: string) {
  return (name ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isStudioAccount(email?: string | null) {
  return (email ?? "").trim().toLowerCase() === STUDIO_ACCOUNT;
}

function isStudioRecord(shop: SellerProfile, key: string) {
  if (key.startsWith("demo-") || (shop.uid ?? "").startsWith("demo-")) return false;
  return (
    shopNameKey(shop.shopName) === STUDIO_NAME ||
    shopNameKey(shop.companyName) === STUDIO_NAME ||
    key === "forest-buddies-studio" ||
    shop.slug === "forest-buddies-studio"
  );
}

function isApprovedTwin(mine: SellerProfile, shop: SellerProfile): boolean {
  const shopUid = shop.uid ?? "";
  if (!shopUid || shopUid === mine.uid || shopUid.startsWith("demo-")) return false;
  if (shop.status !== "approved") return false;
  const name = shopNameKey(mine.shopName);
  const company = shopNameKey(mine.companyName);
  const otherName = shopNameKey(shop.shopName);
  const otherCompany = shopNameKey(shop.companyName);
  if (name && (otherName === name || otherCompany === name)) return true;
  if (company && (otherName === company || otherCompany === company)) return true;
  const slug = mine.slug || slugifyShopName(mine.shopName);
  if (shop.slug === slug || shopUid === slug) return true;
  return (
    shopUid === "forest-buddies-studio" &&
    (slugifyShopName(mine.shopName) === "forest-buddies-studio" ||
      slug.startsWith("forest-buddies-studio") ||
      slugifyShopName(mine.companyName ?? "") === "forest-buddies-studio")
  );
}

/** Pending profile plus the Approved row Admin already stored for this shop. */
export function sellerReadingApprovedShop(
  mine: SellerProfile | null,
  shops: SellerProfile[]
): SellerProfile | null {
  if (!mine || mine.status !== "pending") return mine;
  const approved = shops.find((shop) => isApprovedTwin(mine, shop));
  if (!approved) return mine;
  return {
    ...mine,
    status: "approved",
    approvedAt: approved.approvedAt,
  };
}

/**
 * The signed-in account has no profile, so /seller shows the application form.
 * Admin already has one Approved Forest Buddies Studio shop. Use that shop.
 */
export function sellerForSignedInAccount(
  mine: SellerProfile | null,
  shops: SellerProfile[],
  email?: string | null,
  uid?: string | null
): SellerProfile | null {
  const read = sellerReadingApprovedShop(mine, shops);
  if (!isStudioAccount(email) || !uid) {
    if (read && isStudioRecord(read, read.uid)) return null;
    return read;
  }
  if (
    read &&
    read.status !== "none" &&
    read.status !== "pending" &&
    !isStudioRecord(read, read.uid)
  ) {
    return read;
  }
  const studios = shops.filter(
    (shop) => shop.status === "approved" && isStudioRecord(shop, shop.uid)
  );
  const studio =
    studios.find((shop) => shop.products.length > 0) ?? studios[0];
  if (!studio) return read;
  const products =
    read && isStudioRecord(read, read.uid) && read.products.length > 0
      ? read.products
      : studio.products;
  return {
    ...studio,
    uid,
    email: STUDIO_ACCOUNT,
    status: "approved",
    sellerType: studio.sellerType ?? read?.sellerType ?? "business",
    companyName: studio.companyName || studio.shopName,
    products,
  };
}

async function rememberStudioListingAuthed(
  product: {
    id: string;
    name: string;
    price: number;
    category: string;
    listingType?: string;
    stock?: number;
  },
  getIdToken: () => Promise<string>
) {
  const slug =
    shopNameKey(product.name) === "forest buddies organic tee"
      ? "forest-buddies-organic-tee"
      : product.id;
  const id = `studio-product-${slug}`
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  try {
    const idToken = await getIdToken();
    await fetch("/api/shop-applications", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        id,
        shopName: "Forest Buddies Studio",
        sellerType: "business",
        companyName: "Forest Buddies Studio",
        servicesOffered: JSON.stringify({
          name: product.name,
          price: product.price,
          category: product.category,
          listingType: product.listingType ?? "product",
          stock: product.stock ?? 0,
        }),
        email: STUDIO_ACCOUNT,
        appliedAt: new Date().toISOString(),
      }),
    });
  } catch (err) {
    console.warn("[seller] Studio listing was not saved", err);
  }
}

type StudioApplication = {
  id?: string;
  shopName?: string;
  sellerType?: string;
  companyName?: string;
  servicesOffered?: string;
  email?: string;
  status?: string;
  appliedAt?: string;
};

/** The Approved Forest Buddies Studio row Admin already lists. Not a new shop. */
function studioFromApplication(
  row: StudioApplication,
  uid: string
): SellerProfile | null {
  const shopName = (row.shopName ?? "").trim();
  const id = (row.id ?? "").trim();
  if (id.startsWith("studio-product-")) return null;
  const named =
    shopNameKey(shopName) === STUDIO_NAME ||
    shopNameKey(row.companyName) === STUDIO_NAME ||
    id === "forest-buddies-studio";
  // Admin already lists this one shop as Approved. Its shared status field
  // can still say pending. Read that row; do not create another shop.
  if (!named || (row.status !== "approved" && id !== "forest-buddies-studio")) {
    return null;
  }
  return {
    uid,
    email: STUDIO_ACCOUNT,
    shopName: shopName || "Forest Buddies Studio",
    slug: id || "forest-buddies-studio",
    sellerType: row.sellerType === "individual" ? "individual" : "business",
    bio: "",
    companyName: (row.companyName ?? "").trim() || shopName || "Forest Buddies Studio",
    servicesOffered: row.servicesOffered,
    status: "approved",
    appliedAt: row.appliedAt,
    products: [],
    earnings: emptyEarnings(),
    analytics: emptyAnalytics(),
    payouts: emptyPayouts(),
  };
}

/**
 * The seller page reads only the signed-in profile. Admin approval of this
 * application was stored on a separate row. Copy that approval onto the
 * existing profile and drop the extra row. Other shops stay as stored.
 */
function adoptApprovedShop(
  all: Record<string, SellerProfile>,
  uid: string,
  email?: string | null
): boolean {
  const mine = all[uid];
  if (!mine || mine.status !== "pending") return false;
  const extraKey = Object.keys(all).find(
    (key) => key !== uid && isApprovedTwin(mine, { ...all[key], uid: all[key].uid || key })
  );
  if (!extraKey) return false;
  if (isStudioRecord(all[extraKey], extraKey) && !isStudioAccount(email)) return false;
  all[uid] = {
    ...mine,
    status: "approved",
    approvedAt: all[extraKey].approvedAt || new Date().toISOString(),
  };
  if (extraKey === "forest-buddies-studio") delete all[extraKey];
  return true;
}

export function SellerProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [seller, setSeller] = useState<SellerProfile | null>(null);
  const [allSellers, setAllSellers] = useState<SellerProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [applicationSynced, setApplicationSynced] = useState(false);
  const [applicationSyncError, setApplicationSyncError] = useState<
    string | null
  >(null);

  const readStudio = useRef<SellerProfile | null>(null);
  const [shopSyncGeneration, setShopSyncGeneration] = useState(0);
  const postedListings = useRef(new Set<string>());
  const sharedTeeApproved = useRef(false);
  const syncedPendingApplications = useRef(new Set<string>());
  const pendingApplicationSyncInFlight = useRef(new Set<string>());

  const withApprovedTee = useCallback((profile: SellerProfile | null) => {
    if (!profile || !sharedTeeApproved.current) return profile;
    if (
      !profile.products.some(
        (product) =>
          isStudioTeeName(product.name) && product.status !== "approved"
      )
    ) {
      return profile;
    }
    return {
      ...profile,
      products: profile.products.map((product) =>
        isStudioTeeName(product.name)
          ? {
              ...product,
              status: "approved" as const,
              autoApproved: false,
            }
          : product
      ),
    };
  }, []);

  const refreshSellers = useCallback(() => {
    ensureDemoShops();
    const all = loadAllSellers();
    if (user && adoptApprovedShop(all, user.uid, user.email)) {
      saveAllSellers(all);
    }
    const list = Object.values(all).map(normalizeSeller);
    setAllSellers(list);
    if (!user) return;
    const mine = all[user.uid] ? normalizeSeller(all[user.uid]) : null;
    const local = sellerForSignedInAccount(mine, list, user.email, user.uid);
    if (local && local.status !== "none") {
      setSeller(withApprovedTee(local));
      return;
    }
    if (isStudioAccount(user.email) && readStudio.current) {
      setSeller(withApprovedTee({ ...readStudio.current, uid: user.uid }));
      return;
    }
    setSeller(withApprovedTee(local));
  }, [user, withApprovedTee]);

  // Background the tab (mobile Safari) and come back after Admin approves.
  useForegroundRefresh(() => setShopSyncGeneration((n) => n + 1));

  useEffect(() => {
    // Soft-launch demos + any approved shops — seed even when logged out so
    // /marketplace and /shop match Admin Sellers on the same device.
    let cancelled = false;
    ensureDemoShops();
    const localProfile = user ? loadAllSellers()[user.uid] : null;
    const localReady = Boolean(
      localProfile && localProfile.status && localProfile.status !== "none"
    );
    // Block the hub only when this device has nothing to show yet.
    if (!localReady) setLoading(true);
    refreshSellers();
    if (!user) {
      readStudio.current = null;
      setSeller(null);
      setApplicationSynced(false);
      setApplicationSyncError(null);
      setLoading(false);
      return;
    }
    setApplicationSynced(syncedPendingApplications.current.has(user.uid));
    setApplicationSyncError(null);
    // Every signed-in account, not only Studio. A phone has its own
    // localStorage, so the approved shop has to be read from Firestore.
    void (async () => {
      try {
        const token = await user.getIdToken().catch(() => null);
        const headers: HeadersInit = {};
        if (token) {
          (headers as Record<string, string>).Authorization = `Bearer ${token}`;
        }
        const res = await freshFetch("/api/shop-applications", { headers });
        const body = (
          res.ok ? await res.json() : { applications: [] }
        ) as { applications?: AdminShopApplication[] };
        if (cancelled) return;
        const applications = body.applications ?? [];
        if (!isStudioAccount(user.email)) {
          const match = pickOwnShopApplication(applications, {
            uid: user.uid,
            email: user.email,
          });
          if (!match) return;
          const all = loadAllSellers();
          const local = all[user.uid] ? normalizeSeller(all[user.uid]) : null;
          // A phone with no shop (or only a pending application) adopts the
          // Firestore row. An approved or paused shop already on this device
          // is left as-is so desktop localStorage is not rewritten.
          if (
            local &&
            (local.status === "approved" || local.status === "paused") &&
            local.shopName.trim().length > 0
          ) {
            return;
          }
          const next = adoptSignedInShopApplication(
            local,
            match,
            user.uid,
            user.email
          );
          if (!next) return;
          all[user.uid] = next;
          saveAllSellers(all);
          refreshSellers();
          return;
        }
        const tee = applications
          .map((application) =>
            studioProductFromApplication({
              id: application.id ?? "",
              servicesOffered: application.servicesOffered,
              status: application.status,
              appliedAt: application.appliedAt,
            })
          )
          .find((product) => product && isStudioTeeName(product.name));
        sharedTeeApproved.current = tee?.status === "approved";
        if (sharedTeeApproved.current) {
          const all = loadAllSellers();
          const mine = all[user.uid];
          if (
            mine?.products.some(
              (product) =>
                isStudioTeeName(product.name) && product.status !== "approved"
            )
          ) {
            all[user.uid] = {
              ...mine,
              products: mine.products.map((product) =>
                isStudioTeeName(product.name)
                  ? {
                      ...product,
                      status: "approved" as const,
                      autoApproved: false,
                      reviewedAt: new Date().toISOString(),
                    }
                  : product
              ),
            };
            saveAllSellers(all);
          }
        }
        const row = applications.find((application) =>
          studioFromApplication(application, user.uid)
        );
        const shop = row ? studioFromApplication(row, user.uid) : null;
        readStudio.current = shop;
        if (shop) {
          setSeller((current) =>
            withApprovedTee(
              current?.products?.length
                ? { ...shop, products: current.products, uid: user.uid }
                : shop
            )
          );
        }
      } catch {
        if (isStudioAccount(user.email)) readStudio.current = null;
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, refreshSellers, shopSyncGeneration, withApprovedTee]);

  useEffect(() => {
    if (!user || !isStudioAccount(user.email)) return;
    const mine = allSellers.find((shop) => shop.uid === user.uid);
    const profile = sellerForSignedInAccount(
      seller,
      allSellers,
      user.email,
      user.uid
    );
    const products = [...(profile?.products ?? []), ...(mine?.products ?? [])];
    for (const product of products) {
      if (postedListings.current.has(product.id)) continue;
      if ((product.status ?? "pending") !== "pending") continue;
      const onStudio =
        shopNameKey(product.name) === "forest buddies organic tee" ||
        (mine != null && isStudioRecord(mine, mine.uid)) ||
        (profile != null && isStudioRecord(profile, profile.uid));
      if (!onStudio) continue;
      postedListings.current.add(product.id);
      void rememberStudioListingAuthed(product, () => user.getIdToken());
    }
  }, [user, seller, allSellers]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key && e.key !== SELLERS_STORAGE_KEY) return;
      refreshSellers();
    };
    const onCustom = () => refreshSellers();
    window.addEventListener("storage", onStorage);
    window.addEventListener("forest-buddies-sellers-updated", onCustom);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("forest-buddies-sellers-updated", onCustom);
    };
  }, [refreshSellers]);

  // Pending sellers: adopt Firestore approval so seller UI flips to Approved
  // after admin approve (same device or another browser).
  // Approved sellers: overlay listing review status from application.listings.
  useEffect(() => {
    if (!user?.uid || !seller) return;
    if (seller.status !== "pending" && seller.status !== "approved") return;
    const uid = user.uid;
    const uidKey = uid.trim().toLowerCase();
    const email = (user.email ?? seller.email ?? "").trim().toLowerCase();
    const slug = (seller.slug || slugifyShopName(seller.shopName)).toLowerCase();
    const shop = seller.shopName.trim().toLowerCase();
    const watchingPending = seller.status === "pending";
    return watchShopApplications({
      onRows: (rows) => {
        const match = rows.find((row) => {
          const rowId = row.id.trim().toLowerCase();
          const rowSlug = (row.slug || "").trim().toLowerCase();
          const rowEmail = (row.email ?? "").trim().toLowerCase();
          const rowName = row.shopName.trim().toLowerCase();
          const identity =
            rowId === uidKey ||
            rowId === slug ||
            (Boolean(slug) && rowSlug === slug) ||
            (Boolean(email) && rowEmail === email) ||
            (Boolean(shop) && rowName === shop);
          if (!identity) return false;
          if (watchingPending) return row.status === "approved";
          return row.status === "approved" || row.status === "pending";
        });
        if (!match) return;
        if (watchingPending && match.status === "approved") {
          storageSetSellerAccountStatus(uid, "approved");
          refreshSellers();
          return;
        }
        if (!watchingPending || match.status === "approved") {
          const listings = match.listings ?? [];
          if (listings.length === 0) return;
          const all = loadAllSellers();
          const mine = all[uid];
          if (!mine) return;
          let changed = false;
          const products = mine.products.map((product) => {
            const listing = listings.find((row) => row.id === product.id);
            if (!listing || listing.status === product.status) return product;
            changed = true;
            return {
              ...product,
              status: listing.status,
              reviewedAt:
                listing.status === "pending"
                  ? product.reviewedAt
                  : new Date().toISOString(),
              autoApproved: false,
            };
          });
          if (!changed) return;
          all[uid] = { ...mine, products };
          saveAllSellers(all);
          refreshSellers();
        }
      },
      getAccessToken: async () => {
        try {
          return await user.getIdToken();
        } catch {
          return null;
        }
      },
    });
  }, [
    user?.uid,
    user?.email,
    seller?.status,
    seller?.slug,
    seller?.shopName,
    seller?.email,
    refreshSellers,
  ]);


  const postShopApplication = useCallback(
    async (
      profile: SellerProfile,
      opts?: { signal?: AbortSignal; source?: string }
    ): Promise<{
      ok: boolean;
      receivedEmailSent?: boolean;
      error?: string;
      hint?: string;
    }> => {
      if (!user) {
        return { ok: false, error: "You must be signed in to apply." };
      }
      const uid = user.uid;
      const email = profile.email || user.email || "";
      console.info("[seller-application] save attempt", {
        uid,
        email: email || null,
        shopName: profile.shopName,
        source: opts?.source ?? "client",
      });
      try {
        // Force refresh so REST/rules see a fresh ID token (not a near-expiry cache).
        const idToken = await user.getIdToken(true);
        const res = await fetch("/api/shop-applications", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          keepalive: true,
          signal: opts?.signal,
          body: JSON.stringify({
            id: uid,
            slug: profile.slug || slugifyShopName(profile.shopName),
            shopName: profile.shopName,
            sellerType: profile.sellerType ?? "business",
            companyName: profile.companyName ?? profile.shopName,
            servicesOffered: profile.servicesOffered ?? "",
            email,
            name: user.displayName ?? profile.shopName,
            appliedAt: profile.appliedAt || new Date().toISOString(),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          receivedEmailSent?: boolean;
          error?: string;
          code?: string;
          reason?: string;
          hint?: string;
          projectId?: string | null;
          path?: string | null;
          denialPath?: string | null;
          credentialPath?: string | null;
        };
        if (!res.ok) {
          const reason = data.reason || data.code || null;
          const friendly =
            reason === "api_key_restricted"
              ? "We could not reach the review queue from this server (API key restriction). Please try again later or ask an admin to check Firebase API key settings."
              : reason === "missing_auth"
                ? "Please sign in again, then resubmit your seller application."
                : reason === "rules_denied" ||
                    reason === "service_account_denied" ||
                    reason === "service_account_invalid" ||
                    reason === "app_check_denied" ||
                    reason === "permission_denied"
                  ? "Your application could not be saved (permissions). Please try again later or contact support."
                  : data.error ||
                    "Could not save your seller application. Please try again.";
          const hint =
            data.hint ||
            (reason
              ? `Reason: ${reason}${data.path ? ` on ${data.path}` : ""}${
                  data.projectId ? ` (project ${data.projectId})` : ""
                }`
              : null);
          const message = hint ? `${friendly}\n\n${hint}` : friendly;
          console.error(
            `[seller-application] save failed reason=${reason ?? "unknown"}`,
            {
              uid,
              email: email || null,
              status: res.status,
              code: data.code ?? null,
              reason,
              denialPath: data.denialPath ?? null,
              credentialPath: data.credentialPath ?? null,
              path: data.path ?? null,
              projectId: data.projectId ?? null,
              hint,
              error: friendly,
              source: opts?.source ?? "client",
            }
          );
          return { ok: false, error: message, hint: hint ?? undefined };
        }
        console.info("[seller-application] save succeeded", {
          uid,
          email: email || null,
          shopName: profile.shopName,
          source: opts?.source ?? "client",
        });
        return {
          ok: true,
          receivedEmailSent: data.receivedEmailSent === true,
        };
      } catch (err) {
        if (opts?.signal?.aborted) {
          return { ok: false, error: "cancelled" };
        }
        const message =
          err instanceof Error
            ? err.message
            : "Could not save your seller application. Please try again.";
        console.error("[seller-application] save failed", {
          uid,
          email: email || null,
          error: message,
          source: opts?.source ?? "client",
        });
        return { ok: false, error: message };
      }
    },
    [user]
  );

  // Recover broken pending applications: local shows Pending but Firestore
  // never got the doc (or only a legacy slug doc exists). Re-POST is
  // idempotent (409 returns existing) and email is deduped server-side.
  useEffect(() => {
    if (!user?.uid || !seller || seller.status !== "pending") return;
    const uid = user.uid;
    if (
      syncedPendingApplications.current.has(uid) ||
      pendingApplicationSyncInFlight.current.has(uid)
    ) {
      return;
    }
    const inFlight = pendingApplicationSyncInFlight.current;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      inFlight.add(uid);
      void postShopApplication(seller, {
        signal: controller.signal,
        source: "pending-resync",
      }).then((result) => {
        inFlight.delete(uid);
        if (controller.signal.aborted) return;
        if (result.ok) {
          syncedPendingApplications.current.add(uid);
          setApplicationSynced(true);
          setApplicationSyncError(null);
          return;
        }
        if (result.error === "cancelled") return;
        setApplicationSynced(false);
        setApplicationSyncError(
          result.error ||
            "We could not reach the review queue. Tap Resubmit to try again."
        );
      });
    }, 400);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      inFlight.delete(uid);
    };
  }, [
    user?.uid,
    seller,
    postShopApplication,
  ]);

  const persistCurrent = useCallback(
    (next: SellerProfile | null) => {
      if (!user) return;
      const all = loadAllSellers();
      if (next) {
        all[user.uid] = next;
      } else {
        delete all[user.uid];
      }
      saveAllSellers(all);
      setSeller(next);
      setAllSellers(Object.values(all).map(normalizeSeller));
    },
    [user]
  );

  const applyAsSeller = useCallback(
    async (application: SellerApplicationInput) => {
      if (!user) {
        throw new Error("You must be signed in to apply as a seller.");
      }
      const all = loadAllSellers();
      const existing = all[user.uid];
      const sellerType = application.sellerType;
      const tradingName = application.tradingName?.trim() || undefined;
      const companyName = application.companyName?.trim() || undefined;
      const shopName =
        application.shopName.trim() ||
        tradingName ||
        companyName ||
        "My Forest Shop";

      const profile: SellerProfile = {
        uid: user.uid,
        email: user.email ?? "",
        shopName,
        slug: uniqueShopSlug(shopName, all, user.uid),
        sellerType,
        bio: application.bio.trim(),
        story: (application.story ?? "").trim(),
        location: application.location?.trim() || undefined,
        tradingName: sellerType === "individual" ? tradingName || shopName : undefined,
        servicesOffered:
          sellerType === "individual"
            ? application.servicesOffered?.trim() || undefined
            : application.servicesOffered?.trim() || undefined,
        professionalBackground:
          sellerType === "individual"
            ? application.professionalBackground?.trim() || undefined
            : undefined,
        companyName:
          sellerType === "business" ? companyName || shopName : undefined,
        impact: existing?.impact?.length
          ? existing.impact
          : emptySellerImpact(),
        status: "pending" as SellerStatus,
        appliedAt: new Date().toISOString(),
        approvedAt: undefined,
        pausedAt: undefined,
        canceledAt: undefined,
        products: existing?.products ?? [],
        earnings:
          existing?.products?.length
            ? existing.earnings
            : emptyEarnings(),
        analytics:
          existing?.products?.length
            ? existing.analytics
            : emptyAnalytics(),
        payouts:
          existing?.products?.length
            ? existing.payouts
            : emptyPayouts(),
        payoutMethod: existing?.payoutMethod,
        trustOverride: existing?.trustOverride,
        coverImageUrl: existing?.coverImageUrl,
        founderNote: existing?.founderNote,
        impactStory: existing?.impactStory,
      };

      // Durable Firestore write first — never mark Pending locally if save fails.
      // Applicant Pending + missing Admin row was the #16 residual bug.
      const save = await postShopApplication(profile, { source: "apply" });
      if (!save.ok) {
        setApplicationSynced(false);
        setApplicationSyncError(
          save.error ||
            "Could not save your seller application. Please try again."
        );
        throw new Error(
          save.error ||
            "Could not save your seller application. Please try again."
        );
      }

      persistCurrent(profile);
      syncedPendingApplications.current.add(user.uid);
      setApplicationSynced(true);
      setApplicationSyncError(null);

      // Backup Resend confirmation if server did not send; never fail submit.
      if (profile.email && !save.receivedEmailSent) {
        try {
          const mail = await requestSellerApplicationEmail({
            email: profile.email,
            name: user.displayName ?? profile.shopName,
            shopName: profile.shopName,
            sellerType: profile.sellerType ?? "business",
            servicesOffered: profile.servicesOffered ?? null,
            applicationId: user.uid,
            slug: profile.slug,
            idToken: await user.getIdToken(),
          });
          if (!mail.ok) {
            console.warn("[email] seller-application failed", {
              to: profile.email,
              error: mail.error,
            });
          }
        } catch (err) {
          console.warn("[email] seller-application failed", err);
        }
      }
    },
    [user, persistCurrent, postShopApplication]
  );

  const resyncPendingApplication = useCallback(async () => {
    if (!user || !seller || seller.status !== "pending") {
      return {
        ok: false,
        error: "No pending seller application to resubmit.",
      };
    }
    pendingApplicationSyncInFlight.current.add(user.uid);
    const result = await postShopApplication(seller, {
      source: "manual-resubmit",
    });
    pendingApplicationSyncInFlight.current.delete(user.uid);
    if (result.ok) {
      syncedPendingApplications.current.add(user.uid);
      setApplicationSynced(true);
      setApplicationSyncError(null);
      return { ok: true };
    }
    const message =
      result.error ||
      "We could not reach the review queue. Please try again.";
    setApplicationSynced(false);
    setApplicationSyncError(message);
    return { ok: false, error: message };
  }, [user, seller, postShopApplication]);

  const cancelPendingApplication = useCallback(async () => {
    if (!user) {
      return { ok: false, error: "You must be signed in to cancel." };
    }
    if (!seller || seller.status !== "pending") {
      return {
        ok: false,
        error: "Only a pending seller application can be cancelled.",
      };
    }
    const uid = user.uid;
    const email = seller.email || user.email || "";
    console.info("[seller-application] cancel attempt", {
      uid,
      email: email || null,
      shopName: seller.shopName,
      source: "client",
    });
    try {
      const idToken = await user.getIdToken(true);
      const res = await fetch("/api/shop-applications", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          slug: seller.slug || slugifyShopName(seller.shopName),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        conflictStatus?: string;
      };
      if (!res.ok) {
        const message =
          data.error ||
          "Could not cancel your seller application. Please try again.";
        console.error("[seller-application] cancel failed", {
          uid,
          email: email || null,
          status: res.status,
          code: data.code ?? null,
          conflictStatus: data.conflictStatus ?? null,
          error: message,
          source: "client",
        });
        // If admin already approved, adopt that status locally.
        if (res.status === 409 && data.conflictStatus === "approved") {
          storageSetSellerAccountStatus(uid, "approved");
          refreshSellers();
        }
        return { ok: false, error: message };
      }

      // Clear local pending so the form returns and resync cannot recreate.
      syncedPendingApplications.current.delete(uid);
      pendingApplicationSyncInFlight.current.delete(uid);
      setApplicationSynced(false);
      setApplicationSyncError(null);
      storageCancelSeller(uid);
      refreshSellers();
      console.info("[seller-application] cancel succeeded", {
        uid,
        email: email || null,
        shopName: seller.shopName,
        source: "client",
      });
      return { ok: true };
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Could not cancel your seller application. Please try again.";
      console.error("[seller-application] cancel failed", {
        uid,
        email: email || null,
        error: message,
        source: "client",
      });
      return { ok: false, error: message };
    }
  }, [user, seller, refreshSellers]);

  const updateSellerProfile = useCallback(
    (fields: {
      shopName?: string;
      bio?: string;
      story?: string;
      sellerType?: SellerType;
      tradingName?: string;
      servicesOffered?: string;
      professionalBackground?: string;
      companyName?: string;
      location?: string;
    }) => {
      if (!seller || !user) return;
      const all = loadAllSellers();
      const nextName = fields.shopName?.trim() ?? seller.shopName;
      persistCurrent({
        ...seller,
        shopName: nextName,
        slug:
          nextName !== seller.shopName
            ? uniqueShopSlug(nextName, all, user.uid)
            : seller.slug || uniqueShopSlug(nextName, all, user.uid),
        bio: fields.bio !== undefined ? fields.bio.trim() : seller.bio,
        story: fields.story !== undefined ? fields.story.trim() : seller.story,
        sellerType:
          fields.sellerType !== undefined
            ? fields.sellerType
            : seller.sellerType,
        tradingName:
          fields.tradingName !== undefined
            ? fields.tradingName.trim() || undefined
            : seller.tradingName,
        servicesOffered:
          fields.servicesOffered !== undefined
            ? fields.servicesOffered.trim() || undefined
            : seller.servicesOffered,
        professionalBackground:
          fields.professionalBackground !== undefined
            ? fields.professionalBackground.trim() || undefined
            : seller.professionalBackground,
        companyName:
          fields.companyName !== undefined
            ? fields.companyName.trim() || undefined
            : seller.companyName,
        location:
          fields.location !== undefined
            ? fields.location.trim() || undefined
            : seller.location,
      });
    },
    [seller, user, persistCurrent]
  );

  const pauseSeller = useCallback(() => {
    if (!user) return;
    storagePauseSeller(user.uid);
    refreshSellers();
  }, [user, refreshSellers]);

  const resumeSeller = useCallback(() => {
    if (!user) return;
    storageResumeSeller(user.uid);
    refreshSellers();
  }, [user, refreshSellers]);

  const cancelSeller = useCallback(() => {
    if (!user) return;
    storageCancelSeller(user.uid);
    refreshSellers();
  }, [user, refreshSellers]);

  const setSellerAccountStatus = useCallback(
    (
      uid: string,
      status: Extract<
        SellerStatus,
        "approved" | "rejected" | "pending" | "paused" | "none"
      >
    ) => {
      storageSetSellerAccountStatus(uid, status);
      refreshSellers();
    },
    [refreshSellers]
  );

  const setSellerTrustOverride = useCallback(
    (uid: string, trustOverride: SellerTrustTier | null) => {
      storageSetSellerTrustOverride(uid, trustOverride);
      refreshSellers();
    },
    [refreshSellers]
  );

  const [listingsMissingDurableImage, setListingsMissingDurableImage] =
    useState<string[]>([]);

  const postShopListing = useCallback(
    async (
      profile: SellerProfile,
      product: SellerProduct
    ): Promise<{
      ok: boolean;
      error?: string;
      hint?: string;
      listing?: { imageUrl?: string; status?: string };
    }> => {
      if (!user) {
        return { ok: false, error: "You must be signed in to submit a listing." };
      }
      console.info("[seller-listing] save attempt", {
        uid: user.uid,
        email: profile.email || user.email || null,
        listingId: product.id,
        status: product.status ?? "pending",
        source: "client",
      });
      try {
        const localPhoto = localListingPhotoCandidate(product);
        let imageUrl = product.imageUrl?.trim() || localPhoto;
        if (imageUrl) {
          const prepared = await prepareDurableListingImage(imageUrl);
          if (!prepared.ok) {
            return { ok: false, error: prepared.error };
          }
          imageUrl = prepared.imageUrl;
          if (prepared.shrank) {
            console.info("[seller-listing] shrank oversized photo for durable save", {
              listingId: product.id,
              chars: imageUrl.length,
            });
          }
        }
        const idToken = await user.getIdToken(true);
        const res = await fetch("/api/shop-applications", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            action: "upsert-listing",
            applicationId: profile.uid,
            slug: profile.slug || slugifyShopName(profile.shopName),
            email: profile.email || user.email || "",
            listing: {
              id: product.id,
              name: product.name,
              price: product.price,
              category: product.category,
              listingType: product.listingType ?? "product",
              status: product.status ?? "pending",
              stock: product.stock,
              imageUrl,
              description: product.description,
              subtitle: product.subtitle,
              materials: product.materials,
              tags: product.tags,
              ecoScore: product.ecoScore,
              madeIn: product.madeIn,
              careNotes: product.careNotes,
              dimensions: product.dimensions,
              fitGuide: product.fitGuide,
              duration: product.duration,
              hirePeriod: product.hirePeriod,
              hirePeriodUnit: product.hirePeriodUnit,
              minHirePeriods: product.minHirePeriods,
              maxHirePeriods: product.maxHirePeriods,
              hireTerms: product.hireTerms,
              priceNote: product.priceNote,
              deliveryMode: product.deliveryMode,
              deliveryNote: product.deliveryNote,
              availabilityNote: product.availabilityNote,
              whatsIncluded: product.whatsIncluded,
              requirements: product.requirements,
              groupSize: product.groupSize,
              bookableSlots: product.bookableSlots,
              depositAmount: product.depositAmount,
              pickupDelivery: product.pickupDelivery,
              condition: product.condition,
              vehicleMake: product.vehicleMake,
              vehicleModel: product.vehicleModel,
              vehicleYear: product.vehicleYear,
              oemNote: product.oemNote,
            },
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          reason?: string;
          code?: string;
          hint?: string;
          listing?: { imageUrl?: string; status?: string };
        };
        if (!res.ok) {
          const reason = data.reason || data.code || null;
          const serverMessage =
            typeof data.error === "string" && data.error.trim()
              ? data.error.trim()
              : null;
          const friendly =
            reason === "api_key_restricted"
              ? "We could not reach the review queue from this server (API key restriction). Please try again later or ask an admin to check Firebase API key settings."
              : reason === "missing_auth"
                ? "Please sign in again, then resubmit your listing."
                : reason === "rules_denied" ||
                    reason === "service_account_denied" ||
                    reason === "service_account_invalid" ||
                    reason === "not_configured"
                  ? serverMessage ||
                    "Your listing could not be saved (permissions). Admin must either set Vercel env FIREBASE_SERVICE_ACCOUNT (single-line JSON, Cloud Datastore User on rootrewards-76775) and redeploy, or run: firebase login && firebase use rootrewards-76775 && npm run deploy:rules. Check GET /api/shop-applications/diagnostics → listingsDryRun."
                  : reason === "permission_denied"
                    ? serverMessage ||
                      "Your listing could not be saved (permissions). Ask an admin to deploy Firestore rules or set FIREBASE_SERVICE_ACCOUNT."
                    : serverMessage ||
                      "Could not save your listing for admin review. Please try again.";
          console.warn("[seller-listing] save failed", {
            uid: user.uid,
            listingId: product.id,
            reason,
            error: data.error,
          });
          return { ok: false, error: friendly, hint: data.hint };
        }
        if (
          imageUrl &&
          !isDurableListingPhoto(data.listing?.imageUrl)
        ) {
          console.warn("[seller-listing] save missing durable imageUrl", {
            listingId: product.id,
          });
          return {
            ok: false,
            error:
              "Listing saved but the photo did not stick on the marketplace. Try a smaller photo or re-upload.",
            listing: data.listing,
          };
        }
        console.info("[seller-listing] save succeeded", {
          uid: user.uid,
          listingId: product.id,
          status: product.status ?? "pending",
          imageChars: data.listing?.imageUrl?.length ?? 0,
        });
        return { ok: true, listing: data.listing };
      } catch (err) {
        console.warn("[seller-listing] save failed", err);
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : "Could not save your listing for admin review. Please try again.",
        };
      }
    },
    [user]
  );

  // Backfill local-only Seller Hub products onto shopApplications.listings
  // (pre-#24 localStorage rows, or any durable write that never landed) so
  // Admin → Sellers → [shop] can show Pending with Approve / Reject.
  // Also backfill missing durable imageUrl from localStorage / gallery, and
  // keep a Seller Hub prompt list when Live rows still lack a marketplace photo.
  const listingResyncAttempted = useRef(new Set<string>());
  useEffect(() => {
    if (!user?.uid || !seller || seller.status !== "approved") return;
    const uid = user.uid;
    const uidKey = uid.trim().toLowerCase();
    const email = (user.email ?? seller.email ?? "").trim().toLowerCase();
    const slug = (seller.slug || slugifyShopName(seller.shopName)).toLowerCase();
    const shopName = seller.shopName.trim().toLowerCase();
    return watchShopApplications({
      onRows: (rows) => {
        const match = rows.find((row) => {
          if (row.status !== "approved") return false;
          const rowId = row.id.trim().toLowerCase();
          const rowSlug = (row.slug || "").trim().toLowerCase();
          const rowEmail = (row.email ?? "").trim().toLowerCase();
          const rowName = row.shopName.trim().toLowerCase();
          return (
            rowId === uidKey ||
            rowId === slug ||
            (Boolean(slug) && rowSlug === slug) ||
            (Boolean(email) && rowEmail === email) ||
            (Boolean(shopName) && rowName === shopName)
          );
        });
        if (!match) {
          setListingsMissingDurableImage([]);
          return;
        }
        const remoteById = new Map(
          (match.listings ?? []).map((row) => [row.id, row])
        );
        const all = loadAllSellers();
        const mine = all[uid];
        if (!mine?.products?.length) {
          setListingsMissingDurableImage([]);
          return;
        }

        const missingIds: string[] = [];
        for (const product of mine.products) {
          const remote = remoteById.get(product.id) as
            | { id: string; status?: string; imageUrl?: string }
            | undefined;
          if (
            (remote?.status === "approved" ||
              product.status === "approved") &&
            !isDurableListingPhoto(remote?.imageUrl)
          ) {
            missingIds.push(product.id);
          }
          const localPhoto = localListingPhotoCandidate(product);
          const needsCreate = !remote;
          const needsImageBackfill =
            Boolean(localPhoto) &&
            Boolean(remote) &&
            !isDurableListingPhoto(remote?.imageUrl);
          if (!needsCreate && !needsImageBackfill) continue;
          // Retry key includes a coarse size bucket so a failed oversized
          // attempt can retry after client-side shrink lands a shorter URL.
          const sizeBucket = localPhoto
            ? Math.ceil(localPhoto.length / 50_000)
            : 0;
          const attemptKey = `${uidKey}:${product.id}:${needsImageBackfill ? "img" : "new"}:${sizeBucket}`;
          if (listingResyncAttempted.current.has(attemptKey)) continue;
          listingResyncAttempted.current.add(attemptKey);
          const payload: SellerProduct = {
            ...product,
            imageUrl: localPhoto || product.imageUrl,
            status:
              remote?.status === "approved" || remote?.status === "rejected"
                ? (remote.status as SellerProduct["status"])
                : product.status === "approved" || product.status === "rejected"
                  ? product.status
                  : ("pending" as const),
            autoApproved: false,
          };
          void postShopListing(mine, payload).then((save) => {
            if (!save.ok) {
              listingResyncAttempted.current.delete(attemptKey);
              console.warn(
                "[seller-listing] local→firestore resync failed",
                product.id,
                save.error
              );
              return;
            }
            if (
              needsImageBackfill &&
              !isDurableListingPhoto(save.listing?.imageUrl)
            ) {
              listingResyncAttempted.current.delete(attemptKey);
              console.warn(
                "[seller-listing] image backfill did not stick",
                product.id
              );
              return;
            }
            if (localPhoto && localPhoto !== product.imageUrl) {
              // Keep local hero in sync with the durable photo we just pushed.
              const latest = loadAllSellers();
              const current = latest[uid];
              if (current) {
                saveAllSellers({
                  ...latest,
                  [uid]: {
                    ...current,
                    products: current.products.map((row) =>
                      row.id === product.id
                        ? { ...row, imageUrl: localPhoto }
                        : row
                    ),
                  },
                });
              }
            }
            window.dispatchEvent(
              new Event("forest-buddies-shop-applications-refresh")
            );
          });
        }
        setListingsMissingDurableImage(missingIds);
      },
      getAccessToken: async () => {
        try {
          return await user.getIdToken();
        } catch {
          return null;
        }
      },
    });
  }, [
    user?.uid,
    user?.email,
    seller?.status,
    seller?.slug,
    seller?.shopName,
    seller?.email,
    seller?.products,
    postShopListing,
  ]);

  const backfillListingPhoto = useCallback(
    async (
      productId: string,
      imageUrl?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!seller || !user) {
        return { ok: false, error: "Sign in required." };
      }
      const product = seller.products.find((row) => row.id === productId);
      if (!product) {
        return { ok: false, error: "Listing was not found." };
      }
      const candidate =
        String(imageUrl ?? "").trim() ||
        localListingPhotoCandidate(product);
      if (!candidate) {
        return {
          ok: false,
          error:
            "Re-upload your photo to show it on the marketplace — no local photo was found for this listing.",
        };
      }
      const prepared = await prepareDurableListingImage(candidate);
      if (!prepared.ok) return { ok: false, error: prepared.error };
      const nextProduct: SellerProduct = {
        ...product,
        imageUrl: prepared.imageUrl,
        status: product.status ?? "approved",
      };
      const save = await postShopListing(seller, nextProduct);
      if (!save.ok) {
        return { ok: false, error: save.error };
      }
      persistCurrent({
        ...seller,
        products: seller.products.map((row) =>
          row.id === productId ? nextProduct : row
        ),
      });
      setListingsMissingDurableImage((prev) =>
        prev.filter((id) => id !== productId)
      );
      if ((nextProduct.status ?? "pending") === "approved") {
        void saveSellerFirstPartyListing(seller.uid, nextProduct).catch(
          (err) => {
            console.warn("[seller] Marketplace sync failed", err);
          }
        );
      }
      window.dispatchEvent(
        new Event("forest-buddies-shop-applications-refresh")
      );
      return { ok: true };
    },
    [seller, user, persistCurrent, postShopListing]
  );


  const patchListingStatus = useCallback(
    async (
      sellerUid: string,
      productId: string,
      status: ProductApprovalStatus
    ): Promise<{
      ok: boolean;
      error?: string;
      liveEmail?: {
        ok: boolean;
        skipped?: boolean;
        mode?: string;
        error?: string;
      };
    }> => {
      if (!user) {
        return { ok: false, error: "Sign in required to review listings." };
      }
      try {
        const idToken = await user.getIdToken(true);
        const all = loadAllSellers();
        const profile = all[sellerUid];
        const res = await fetch("/api/shop-applications", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            id: sellerUid,
            slug: profile?.slug,
            email: profile?.email,
            shopName: profile?.shopName,
            listingId: productId,
            listingStatus: status,
            adminEmail: user.email,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          liveEmail?: {
            ok: boolean;
            skipped?: boolean;
            mode?: string;
            error?: string;
          };
        };
        if (!res.ok) {
          return {
            ok: false,
            error: data.error || "Could not update listing status.",
          };
        }
        return { ok: true, liveEmail: data.liveEmail };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : "Could not update listing status.",
        };
      }
    },
    [user]
  );

  const setProductApproval = useCallback(
    async (
      sellerUid: string,
      productId: string,
      status: ProductApprovalStatus,
      reviewNote?: string
    ) => {
      const durable = await patchListingStatus(sellerUid, productId, status);
      if (!durable.ok) {
        console.warn("[seller-listing] status update failed", durable.error);
        return {
          ok: false,
          error: durable.error || "Could not update listing status.",
        };
      }
      storageSetProductApproval(sellerUid, productId, status, reviewNote);
      if (status === "approved" || status === "rejected") {
        resolveFlagsForProduct(productId, "resolved");
      }
      refreshSellers();
      const all = loadAllSellers();
      const profile = all[sellerUid];
      const product = profile?.products.find((p) => p.id === productId);
      if (status === "approved" && product && profile) {
        void saveSellerFirstPartyListing(sellerUid, product).catch((err) => {
          console.warn("[seller] Approval marketplace sync failed", err);
        });
      }
      if (status === "rejected") {
        void deleteAdminCatalogProduct(productId, {}).catch((err) => {
          console.warn("[seller] Rejection marketplace sync failed", err);
        });
      }
      return { ok: true, liveEmail: durable.liveEmail };
    },
    [refreshSellers, patchListingStatus]
  );

  const addProduct = useCallback(
    async (product: Omit<SellerProduct, "id" | "createdAt">) => {
      const current = sellerForSignedInAccount(
        seller,
        allSellers,
        user?.email,
        user?.uid
      );
      if (!current || current.status !== "approved") {
        throw new Error("Your shop must be approved before you can list items.");
      }
      const prepared = prepareProduct(current, product, `sp-${Date.now()}`);
      // Always Pending for Admin → Sellers → [shop]. Trusted auto-approve must
      // not skip durable review or hide the Approve / Reject controls.
      const next = {
        ...prepared,
        listingType: prepared.listingType ?? ("product" as const),
        status: "pending" as const,
        autoApproved: false,
        reviewedAt: undefined,
      };

      // Durable Firestore write first — never show Pending locally if save fails.
      const save = await postShopListing(current, next);
      if (!save.ok) {
        throw new Error(
          save.error ||
            "Could not save your listing for admin review. Please try again."
        );
      }

      persistCurrent({
        ...current,
        products: [next, ...current.products],
      });
      if (
        user &&
        (isStudioAccount(user.email) || isStudioRecord(current, current.uid))
      ) {
        void rememberStudioListingAuthed(next, () => user.getIdToken());
      }
      if (next.listingType === "rental" && isLeaValleySeller(current)) {
        void saveNewLeaValleyHireListing(next).catch((err) => {
          console.warn("[seller] Hire listing was not saved", err);
        });
      }
      publishHireListingTerms(next);
    },
    [seller, allSellers, user, persistCurrent, postShopListing]
  );

  const addProducts = useCallback(
    async (products: Omit<SellerProduct, "id" | "createdAt">[]) => {
      if (!seller || seller.status !== "approved" || products.length === 0) {
        return 0;
      }
      const now = Date.now();
      const nextItems = products.map((product, index) => {
        const prepared = prepareProduct(seller, product, `sp-${now}-${index}`);
        return {
          ...prepared,
          status: "pending" as const,
          autoApproved: false,
          reviewedAt: undefined,
        };
      });
      for (const item of nextItems) {
        const save = await postShopListing(seller, item);
        if (!save.ok) {
          throw new Error(
            save.error ||
              "Could not save your listings for admin review. Please try again."
          );
        }
      }
      persistCurrent({
        ...seller,
        products: [...nextItems, ...seller.products],
      });
      return nextItems.length;
    },
    [seller, persistCurrent, postShopListing]
  );

  const updateProduct = useCallback(
    async (id: string, product: Omit<SellerProduct, "id" | "createdAt">) => {
      if (!seller) {
        throw new Error("No seller profile loaded.");
      }
      const existing = seller.products.find((p) => p.id === id);
      const prepared = prepareProduct(seller, product, id, {
        keepApprovedHire:
          existing?.listingType === "rental" && existing.status === "approved",
      });
      const nextProduct = {
        ...prepared,
        id,
        createdAt:
          seller.products.find((p) => p.id === id)?.createdAt ??
          prepared.createdAt,
        views: seller.products.find((p) => p.id === id)?.views ?? 0,
        sales: seller.products.find((p) => p.id === id)?.sales ?? 0,
        status: existing?.status ?? prepared.status,
      };
      const save = await postShopListing(seller, nextProduct);
      if (!save.ok) {
        throw new Error(
          save.error ||
            "Could not save your listing for admin review. Please try again."
        );
      }
      persistCurrent({
        ...seller,
        products: seller.products.map((p) =>
          p.id === id ? nextProduct : p
        ),
      });
      if (
        user &&
        (isStudioAccount(user.email) || isStudioRecord(seller, seller.uid))
      ) {
        void rememberStudioListingAuthed(nextProduct, () => user.getIdToken());
      }
      publishHireListingTerms(nextProduct);
      if ((nextProduct.status ?? "pending") === "approved") {
        void saveSellerFirstPartyListing(seller.uid, nextProduct).catch(
          (err) => {
            console.warn("[seller] Marketplace sync failed", err);
          }
        );
      }
    },
    [seller, user, persistCurrent, postShopListing]
  );

  const deleteProduct = useCallback(
    (id: string) => {
      if (!seller) return;
      persistCurrent({
        ...seller,
        products: seller.products.filter((p) => p.id !== id),
      });
      publishHireListingTerms({ id, listingType: "rental", hireTerms: "" });
      void deleteAdminCatalogProduct(id, {}).catch((err) => {
        console.warn("[seller] Marketplace delete sync failed", err);
      });
    },
    [seller, persistCurrent]
  );

  const requestPayout = useCallback(
    (amount?: number) => {
      if (!seller || seller.status !== "approved") return false;
      const available = seller.earnings.available ?? 0;
      const requestAmount = Math.min(amount ?? available, available);
      if (requestAmount < 10) return false;

      const scheduled = new Date();
      scheduled.setDate(scheduled.getDate() + 3);

      const payout = {
        id: `po-${Date.now()}`,
        amount: Number(requestAmount.toFixed(2)),
        status: "processing" as const,
        method: seller.payoutMethod ?? "Bank transfer",
        scheduledFor: scheduled.toISOString().slice(0, 10),
      };

      persistCurrent({
        ...seller,
        earnings: {
          ...seller.earnings,
          available: Number((available - requestAmount).toFixed(2)),
          pending: Number(
            (seller.earnings.pending + requestAmount).toFixed(2)
          ),
        },
        payouts: [
          payout,
          ...seller.payouts.filter((p) => p.id !== "po-next"),
        ],
      });
      return true;
    },
    [seller, persistCurrent]
  );

  const value = useMemo(
    () => ({
      seller,
      loading,
      allSellers,
      refreshSellers,
      applyAsSeller,
      resyncPendingApplication,
      cancelPendingApplication,
      applicationSynced,
      applicationSyncError,
      updateSellerProfile,
      pauseSeller,
      resumeSeller,
      cancelSeller,
      setSellerAccountStatus,
      setSellerTrustOverride,
      setProductApproval,
      addProduct,
      addProducts,
      updateProduct,
      listingsMissingDurableImage,
      backfillListingPhoto,
      deleteProduct,
      requestPayout,
    }),
    [
      seller,
      loading,
      allSellers,
      refreshSellers,
      applyAsSeller,
      resyncPendingApplication,
      cancelPendingApplication,
      applicationSynced,
      applicationSyncError,
      updateSellerProfile,
      pauseSeller,
      resumeSeller,
      cancelSeller,
      setSellerAccountStatus,
      setSellerTrustOverride,
      setProductApproval,
      addProduct,
      addProducts,
      updateProduct,
      listingsMissingDurableImage,
      backfillListingPhoto,
      deleteProduct,
      requestPayout,
    ]
  );

  return (
    <SellerContext.Provider value={value}>{children}</SellerContext.Provider>
  );
}

export function useSeller() {
  const context = useContext(SellerContext);
  if (!context) {
    throw new Error("useSeller must be used within a SellerProvider");
  }
  return context;
}
