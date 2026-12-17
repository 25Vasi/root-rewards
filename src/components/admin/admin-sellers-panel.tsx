"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  Eye,
  Leaf,
  Loader2,
  RefreshCw,
  Shield,
  ShoppingBag,
  Store,
  XCircle,
} from "lucide-react";

import {
  AdminFilterChips,
  AdminStatusBadge,
  adminApproveButtonClass,
  adminRejectButtonClass,
  type AdminStatusTone,
} from "@/components/admin/admin-status-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAppToast } from "@/components/ui/app-toast";
import { useAuth } from "@/contexts/auth-context";
import { useSeller } from "@/contexts/seller-context";
import { requestSellerApprovedEmail } from "@/lib/email/client";
import { listingTypeLabel } from "@/lib/listing-categories";
import {
  fileToListingDataUrl,
  isDurableListingPhoto,
  validateListingPhotoDataUrl,
  validateListingPhotoFile,
} from "@/lib/listing-photo-validation";
import { TRUST_CONFIG } from "@/lib/moderation";
import {
  isLeaValleyHireListing,
  isLeaValleyLiveBike,
} from "@/lib/lea-valley-guest";
import {
  keepLiveBikesApproved,
  leaValleyStorageKeyFor,
  readLeaValleyShopForAdmin,
} from "@/lib/lea-valley-admin";
import {
  approveStudioTeeListing,
  ensureLocalSellerListingForReview,
} from "@/lib/admin-listing-review";
import {
  matchesShopSearch,
  matchesShopStatus,
  type AdminShopStatusFilter,
} from "@/lib/admin-queue-filters";
import {
  buildShopsForAdmin,
  isAdminListingRow,
  isDemoLeaValleyShop,
  isLeaValleyCycleHireShop,
  pendingOnAdminShops,
  refreshShopApplicationsNow,
  summarizeAdminShopCounts,
  watchShopApplications,
  type AdminShopApplication,
} from "@/lib/admin-seller-shops";
import { loadAllSellers, saveAllSellers } from "@/lib/seller-storage";
import { STUDIO_TEE_ID, isStudioTeeName } from "@/lib/studio-listing";
import {
  approveLeaValleyHireListing,
  listLeaValleyHireListings,
  rejectLeaValleyHireListing,
} from "@/lib/lea-valley-hire-listings";
import type {
  ProductApprovalStatus,
  SellerProduct,
  SellerProfile,
  SellerStatus,
  SellerTrustTier,
  SellerType,
} from "@/types";

export type SellersSubView = "shops" | "listings";

/** Keep Admin Sellers tables responsive — full counts stay in stat cards. */
const ADMIN_SELLERS_TABLE_CAP = 100;
/** Shop detail for one opened store — never a full-catalog merge. */
const SHOP_DETAIL_CAP = 20;

type LeaListingRow = { ownerUid: string; product: SellerProduct };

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

/** Pending services already on a loaded seller. Not a marketplace read. Flags do not hide them. */
function pendingServiceRows(sellers: SellerProfile[]): LeaListingRow[] {
  const rows: LeaListingRow[] = [];
  const seen = new Set<string>();
  for (const shop of sellers) {
    const lea = isLeaValleyCycleHireShop(shop);
    for (const product of shop.products ?? []) {
      if (seen.has(product.id)) continue;
      if (product.listingType !== "service") continue;
      if ((product.status ?? "pending") !== "pending") continue;
      if (isLeaValleyLiveBike(product)) continue;
      const setupCall =
        product.name.trim().toLowerCase() === "seller setup call";
      if (!lea && !setupCall) continue;
      seen.add(product.id);
      rows.push({ ownerUid: shop.uid, product });
    }
  }
  return rows;
}

function collectLeaValleyListingRows(): {
  rows: LeaListingRow[];
  error: string | null;
} {
  const snapshot = readLeaValleyShopForAdmin();
  const pendingFirst = [
    ...snapshot.pendingRows,
    ...snapshot.rows.filter(
      (row) => !snapshot.pendingRows.some((pending) => pending.product.id === row.product.id && pending.ownerUid === row.ownerUid)
    ),
  ];
  return {
    rows: pendingFirst,
    error: snapshot.error,
  };
}

type AdminSellersPanelProps = {
  /** When Overview jumps here, land on shops (default). */
  initialSubView?: SellersSubView;
  /** Open this shop's detail, same as the Shops table View action. */
  initialShopUid?: string | null;
};

function legalTypeLabel(sellerType?: SellerType | null): string {
  if (sellerType === "individual") return "Self-employed";
  if (sellerType === "business") return "Company";
  return "—";
}

function sellerAccountBadge(status: SellerStatus): {
  label: string;
  tone: AdminStatusTone;
} {
  switch (status) {
    case "approved":
      return { label: "Approved", tone: "approved" };
    case "paused":
      return { label: "Paused", tone: "paused" };
    case "rejected":
      return { label: "Rejected", tone: "rejected" };
    case "pending":
      return { label: "Pending", tone: "pending" };
    case "none":
      return { label: "Canceled", tone: "neutral" };
    default:
      return { label: status, tone: "neutral" };
  }
}

function listingTypeBadgeClass(listingType?: string) {
  if (listingType === "service") return "bg-sky-100 text-sky-900";
  if (listingType === "rental") return "bg-violet-100 text-violet-950";
  return undefined;
}

function listingBadge(status: ProductApprovalStatus): {
  label: string;
  tone: AdminStatusTone;
} {
  switch (status) {
    case "approved":
      return { label: "Live", tone: "live" };
    case "rejected":
      return { label: "Rejected", tone: "rejected" };
    default:
      return { label: "Pending", tone: "pending" };
  }
}

function trustBadge(tier?: SellerTrustTier) {
  switch (tier) {
    case "trusted":
      return { label: "Trusted", className: "bg-emerald-100 text-emerald-800" };
    case "standard":
      return { label: "Standard", className: "bg-primary/10 text-primary" };
    default:
      return { label: "New", className: "bg-muted text-muted-foreground" };
  }
}

function flagSeverityClass(severity: string) {
  if (severity === "high") return "bg-destructive/15 text-destructive";
  if (severity === "medium") return "bg-amber-100 text-amber-950";
  return "bg-muted text-muted-foreground";
}

function formatDate(iso?: string) {
  if (!iso) return "—";
  return iso.slice(0, 10);
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  accent,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint: string;
  accent?: boolean;
  onClick?: () => void;
}) {
  return (
    <Card
      className={`${
        accent ? "border-emerald-200 bg-emerald-50/50" : "border-border/80"
      }${onClick ? " cursor-pointer text-left hover:border-emerald-300" : ""}`}
      {...(onClick
        ? {
            role: "button" as const,
            tabIndex: 0,
            onClick,
            onKeyDown: (event: React.KeyboardEvent) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onClick();
              }
            },
          }
        : {})}
    >
      <CardHeader className="pb-2">
        <CardTitle
          className={`flex items-center gap-2 text-sm font-medium ${
            accent ? "text-emerald-700" : "text-muted-foreground"
          }`}
        >
          <Icon className="size-4" />
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div
          className={`text-3xl font-semibold tabular-nums ${
            accent ? "text-emerald-800" : "text-primary"
          }`}
        >
          {value}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}

function ShopActions({
  shop,
  onApprove,
  onPause,
  onReject,
  onMarkTrusted,
  onClearTrust,
}: {
  shop: SellerProfile;
  onApprove: () => void;
  onPause: () => void;
  onReject: () => void;
  onMarkTrusted: () => void;
  onClearTrust: () => void;
}) {
  return (
    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
      {shop.status !== "approved" && shop.status !== "paused" && (
        <Button className={adminApproveButtonClass} onClick={onApprove}>
          <Check className="size-4" />
          Approve
        </Button>
      )}
      {shop.status === "paused" && (
        <Button className={adminApproveButtonClass} onClick={onApprove}>
          <Check className="size-4" />
          Resume
        </Button>
      )}
      {shop.status === "approved" && (
        <Button
          variant="outline"
          className="h-11 min-h-11 w-full px-4 font-semibold sm:w-auto"
          onClick={onPause}
        >
          Pause
        </Button>
      )}
      {shop.status === "approved" && shop.trustOverride !== "trusted" && (
        <Button
          size="sm"
          variant="outline"
          className="gap-1"
          onClick={onMarkTrusted}
        >
          <Shield className="size-3.5" />
          Mark trusted
        </Button>
      )}
      {shop.trustOverride === "trusted" && (
        <Button size="sm" variant="ghost" onClick={onClearTrust}>
          Clear trust override
        </Button>
      )}
      {shop.status !== "rejected" && shop.status !== "none" && (
        <Button className={adminRejectButtonClass} onClick={onReject}>
          <XCircle className="size-4" />
          Reject
        </Button>
      )}
    </div>
  );
}

function shopLiveListingCount(shop: SellerProfile, sellers: SellerProfile[]) {
  const approved = shop.products.filter((product) => product.status === "approved")
    .length;
  const extraServices = isLeaValleyCycleHireShop(shop)
    ? pendingServiceRows(sellers).filter(
        (row) => !shop.products.some((product) => product.id === row.product.id)
      ).length
    : 0;
  return { approved, total: shop.products.length + extraServices };
}

function ShopListActions({
  shop,
  approving,
  onView,
  onApprove,
  onResume,
  onPause,
  onReject,
}: {
  shop: SellerProfile;
  approving: boolean;
  onView: () => void;
  onApprove: () => void;
  onResume: () => void;
  onPause: () => void;
  onReject: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
      <Button
        variant="outline"
        className="h-11 min-h-11 w-full gap-1.5 font-semibold sm:w-auto"
        onClick={onView}
      >
        <Eye className="size-4" />
        View
      </Button>
      {shop.status !== "approved" && shop.status !== "paused" && (
        <Button
          className={adminApproveButtonClass}
          disabled={approving}
          onClick={onApprove}
        >
          <Check className="size-4" />
          {approving ? "Approving…" : "Approve"}
        </Button>
      )}
      {shop.status === "paused" && (
        <Button className={adminApproveButtonClass} onClick={onResume}>
          <Check className="size-4" />
          Resume
        </Button>
      )}
      {shop.status === "approved" && (
        <Button
          variant="outline"
          className="h-11 min-h-11 w-full font-semibold sm:w-auto"
          onClick={onPause}
        >
          Pause
        </Button>
      )}
      {shop.status !== "rejected" && shop.status !== "none" && (
        <Button className={adminRejectButtonClass} onClick={onReject}>
          <XCircle className="size-4" />
          Reject
        </Button>
      )}
    </div>
  );
}

export function AdminSellersPanel({
  initialSubView = "shops",
  initialShopUid = null,
}: AdminSellersPanelProps) {
  const { user } = useAuth();
  const { showSuccess } = useAppToast();
  const {
    allSellers,
    setSellerAccountStatus,
    setSellerTrustOverride,
    setProductApproval,
  } = useSeller();

  const [subView, setSubView] = useState<SellersSubView>(initialSubView);
  const [selectedShopUid, setSelectedShopUid] = useState<string | null>(
    initialShopUid
  );
  const [listingFilter, setListingFilter] = useState<
    "All" | ProductApprovalStatus
  >("pending");
  const [shopQuery, setShopQuery] = useState("");
  const [shopStatusFilter, setShopStatusFilter] =
    useState<AdminShopStatusFilter>("all");
  const [rejectingKey, setRejectingKey] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [leaListings, setLeaListings] = useState<{
    rows: LeaListingRow[];
    error: string | null;
    sig: string;
  } | null>(null);
  const [serverHires, setServerHires] = useState<SellerProduct[]>([]);
  const [shopApplications, setShopApplications] = useState<
    AdminShopApplication[]
  >([]);
  const [applicationsReady, setApplicationsReady] = useState(false);
  const [applicationsError, setApplicationsError] = useState<string | null>(
    null
  );
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [approvingUid, setApprovingUid] = useState<string | null>(null);
  const [listingReviewError, setListingReviewError] = useState<string | null>(
    null
  );
  const approvalEmailClaimed = useRef(new Set<string>());

  async function reviewShopListing(
    sellerUid: string,
    productId: string,
    status: ProductApprovalStatus,
    reviewNote?: string,
    product?: SellerProduct
  ) {
    setListingReviewError(null);
    // Ensure local row exists so marketplace sync can read full product fields
    // when Admin is reviewing a Firestore-only listing (other device submitted).
    ensureLocalSellerListingForReview({
      sellerUid,
      productId,
      product,
      status,
      shopApplications,
      sellers: allSellers,
    });
    const result = await setProductApproval(
      sellerUid,
      productId,
      status,
      reviewNote
    );
    if (!result.ok) {
      setListingReviewError(
        result.error || "Could not update listing status in Firestore."
      );
      return false;
    }
    setShopApplications((prev) =>
      prev.map((row) => {
        if (!row.listings?.some((item) => item.id === productId)) return row;
        return {
          ...row,
          listings: row.listings.map((item) =>
            item.id === productId ? { ...item, status } : item
          ),
        };
      })
    );
    if (
      status === "approved" &&
      result.liveEmail &&
      result.liveEmail.ok === false
    ) {
      showSuccess(
        "Listing approved, email failed",
        result.liveEmail.error ||
          "The product is live, but the seller live email did not send."
      );
    } else if (status === "approved") {
      showSuccess(
        "Listing is live",
        result.liveEmail?.skipped
          ? "Already marked live — email was not resent."
          : "Seller Hub and marketplace will show it as Live."
      );
    }
    return true;
  }

  async function replaceListingPhoto(
    ownerUid: string,
    product: SellerProduct,
    file: File
  ): Promise<boolean> {
    if (!user) {
      showSuccess("Sign in required", "Admin must be signed in to replace photos.");
      return false;
    }
    const check = validateListingPhotoFile(file);
    if (!check.ok) {
      setListingReviewError(check.error);
      return false;
    }
    try {
      const dataUrl = await fileToListingDataUrl(file);
      const dataCheck = validateListingPhotoDataUrl(dataUrl);
      if (!dataCheck.ok) {
        setListingReviewError(dataCheck.error);
        return false;
      }
      const idToken = await user.getIdToken(true);
      const shop =
        shopsForAdmin.find((row) => row.uid === ownerUid) ||
        allSellers.find((row) => row.uid === ownerUid);
      const res = await fetch("/api/shop-applications", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action: "replace-listing-image",
          replaceImage: true,
          id: ownerUid,
          slug: shop?.slug,
          email: shop?.email,
          shopName: shop?.shopName,
          listingId: product.id,
          imageUrl: dataUrl,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        listing?: { imageUrl?: string; status?: string };
      };
      if (!res.ok) {
        setListingReviewError(
          body.error || "Could not update the listing photo."
        );
        return false;
      }
      setShopApplications((prev) =>
        prev.map((row) => {
          if (!row.listings?.some((item) => item.id === product.id)) return row;
          return {
            ...row,
            listings: row.listings.map((item) =>
              item.id === product.id
                ? { ...item, imageUrl: body.listing?.imageUrl || dataUrl }
                : item
            ),
          };
        })
      );
      showSuccess(
        "Photo updated",
        `${product.name} stays ${body.listing?.status || product.status || "live"} — marketplace photo replaced.`
      );
      refreshShopApplicationsNow();
      return true;
    } catch (err) {
      setListingReviewError(
        err instanceof Error
          ? err.message
          : "Could not update the listing photo."
      );
      return false;
    }
  }

  useEffect(() => {
    return watchShopApplications({
      onRows: (rows) => {
        setShopApplications(rows);
        setApplicationsReady(true);
      },
      onError: (message) => setApplicationsError(message),
      onLoading: (loading) => setApplicationsLoading(loading),
      getAccessToken: async () => {
        if (!user) return null;
        try {
          return await user.getIdToken();
        } catch {
          return null;
        }
      },
    });
  }, [user]);

  const { shops: shopsForAdmin, applicationShops } = useMemo(
    () =>
      buildShopsForAdmin(allSellers, shopApplications, {
        studioFallback: applicationsReady,
      }),
    [allSellers, shopApplications, applicationsReady]
  );

  async function approveListedShop(uid: string) {
    if (approvingUid === uid) return;
    const adminEmail = user?.email?.trim() || "";
    const all = loadAllSellers();
    const localShop = all[uid];
    // Resolve Firestore application by uid, legacy slug id, email, or name.
    // Do NOT rely on filtered applicationShops — that list drops apps whose
    // shop name already exists in local sellers (the common case).
    const uidKey = uid.trim().toLowerCase();
    const localSlug = (localShop?.slug || "").trim().toLowerCase();
    const localEmail = (localShop?.email || "").trim().toLowerCase();
    const localName = (localShop?.shopName || "").trim().toLowerCase();
    const firestoreApp =
      shopApplications.find((row) => row.id.trim().toLowerCase() === uidKey) ||
      shopApplications.find(
        (row) =>
          Boolean(localSlug) &&
          (row.id.trim().toLowerCase() === localSlug ||
            (row.slug || "").trim().toLowerCase() === localSlug)
      ) ||
      shopApplications.find(
        (row) =>
          Boolean(localEmail) &&
          row.email.trim().toLowerCase() === localEmail
      ) ||
      shopApplications.find(
        (row) =>
          Boolean(localName) &&
          row.shopName.trim().toLowerCase() === localName
      ) ||
      null;
    const applicationShop =
      applicationShops.find((shop) => shop.uid.trim().toLowerCase() === uidKey) ||
      (firestoreApp
        ? applicationShops.find(
            (shop) =>
              shop.uid.trim().toLowerCase() ===
              firestoreApp.id.trim().toLowerCase()
          )
        : undefined);
    const alreadyApproved =
      firestoreApp?.status === "approved" ||
      applicationShop?.status === "approved" ||
      localShop?.status === "approved";
    const name = (
      applicationShop?.shopName ||
      firestoreApp?.shopName ||
      localShop?.shopName ||
      ""
    )
      .trim()
      .toLowerCase();
    const ownerKey = Object.keys(all).find((key) => {
      if (key.startsWith("demo-") || key === "forest-buddies-studio") return false;
      const shop = all[key];
      if (!shop || shop.status === "approved") return false;
      const slug = shop.slug || "";
      return (
        key === uid ||
        (Boolean(name) && shop.shopName.trim().toLowerCase() === name) ||
        slug === uid ||
        (uid === "forest-buddies-studio" &&
          slug.startsWith("forest-buddies-studio"))
      );
    });
    // Optimistic local status — seller/admin UI updates immediately.
    if (ownerKey) {
      all[ownerKey] = {
        ...all[ownerKey],
        status: "approved",
        approvedAt: new Date().toISOString(),
      };
      if (ownerKey !== "forest-buddies-studio") delete all["forest-buddies-studio"];
      saveAllSellers(all);
    } else if (all[uid] && !uid.startsWith("demo-") && uid !== "forest-buddies-studio") {
      setSellerAccountStatus(uid, "approved");
    }

    const applicationId = firestoreApp?.id || uid;
    const recipientEmail =
      firestoreApp?.email?.trim() ||
      applicationShop?.email?.trim() ||
      (ownerKey ? all[ownerKey]?.email : undefined) ||
      localShop?.email ||
      "";
    const shopName =
      firestoreApp?.shopName?.trim() ||
      applicationShop?.shopName?.trim() ||
      (ownerKey ? all[ownerKey]?.shopName : undefined) ||
      localShop?.shopName ||
      "your shop";
    const slug = localShop?.slug || firestoreApp?.id || undefined;

    // Still PATCH + email when already approved locally but approval mail
    // was never sent (server dedupes via approvalEmailSentAt).
    if (alreadyApproved && firestoreApp?.approvalEmailSentAt) {
      return;
    }

    setApprovingUid(uid);
    setShopApplications((prev) =>
      prev.map((row) =>
        row.id === applicationId || row.id === uid
          ? { ...row, status: "approved" }
          : row
      )
    );

    try {
      const idToken = user ? await user.getIdToken() : "";
      const res = await fetch("/api/shop-applications", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-admin-email": adminEmail,
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          id: applicationId,
          slug,
          email: recipientEmail,
          shopName,
          adminEmail,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        id?: string;
        approvalEmailSent?: boolean;
        email?: string;
        shopName?: string;
        error?: string;
      };
      if (!res.ok) {
        console.warn("[admin] Shop application was not approved", data.error);
        return;
      }

      // Server PATCH is the primary email sender. Client backup only if needed.
      const to = (data.email || recipientEmail).trim();
      const claimKey = data.id || applicationId || uid;
      if (
        !to ||
        !idToken ||
        data.approvalEmailSent ||
        approvalEmailClaimed.current.has(claimKey)
      ) {
        return;
      }
      approvalEmailClaimed.current.add(claimKey);
      const mail = await requestSellerApprovedEmail({
        email: to,
        name: data.shopName || shopName,
        shopName: data.shopName || shopName,
        applicationId: data.id || applicationId,
        slug,
        adminEmail,
        idToken,
      });
      if (!mail.ok) {
        console.warn("[admin] Seller approval email failed", {
          to,
          error: mail.error,
        });
        approvalEmailClaimed.current.delete(claimKey);
      }
    } catch (err) {
      console.warn("[admin] Shop application was not approved", err);
    } finally {
      setApprovingUid((current) => (current === uid ? null : current));
    }
  }

  function approveStudioTee() {
    const adminEmail = user?.email?.trim() || "";
    void (async () => {
      const idToken = user ? await user.getIdToken() : "";
      const ok = await approveStudioTeeListing({ idToken, adminEmail });
      if (!ok) return;
      setShopApplications((prev) =>
        prev.map((row) =>
          row.id === STUDIO_TEE_ID ? { ...row, status: "approved" } : row
        )
      );
    })().catch((err) => {
      console.warn("[admin] Studio tee was not approved", err);
    });
  }

  const shopCounts = useMemo(
    () => summarizeAdminShopCounts(shopsForAdmin),
    [shopsForAdmin]
  );

  // Prefer shopsForAdmin so Firestore application.listings (cross-device
  // Seller Hub submits) appear in the Listings tab — not localStorage alone.
  const allListings = useMemo(
    () =>
      shopsForAdmin.flatMap((s) =>
        (s.products ?? [])
          .filter(isAdminListingRow)
          .map((product) => ({ seller: s, product }))
      ),
    [shopsForAdmin]
  );

  const pendingFromOpened = useMemo(() => {
    if (!leaListings) return [];
    return leaListings.rows
      .filter((row) => (row.product.status ?? "pending") === "pending")
      .slice(0, SHOP_DETAIL_CAP)
      .map((row) => ({
        seller:
          allSellers.find((s) => s.uid === row.ownerUid) ??
          ({
            uid: row.ownerUid,
            shopName: "Lea Valley Cycle Hire",
            email: "",
            products: [],
            status: "approved",
          } as unknown as SellerProfile),
        product: row.product,
      }));
  }, [leaListings, allSellers]);

  const pendingQueue = useMemo(
    () => pendingOnAdminShops(shopsForAdmin),
    [shopsForAdmin]
  );

  const pendingListings = useMemo(() => {
    const seen = new Set(pendingQueue.products.map((row) => row.product.id));
    return [
      ...pendingQueue.products,
      ...pendingFromOpened.filter((row) => !seen.has(row.product.id)),
    ];
  }, [pendingQueue, pendingFromOpened]);

  const liveListings = useMemo(
    () => allListings.filter((r) => r.product.status === "approved"),
    [allListings]
  );

  const filteredListings = useMemo(
    () =>
      allListings.filter(
        (row) =>
          listingFilter === "All" || row.product.status === listingFilter
      ),
    [allListings, listingFilter]
  );

  const tableListings = useMemo(
    () => filteredListings.slice(0, ADMIN_SELLERS_TABLE_CAP),
    [filteredListings]
  );

  const listingRows =
    listingFilter === "pending" ? pendingListings : tableListings;

  const selectedShop = useMemo(() => {
    if (selectedShopUid == null) return null;
    const key = selectedShopUid.trim().toLowerCase();
    return (
      shopsForAdmin.find((s) => s.uid.trim().toLowerCase() === key) ??
      allSellers.find((s) => s.uid.trim().toLowerCase() === key) ??
      shopsForAdmin.find(
        (s) => (s.slug || "").trim().toLowerCase() === key
      ) ??
      null
    );
  }, [selectedShopUid, allSellers, shopsForAdmin]);

  const sortedShops = useMemo(() => {
    const rank = (s: SellerStatus) => {
      if (s === "pending") return 0;
      if (s === "approved") return 1;
      if (s === "paused") return 2;
      if (s === "rejected") return 3;
      return 4;
    };
    return [...shopsForAdmin].sort((a, b) => {
      const d = rank(a.status) - rank(b.status);
      if (d !== 0) return d;
      return a.shopName.localeCompare(b.shopName);
    });
  }, [shopsForAdmin]);

  const searchedShops = useMemo(
    () => sortedShops.filter((shop) => matchesShopSearch(shop, shopQuery)),
    [sortedShops, shopQuery]
  );
  const shopStatusCounts = useMemo(
    () => ({
      all: searchedShops.length,
      pending: searchedShops.filter((shop) => shop.status === "pending").length,
      approved: searchedShops.filter((shop) => shop.status === "approved")
        .length,
      paused: searchedShops.filter((shop) => shop.status === "paused").length,
    }),
    [searchedShops]
  );
  const filteredShops = useMemo(
    () =>
      searchedShops.filter((shop) =>
        matchesShopStatus(shop.status, shopStatusFilter)
      ),
    [searchedShops, shopStatusFilter]
  );
  const tableShops = useMemo(
    () => filteredShops.slice(0, ADMIN_SELLERS_TABLE_CAP),
    [filteredShops]
  );

  useEffect(() => {
    if (!selectedShop || !isLeaValleyCycleHireShop(selectedShop)) {
      setServerHires([]);
      return;
    }
    keepLiveBikesApproved();
    const { rows, error } = collectLeaValleyListingRows();
    const sig = rows
      .map((row) => `${row.ownerUid}:${row.product.id}:${row.product.status ?? "pending"}:${row.product.autoApproved ? "auto" : "review"}`)
      .join("|");
    setLeaListings((prev) =>
      prev && prev.sig === sig && prev.error === error
        ? prev
        : { rows, error, sig }
    );
    let cancelled = false;
    listLeaValleyHireListings()
      .then((hires) => {
        if (!cancelled) setServerHires(hires);
      })
      .catch((err) => {
        console.warn("[admin] Lea Valley hire listings were not loaded", err);
        if (!cancelled) setServerHires([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedShop]);

  if (selectedShop) {
    const badge = sellerAccountBadge(selectedShop.status);
    const openedLea = isLeaValleyCycleHireShop(selectedShop);
    const leaDetail = openedLea ? leaListings : null;
    const ownProducts = selectedShop.products ?? [];
    const detailRows: LeaListingRow[] = ownProducts.map((product) => {
      const fiveBike =
        openedLea &&
        isLeaValleyLiveBike(product) &&
        product.status !== "rejected";
      return {
        ownerUid: selectedShop.uid,
        product: fiveBike ? { ...product, status: "approved" } : product,
      };
    });
    if (openedLea) {
      const seen = new Set(detailRows.map((row) => row.product.id));
      const names = new Set(
        detailRows.map((row) => row.product.name.trim().toLowerCase())
      );
      for (const product of serverHires) {
        if (seen.has(product.id)) continue;
        if (isLeaValleyLiveBike(product)) continue;
        const name = product.name.trim().toLowerCase();
        if (name && names.has(name)) continue;
        seen.add(product.id);
        detailRows.push({ ownerUid: selectedShop.uid, product });
      }
      for (const row of pendingServiceRows(allSellers)) {
        if (seen.has(row.product.id)) continue;
        seen.add(row.product.id);
        detailRows.push(row);
      }
    }
    detailRows.sort((a, b) => {
      const rank = (row: LeaListingRow) => {
        if (
          isLeaValleyLiveBike(row.product) &&
          row.product.status !== "rejected"
        ) {
          return 0;
        }
        if (row.product.status === "approved") return 1;
        return 2;
      };
      return rank(a) - rank(b);
    });
    const approvedCount = detailRows.filter(
      (row) => row.product.status === "approved"
    ).length;
    const listingTotal = detailRows.length;
    const pendingDetailRows = detailRows.filter(
      (row) => (row.product.status ?? "pending") === "pending"
    );
    const reviewedDetailRows = detailRows.filter(
      (row) => (row.product.status ?? "pending") !== "pending"
    );
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Button
              type="button"
              variant="ghost"
              className="mb-2 h-9 gap-1.5 px-2"
              onClick={() => setSelectedShopUid(null)}
            >
              <ArrowLeft className="size-3.5" />
              Back to shops
            </Button>
            <h2 className="font-heading text-2xl font-semibold text-primary">
              {selectedShop.shopName}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Shop detail — status and listings for this store only.
            </p>
          </div>
          <ShopActions
            shop={selectedShop}
            onApprove={() => {
              void approveListedShop(selectedShop.uid);
            }}
            onPause={() => setSellerAccountStatus(selectedShop.uid, "paused")}
            onReject={() =>
              setSellerAccountStatus(selectedShop.uid, "rejected")
            }
            onMarkTrusted={() =>
              setSellerTrustOverride(selectedShop.uid, "trusted")
            }
            onClearTrust={() => setSellerTrustOverride(selectedShop.uid, null)}
          />
        </div>

        {listingReviewError ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          >
            <p className="font-medium">Listing review not saved</p>
            <p className="mt-1 text-destructive/90">{listingReviewError}</p>
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="border-border/80">
            <CardContent className="p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Legal type
              </p>
              <p className="mt-1 font-medium text-primary">
                {legalTypeLabel(selectedShop.sellerType)}
              </p>
            </CardContent>
          </Card>
          <Card className="border-border/80">
            <CardContent className="p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Contact email
              </p>
              <p className="mt-1 break-all font-medium text-primary">
                {selectedShop.email || "—"}
              </p>
            </CardContent>
          </Card>
          <Card className="border-border/80">
            <CardContent className="p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Status
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <AdminStatusBadge label={badge.label} tone={badge.tone} />
                <Badge className={trustBadge(selectedShop.trustTier).className}>
                  {trustBadge(selectedShop.trustTier).label}
                </Badge>
              </div>
            </CardContent>
          </Card>
          <Card className="border-border/80">
            <CardContent className="p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Listings
              </p>
              <p className="mt-1 font-medium tabular-nums text-primary">
                {approvedCount} approved / {listingTotal} total
              </p>
            </CardContent>
          </Card>
        </div>

        <Card className="border-border/80">
          <CardHeader className="pb-3">
            <CardTitle className="font-heading text-lg">Dates</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <p>
              <span className="text-muted-foreground">Applied: </span>
              {formatDate(selectedShop.appliedAt)}
            </p>
            <p>
              <span className="text-muted-foreground">Approved: </span>
              {formatDate(selectedShop.approvedAt)}
            </p>
            <p>
              <span className="text-muted-foreground">Paused: </span>
              {formatDate(selectedShop.pausedAt)}
            </p>
            <p>
              <span className="text-muted-foreground">Canceled: </span>
              {formatDate(selectedShop.canceledAt)}
            </p>
          </CardContent>
        </Card>

        {(selectedShop.sellerType === "individual" &&
          (selectedShop.tradingName ||
            selectedShop.servicesOffered ||
            selectedShop.professionalBackground)) ||
        (selectedShop.sellerType === "business" && selectedShop.companyName) ? (
          <Card className="border-border/80">
            <CardHeader className="pb-3">
              <CardTitle className="font-heading text-lg">Profile notes</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {selectedShop.sellerType === "individual" && (
                <>
                  {selectedShop.tradingName ? (
                    <p>
                      <span className="font-medium">Trading: </span>
                      {selectedShop.tradingName}
                    </p>
                  ) : null}
                  {selectedShop.servicesOffered ? (
                    <p>
                      <span className="font-medium">Offers: </span>
                      {selectedShop.servicesOffered}
                    </p>
                  ) : null}
                  {selectedShop.professionalBackground ? (
                    <p>
                      <span className="font-medium">Background: </span>
                      {selectedShop.professionalBackground}
                    </p>
                  ) : null}
                </>
              )}
              {selectedShop.sellerType === "business" &&
              selectedShop.companyName ? (
                <p>
                  <span className="font-medium">Company: </span>
                  {selectedShop.companyName}
                </p>
              ) : null}
              {selectedShop.bio ? (
                <p className="text-muted-foreground">{selectedShop.bio}</p>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        <Card className="overflow-hidden border-amber-300/60">
          <CardHeader className="border-b border-amber-200/80 bg-amber-50/70">
            <CardTitle className="font-heading">
              Pending products
            </CardTitle>
            <CardDescription>
              {pendingDetailRows.length === 0
                ? `No products waiting for review on ${selectedShop.shopName}. New Seller Hub submits appear here as Pending.`
                : `${pendingDetailRows.length} product${pendingDetailRows.length === 1 ? "" : "s"} awaiting Approve / Reject.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="divide-y p-0">
            {leaDetail?.error ? (
              <p className="px-6 py-3 text-sm text-destructive">
                {leaDetail.error}
              </p>
            ) : null}
            {pendingDetailRows.length === 0 ? (
              <div className="px-6 py-8 text-center text-sm text-muted-foreground">
                No pending products for this shop.
              </div>
            ) : (
              pendingDetailRows.map(({ product, ownerUid }) => {
                const lb = listingBadge(product.status ?? "pending");
                const key = `${ownerUid}-${product.id}`;
                const isRejecting = rejectingKey === key;
                return (
                  <div
                    key={key}
                    className="space-y-3 bg-gold/10 px-5 py-4"
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-semibold text-primary">
                            {product.name}
                          </span>
                          <AdminStatusBadge label={lb.label} tone={lb.tone} />
                          <Badge
                            variant="secondary"
                            className={listingTypeBadgeClass(product.listingType)}
                          >
                            {listingTypeLabel(product.listingType)}
                          </Badge>
                          <Badge variant="outline">{product.category}</Badge>
                        </div>
                        <p className="mt-0.5 text-sm text-muted-foreground">
                          £{Number(product.price || 0).toFixed(2)}
                          {product.listingType === "rental" && product.priceNote
                            ? ` ${product.priceNote}`
                            : ""}
                          {product.listingType === "service"
                            ? ""
                            : ` · ${product.stock ?? 0} ${
                                product.listingType === "rental"
                                  ? "units"
                                  : "stock"
                              }`}
                        </p>
                        {product.listingType === "service" ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {[
                              product.duration,
                              product.deliveryMode,
                              product.whatsIncluded || product.materials,
                              product.availabilityNote,
                              product.groupSize
                                ? `Group ${product.groupSize}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        ) : null}
                        {product.listingType === "rental" ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {[
                              product.hirePeriodUnit || product.hirePeriod,
                              product.depositAmount != null &&
                              product.depositAmount > 0
                                ? `Deposit £${product.depositAmount}`
                                : null,
                              product.pickupDelivery,
                              product.condition,
                              product.whatsIncluded || product.materials,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        ) : null}
                      </div>
                      {!isRejecting && (
                        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
                          <Button
                            className={adminApproveButtonClass}
                            onClick={() => {
                              if (
                                isLeaValleyLiveBike(product) ||
                                isLeaValleyHireListing(product)
                              ) {
                                return;
                              }
                              setRejectingKey(null);
                              if (isStudioTeeName(product.name)) {
                                approveStudioTee();
                                return;
                              }
                              if (
                                serverHires.some((row) => row.id === product.id)
                              ) {
                                void approveLeaValleyHireListing(product.id)
                                  .then((ok) => {
                                    if (!ok) return;
                                    setServerHires((prev) =>
                                      prev.map((row) =>
                                        row.id === product.id
                                          ? { ...row, status: "approved" }
                                          : row
                                      )
                                    );
                                  })
                                  .catch((err) => {
                                    console.warn(
                                      "[admin] Hire listing was not approved",
                                      err
                                    );
                                  });
                                return;
                              }
                              void reviewShopListing(
                                leaValleyStorageKeyFor(product.id, ownerUid),
                                product.id,
                                "approved",
                                undefined,
                                product
                              );
                            }}
                          >
                            <Check className="size-4" />
                            Approve
                          </Button>
                          <Button
                            className={adminRejectButtonClass}
                            onClick={() => {
                              setRejectingKey(key);
                              setRejectNote(product.reviewNote ?? "");
                            }}
                          >
                            <XCircle className="size-4" />
                            Reject
                          </Button>
                        </div>
                      )}
                    </div>
                    {isRejecting && (
                      <div className="rounded-xl border border-destructive/20 bg-background p-3">
                        <label className="mb-1 block text-xs font-medium text-muted-foreground">
                          Note for seller (optional)
                        </label>
                        <input
                          value={rejectNote}
                          onChange={(e) => setRejectNote(e.target.value)}
                          placeholder="e.g. Please clarify materials and eco score"
                          className="mb-3 h-11 w-full rounded-lg border border-input bg-background px-3 text-base sm:text-sm"
                        />
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <Button
                            className={adminRejectButtonClass}
                            onClick={() => {
                              void reviewShopListing(
                                ownerUid,
                                product.id,
                                "rejected",
                                rejectNote,
                                product
                              ).then((ok) => {
                                if (!ok) return;
                                setRejectingKey(null);
                                setRejectNote("");
                              });
                            }}
                          >
                            <XCircle className="size-3.5" />
                            Confirm reject
                          </Button>
                          <Button
                            variant="outline"
                            className="h-11 min-h-11 w-full sm:w-auto"
                            onClick={() => {
                              setRejectingKey(null);
                              setRejectNote("");
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden border-primary/20">
          <CardHeader className="border-b border-primary/10 bg-emerald-50/40">
            <CardTitle className="font-heading">
              All listings for this shop
            </CardTitle>
            <CardDescription>
              {isLeaValleyApplication(selectedShop)
                ? `Hire listings stored for this shop (same seller record as Seller Hub). ${listingTotal} listed.`
                : `${listingTotal} listing${listingTotal === 1 ? "" : "s"} on ${selectedShop.shopName} (${pendingDetailRows.length} pending).`}
            </CardDescription>
          </CardHeader>
          <CardContent className="divide-y p-0">
            {isLeaValleyApplication(selectedShop) ? (
              <p className="px-6 py-2 text-xs text-muted-foreground">
                Notes: hire@leavalleycycles.demo is not a separate shop.
              </p>
            ) : null}
            {reviewedDetailRows.length === 0 && pendingDetailRows.length === 0 ? (
              <div className="px-6 py-10 text-center text-sm text-muted-foreground">
                No listings yet for this shop. When the seller submits from Seller
                Hub, products show under Pending products above.
              </div>
            ) : reviewedDetailRows.length === 0 ? (
              <div className="px-6 py-8 text-center text-sm text-muted-foreground">
                No approved or rejected listings yet — review Pending products above.
              </div>
            ) : (
              reviewedDetailRows.map(({ product, ownerUid }) => {
                const lb = listingBadge(product.status ?? "pending");
                const key = `${ownerUid}-${product.id}`;
                const missingPhoto =
                  product.status === "approved" &&
                  !isDurableListingPhoto(product.imageUrl);
                return (
                  <div key={key} className="space-y-3 px-5 py-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-semibold text-primary">
                            {product.name}
                          </span>
                          <AdminStatusBadge label={lb.label} tone={lb.tone} />
                          {missingPhoto ? (
                            <Badge className="bg-amber-100 text-amber-900">
                              No photo
                            </Badge>
                          ) : null}
                          <Badge
                            variant="secondary"
                            className={listingTypeBadgeClass(product.listingType)}
                          >
                            {listingTypeLabel(product.listingType)}
                          </Badge>
                          <Badge variant="outline">{product.category}</Badge>
                        </div>
                        <p className="mt-0.5 text-sm text-muted-foreground">
                          £{Number(product.price || 0).toFixed(2)}
                          {product.listingType === "rental" && product.priceNote
                            ? ` ${product.priceNote}`
                            : ""}
                          {product.listingType === "service"
                            ? product.duration
                              ? ` · ${product.duration}`
                              : ""
                            : ` · ${product.stock ?? 0} ${
                                product.listingType === "rental"
                                  ? "units"
                                  : "stock"
                              }`}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        {product.status === "approved" ? (
                          <label className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-input bg-background px-3 py-1.5 text-sm font-medium hover:bg-muted">
                            {missingPhoto ? "Upload photo" : "Replace photo"}
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp,image/gif"
                              className="sr-only"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                if (!file) return;
                                setListingReviewError(null);
                                void replaceListingPhoto(
                                  ownerUid,
                                  product,
                                  file
                                );
                              }}
                            />
                          </label>
                        ) : null}
                        {openedLea &&
                          product.status === "approved" &&
                          !isLeaValleyLiveBike(product) &&
                          serverHires.some((row) => row.id === product.id) && (
                            <Button
                              className={adminRejectButtonClass}
                              onClick={() => {
                                if (
                                  isLeaValleyLiveBike(product) ||
                                  isLeaValleyHireListing(product)
                                ) {
                                  return;
                                }
                                void rejectLeaValleyHireListing(product.id)
                                  .then((ok) => {
                                    if (!ok) return;
                                    setServerHires((prev) =>
                                      prev.map((row) =>
                                        row.id === product.id
                                          ? { ...row, status: "rejected" }
                                          : row
                                      )
                                    );
                                  })
                                  .catch((err) => {
                                    console.warn(
                                      "[admin] Hire listing was not rejected",
                                      err
                                    );
                                  });
                              }}
                            >
                              <XCircle className="size-3.5" />
                              Reject
                            </Button>
                          )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <p className="text-[11px] text-muted-foreground">
          Auto-approve at {TRUST_CONFIG.trustedMinApproved}+ approved listings
          &amp; low rejection rate
          {selectedShop.trustTier === "trusted" ? " · currently eligible" : ""}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-heading text-2xl font-semibold text-primary">
            Sellers
          </h2>
          <p className="mt-1 text-muted-foreground">
            Which stores are on the platform, legal type, and listing review.
            Pending applications load from Firestore (not this device’s
            localStorage).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => refreshShopApplicationsNow()}
            disabled={applicationsLoading}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-background px-3.5 text-sm font-medium text-foreground/70 ring-1 ring-border transition-colors hover:text-primary disabled:opacity-60"
          >
            {applicationsLoading ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <RefreshCw className="size-3.5" />
            )}
            Refresh
          </button>
          {(
            [
              ["shops", "Shops", Store],
              ["listings", "Listings", ShoppingBag],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubView(id)}
              className={`inline-flex h-10 items-center gap-1.5 rounded-lg px-3.5 text-sm font-medium transition-colors ${
                subView === id
                  ? "bg-primary text-primary-foreground"
                  : "bg-background text-foreground/70 ring-1 ring-border hover:text-primary"
              }`}
            >
              <Icon className="size-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {applicationsError ? (
        <div className="rounded-xl border border-amber-300/80 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <p className="font-medium">Could not refresh seller applications</p>
          <p className="mt-1 text-amber-900/90">{applicationsError}</p>
        </div>
      ) : null}

      {listingReviewError ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          <p className="font-medium">Listing review not saved</p>
          <p className="mt-1 text-destructive/90">{listingReviewError}</p>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          icon={Store}
          label="Seller shops"
          value={String(shopCounts.total)}
          hint={`${shopCounts.pending} awaiting approval`}
          onClick={
            pendingQueue.shops[0]
              ? () => setSelectedShopUid(pendingQueue.shops[0].uid)
              : undefined
          }
        />
        <StatCard
          icon={ShoppingBag}
          label="Listings in review"
          value={String(pendingListings.length)}
          hint="Pending product approvals"
          accent
          onClick={
            pendingListings[0]
              ? () => setSelectedShopUid(pendingListings[0].seller.uid)
              : undefined
          }
        />
        <StatCard
          icon={Check}
          label="Live listings"
          value={String(liveListings.length)}
          hint="Approved for marketplace"
        />
      </div>

      {subView === "shops" ? (
        <Card className="overflow-hidden border-primary/20">
          <CardHeader className="border-b border-primary/10 bg-emerald-50/50">
            <div className="flex items-center gap-2 text-primary">
              <Store className="size-4" />
              <span className="text-xs font-semibold uppercase tracking-wide">
                Stores on the platform
              </span>
            </div>
            <CardTitle className="font-heading">Shops</CardTitle>
            <CardDescription>
              Every seller shop — self-employed vs company, status, and
              listings. {shopCounts.total} shops on the platform.
            </CardDescription>
            <div className="space-y-3 pt-3">
              <label htmlFor="admin-shop-search" className="block">
                <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-primary/80">
                  Search by shop name or email
                </span>
                <input
                  id="admin-shop-search"
                  type="search"
                  value={shopQuery}
                  onChange={(event) => setShopQuery(event.target.value)}
                  placeholder="Search by shop name or email"
                  autoComplete="off"
                  className="h-11 w-full rounded-lg border border-input bg-background px-3 text-base focus:outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                />
              </label>
              <AdminFilterChips
                label="Shop status"
                value={shopStatusFilter}
                onChange={setShopStatusFilter}
                options={[
                  { value: "all", label: "All", count: shopStatusCounts.all },
                  {
                    value: "pending",
                    label: "Pending",
                    count: shopStatusCounts.pending,
                  },
                  {
                    value: "approved",
                    label: "Approved",
                    count: shopStatusCounts.approved,
                  },
                  {
                    value: "paused",
                    label: "Paused",
                    count: shopStatusCounts.paused,
                  },
                ]}
              />
              <p className="text-sm text-muted-foreground">
                {filteredShops.length === 1
                  ? "1 shop"
                  : `${filteredShops.length} shops`}
                {filteredShops.length > tableShops.length
                  ? ` · showing the first ${tableShops.length}`
                  : ""}
              </p>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {sortedShops.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <Store className="mx-auto size-8 text-primary/40" />
                <p className="mt-3 text-sm text-muted-foreground">
                  No seller shops yet. Sellers apply from the Seller Hub.
                </p>
              </div>
            ) : filteredShops.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-muted-foreground">
                {shopQuery.trim()
                  ? "No shops match that name or email."
                  : shopStatusFilter === "pending"
                    ? "No shops are waiting for approval."
                    : shopStatusFilter === "approved"
                      ? "No approved shops."
                      : "No paused shops."}
              </p>
            ) : (
              <>
                <ul className="divide-y lg:hidden">
                  {tableShops.map((s) => {
                    const badge = sellerAccountBadge(s.status);
                    const counts = shopLiveListingCount(s, allSellers);
                    return (
                      <li
                        key={s.uid}
                        className={`space-y-3 px-4 py-4 ${
                          s.status === "pending" ? "bg-gold/10" : ""
                        }`}
                      >
                        <button
                          type="button"
                          className="flex w-full items-start justify-between gap-3 text-left"
                          onClick={() => setSelectedShopUid(s.uid)}
                        >
                          <span className="min-w-0">
                            <span className="block text-base font-semibold text-primary">
                              {s.shopName}
                            </span>
                            <span className="mt-1 block break-all text-sm text-muted-foreground">
                              {s.email || "—"}
                            </span>
                          </span>
                          <AdminStatusBadge
                            label={badge.label}
                            tone={badge.tone}
                          />
                        </button>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                          <span>
                            <span className="font-medium text-foreground">
                              {legalTypeLabel(s.sellerType)}
                            </span>
                          </span>
                          <span className="tabular-nums">
                            {counts.approved} live / {counts.total} listings
                          </span>
                        </div>
                        <ShopListActions
                          shop={s}
                          approving={approvingUid === s.uid}
                          onView={() => setSelectedShopUid(s.uid)}
                          onApprove={() => {
                            void approveListedShop(s.uid);
                          }}
                          onResume={() =>
                            setSellerAccountStatus(s.uid, "approved")
                          }
                          onPause={() =>
                            setSellerAccountStatus(s.uid, "paused")
                          }
                          onReject={() =>
                            setSellerAccountStatus(s.uid, "rejected")
                          }
                        />
                      </li>
                    );
                  })}
                </ul>
                <div className="hidden overflow-x-auto lg:block">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="border-b border-border/80 bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3 font-medium">Shop name</th>
                        <th className="px-4 py-3 font-medium">Contact email</th>
                        <th className="px-4 py-3 font-medium">Legal type</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium">Listings</th>
                        <th className="px-4 py-3 font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {tableShops.map((s) => {
                        const badge = sellerAccountBadge(s.status);
                        const counts = shopLiveListingCount(s, allSellers);
                        return (
                          <tr
                            key={s.uid}
                            className={`cursor-pointer transition-colors hover:bg-emerald-50/40 ${
                              s.status === "pending" ? "bg-gold/10" : ""
                            }`}
                            onClick={() => setSelectedShopUid(s.uid)}
                          >
                            <td className="px-4 py-4 text-base font-semibold text-primary">
                              {s.shopName}
                            </td>
                            <td className="max-w-[240px] break-all px-4 py-4 text-muted-foreground">
                              {s.email || "—"}
                            </td>
                            <td className="px-4 py-4">
                              <Badge
                                variant="outline"
                                className={
                                  s.sellerType === "individual"
                                    ? "border-sky-300 bg-sky-50 text-sky-900"
                                    : s.sellerType === "business"
                                      ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                                      : undefined
                                }
                              >
                                {legalTypeLabel(s.sellerType)}
                              </Badge>
                            </td>
                            <td className="px-4 py-4">
                              <AdminStatusBadge
                                label={badge.label}
                                tone={badge.tone}
                              />
                            </td>
                            <td className="px-4 py-4 tabular-nums text-muted-foreground">
                              {counts.approved} live / {counts.total}
                            </td>
                            <td
                              className="px-4 py-4"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <ShopListActions
                                shop={s}
                                approving={approvingUid === s.uid}
                                onView={() => setSelectedShopUid(s.uid)}
                                onApprove={() => {
                                  void approveListedShop(s.uid);
                                }}
                                onResume={() =>
                                  setSellerAccountStatus(s.uid, "approved")
                                }
                                onPause={() =>
                                  setSellerAccountStatus(s.uid, "paused")
                                }
                                onReject={() =>
                                  setSellerAccountStatus(s.uid, "rejected")
                                }
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden border-primary/20">
          <CardHeader className="border-b border-primary/10 bg-emerald-50/40">
            <div className="flex items-center gap-2 text-primary">
              <ShoppingBag className="size-4" />
              <span className="text-xs font-semibold uppercase tracking-wide">
                Listing review
              </span>
            </div>
            <CardTitle className="font-heading">Seller listings</CardTitle>
            <CardDescription>
              Products, hire items, and services — approve or reject. Approved
              hire listings go live under Marketplace Rentals ({liveListings.length}{" "}
              live).
            </CardDescription>
            <div className="pt-3">
              <AdminFilterChips
                label="Listing status"
                value={listingFilter}
                onChange={setListingFilter}
                options={[
                  { value: "All", label: "All", count: allListings.length },
                  {
                    value: "pending",
                    label: "Pending",
                    count: pendingListings.length,
                  },
                  {
                    value: "approved",
                    label: "Live",
                    count: allListings.filter(
                      (row) => row.product.status === "approved"
                    ).length,
                  },
                  {
                    value: "rejected",
                    label: "Rejected",
                    count: allListings.filter(
                      (row) => row.product.status === "rejected"
                    ).length,
                  },
                ]}
              />
            </div>
          </CardHeader>
          <CardContent className="divide-y p-0">
            {listingRows.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <Leaf className="mx-auto size-8 text-primary/40" />
                <p className="mt-3 text-sm text-muted-foreground">
                  {listingFilter === "pending"
                    ? "No pending listings loaded. Open a shop to review its hires."
                    : "No listings in this filter."}
                </p>
              </div>
            ) : (
              listingRows.map(({ seller: s, product }) => {
                const badge = listingBadge(product.status ?? "pending");
                const key = `${s.uid}-${product.id}`;
                const isRejecting = rejectingKey === key;
                const pendingRow = (product.status ?? "pending") === "pending";
                return (
                  <div
                    key={key}
                    className={`space-y-3 px-5 py-4 ${
                      pendingRow ? "cursor-pointer bg-gold/10" : ""
                    }`}
                    onClick={
                      pendingRow
                        ? () => setSelectedShopUid(s.uid)
                        : undefined
                    }
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-semibold text-primary">
                            {product.name}
                          </span>
                          <AdminStatusBadge
                            label={badge.label}
                            tone={badge.tone}
                          />
                          <Badge
                            variant="secondary"
                            className={listingTypeBadgeClass(product.listingType)}
                          >
                            {listingTypeLabel(product.listingType)}
                          </Badge>
                          <Badge variant="outline">{product.category}</Badge>
                          <Badge className="bg-emerald-100 text-emerald-800">
                            {product.ecoScore}% eco
                          </Badge>
                        </div>
                        <p className="mt-0.5 text-sm text-muted-foreground">
                          <button
                            type="button"
                            className="font-medium text-primary underline-offset-2 hover:underline"
                            onClick={() => {
                              setSelectedShopUid(s.uid);
                              setSubView("shops");
                            }}
                          >
                            {s.shopName}
                          </button>{" "}
                          · £{product.price.toFixed(2)} · {product.stock}{" "}
                          {product.listingType === "service"
                            ? "slots"
                            : product.listingType === "rental"
                              ? "units"
                              : "stock"}
                        </p>
                        {product.subtitle ? (
                          <p className="mt-1 text-sm text-primary/80">
                            {product.subtitle}
                          </p>
                        ) : null}
                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                          {product.description || "No description"}
                        </p>
                        {(product.flagHits?.length ?? 0) > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {product.flagHits!.map((hit) => (
                              <Badge
                                key={`${product.id}-${hit.ruleId}-${hit.message}`}
                                className={flagSeverityClass(hit.severity)}
                              >
                                {hit.ruleId}
                              </Badge>
                            ))}
                          </div>
                        )}
                        {product.autoApproved && (
                          <p className="mt-1 text-xs text-emerald-700">
                            Auto-approved via trusted seller
                          </p>
                        )}
                      </div>
                      {!isRejecting && (
                        <div
                          className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row"
                          onClick={(event) => event.stopPropagation()}
                        >
                          {product.status !== "approved" && (
                            <Button
                              className={adminApproveButtonClass}
                              onClick={() => {
                                setRejectingKey(null);
                                if (isStudioTeeName(product.name)) {
                                  approveStudioTee();
                                  return;
                                }
                                void reviewShopListing(
                                  s.uid,
                                  product.id,
                                  "approved",
                                  undefined,
                                  product
                                );
                              }}
                            >
                              <Check className="size-4" />
                              Approve
                            </Button>
                          )}
                          {product.status !== "rejected" && (
                            <Button
                              className={adminRejectButtonClass}
                              onClick={() => {
                                setRejectingKey(key);
                                setRejectNote(product.reviewNote ?? "");
                              }}
                            >
                              <XCircle className="size-3.5" />
                              Reject
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                    {isRejecting && (
                      <div
                        className="rounded-xl border border-destructive/20 bg-background p-3"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <label className="mb-1 block text-xs font-medium text-muted-foreground">
                          Note for seller (optional)
                        </label>
                        <input
                          value={rejectNote}
                          onChange={(e) => setRejectNote(e.target.value)}
                          placeholder="e.g. Please clarify materials and eco score"
                          className="mb-3 h-11 w-full rounded-lg border border-input bg-background px-3 text-base sm:text-sm"
                        />
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <Button
                            className={adminRejectButtonClass}
                            onClick={() => {
                              void reviewShopListing(
                                s.uid,
                                product.id,
                                "rejected",
                                rejectNote,
                                product
                              ).then((ok) => {
                                if (!ok) return;
                                setRejectingKey(null);
                                setRejectNote("");
                              });
                            }}
                          >
                            <XCircle className="size-3.5" />
                            Confirm reject
                          </Button>
                          <Button
                            variant="outline"
                            className="h-11 min-h-11 w-full sm:w-auto"
                            onClick={() => {
                              setRejectingKey(null);
                              setRejectNote("");
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
