"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Download,
  FileSpreadsheet,
  Leaf,
  Pencil,
  Plus,
  ShoppingBag,
  Store,
  Trash2,
  TrendingUp,
  Upload,
  Wallet,
  X,
} from "lucide-react";

import { MarketingShell } from "@/components/layout/marketing-shell";
import {
  BecomeSellerApplicationConfirmation,
  BecomeSellerApplicationForm,
  BecomeSellerHero,
} from "@/components/seller/become-seller-application";
import { SellerAccountControls } from "@/components/seller/seller-account-controls";
import {
  bookableFormFromSlots,
  bookableSlotsFromForm,
  SellerListingForm,
  type SellerListingFormState,
} from "@/components/seller/seller-listing-form";
import {
  listingPhotosFromProduct,
  type ListingPhoto,
} from "@/components/seller/seller-listing-photo-upload";
import { productStatusBadge } from "@/components/seller/seller-hub-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAuth } from "@/contexts/auth-context";
import {
  sellerForSignedInAccount,
  useSeller,
} from "@/contexts/seller-context";
import { buildLoginHref, buildRegisterHref } from "@/lib/auth-redirect";
import type {
  HirePeriodUnit,
  ListingType,
  PickupDeliveryOption,
  ProductApprovalStatus,
  SellerProduct,
  SellerType,
} from "@/types";
import {
  PRODUCT_CATEGORIES,
  defaultCategoryFor,
  isApparelCategory,
  isVehicleCategory,
  listingTypeLabel,
} from "@/lib/listing-categories";
import {
  fileToListingDataUrl,
  resolveListingHeroImage,
  validateListingPhotoDataUrl,
  validateListingPhotoFile,
} from "@/lib/listing-photo-validation";
import {
  isHirePeriodUnit,
  isPickupDeliveryOption,
  sanitizeListingDetailsForType,
  validateListingRequiredFields,
} from "@/lib/listing-type-fields";
import { getCause } from "@/lib/causes";
import {
  hireRequestOverlapsConfirmed,
  listLeaValleyHireRequests,
  markLeaValleyHireRequestsSeen,
  setLeaValleyHireRequestStatus,
  unseenHireRequestCount,
  type HireRequest,
  type HireRequestStatus,
} from "@/lib/hire-requests";
import { requestHireDecisionEmail } from "@/lib/email/client";
import { isLeaValleySeller } from "@/lib/lea-valley-guest";
import { apparelSizeChart } from "@/lib/product-details";

const SellerOverviewPanel = lazy(() =>
  import("@/components/seller/seller-overview-panel").then((m) => ({
    default: m.SellerOverviewPanel,
  }))
);
const SellerAnalyticsPanel = lazy(() =>
  import("@/components/seller/seller-analytics-panel").then((m) => ({
    default: m.SellerAnalyticsPanel,
  }))
);
const SellerEarningsPanel = lazy(() =>
  import("@/components/seller/seller-earnings-panel").then((m) => ({
    default: m.SellerEarningsPanel,
  }))
);

function SellerPanelFallback() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-muted" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-xl bg-muted/80" />
        ))}
      </div>
      <div className="h-48 animate-pulse rounded-xl bg-muted/70" />
    </div>
  );
}

const CSV_HEADERS = [
  "title",
  "subtitle",
  "description",
  "category",
  "tags",
  "price",
  "eco_score",
  "stock",
] as const;

const emptyForm: SellerListingFormState = {
  listingType: "product",
  name: "",
  subtitle: "",
  description: "",
  category: "Kitchen",
  tags: [],
  tagInput: "",
  price: "",
  ecoScore: "90",
  stock: "25",
  materials: "",
  madeIn: "",
  careNotes: "",
  fitGuide: "",
  dimensions: "",
  includeSizeChart: false,
  sizeChartNote: "",
  duration: "",
  hireTerms: "",
  deliveryMode: "remote",
  deliveryNote: "",
  availabilityNote: "",
  whatsIncluded: "",
  requirements: "",
  groupSize: "",
  bookableMode: "weekly",
  bookableSlotsText: "",
  weeklyDays: [],
  weeklyStart: "",
  weeklyEnd: "",
  weeklyCapacity: "",
  hirePeriodUnit: "day",
  minHirePeriods: "",
  maxHirePeriods: "",
  depositAmount: "",
  pickupDelivery: "pickup",
  condition: "",
  imageUrl: "",
  vehicleMake: "",
  vehicleModel: "",
  vehicleYear: "",
  oemNote: "",
};

type ProductDraft = {
  name: string;
  subtitle: string;
  description: string;
  category: string;
  tags: string;
  price: string;
  ecoScore: string;
  stock: string;
};

const emptyDraft = (): ProductDraft => ({
  name: "",
  subtitle: "",
  description: "",
  category: "Kitchen",
  tags: "",
  price: "",
  ecoScore: "90",
  stock: "25",
});

type SellerTab = "overview" | "products" | "analytics" | "earnings" | "profile";
type ProductPanel = "none" | "single" | "bulk";

function parseTags(raw: string): string[] {
  return raw
    .split(/[,;]+/)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .filter((t, i, arr) => arr.indexOf(t) === i)
    .slice(0, 12);
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseCsvProducts(text: string): {
  products: Omit<SellerProduct, "id" | "createdAt">[];
  errors: string[];
} {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return { products: [], errors: ["CSV needs a header row and at least one product."] };
  }

  const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, "_"));
  const idx = (key: string) => header.indexOf(key);

  if (idx("title") < 0 && idx("name") < 0) {
    return {
      products: [],
      errors: ["CSV must include a title (or name) column."],
    };
  }

  const products: Omit<SellerProduct, "id" | "createdAt">[] = [];
  const errors: string[] = [];

  lines.slice(1).forEach((line, rowIndex) => {
    const cells = parseCsvLine(line);
    const get = (keys: string[]) => {
      for (const key of keys) {
        const i = idx(key);
        if (i >= 0 && cells[i] !== undefined) return cells[i];
      }
      return "";
    };

    const name = get(["title", "name"]).trim();
    if (!name) {
      errors.push(`Row ${rowIndex + 2}: missing title.`);
      return;
    }

    const category = get(["category"]) || "Home";
    products.push({
      name,
      subtitle: get(["subtitle"]).trim(),
      description: get(["description", "desc"]).trim(),
      category: (PRODUCT_CATEGORIES as readonly string[]).includes(category)
        ? category
        : category || "Home",
      tags: parseTags(get(["tags", "keywords"])),
      price: Math.max(0, Number(get(["price"])) || 0),
      ecoScore: Math.min(100, Math.max(0, Number(get(["eco_score", "ecoscore", "eco"])) || 80)),
      stock: Math.max(0, Number(get(["stock", "quantity"])) || 0),
      listingType: "product",
      status: "pending",
      views: 0,
      sales: 0,
    });
  });

  return { products, errors };
}

function downloadCsvTemplate() {
  const sample = [
    CSV_HEADERS.join(","),
    '"Bamboo Toothbrush","Plastic-free daily care","FSC bamboo handle with soft plant-based bristles",Beauty,"bamboo,zero waste,oral care",6.50,96,120',
    '"Organic Cotton Tote","Everyday reusable bag","Heavyweight organic cotton tote for groceries and errands",Accessories,"organic,tote,reuse",18.00,92,80',
  ].join("\n");
  const blob = new Blob([sample], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "forest-buddies-products-template.csv";
  a.click();
  URL.revokeObjectURL(url);
}

function SellerPageInner() {
  const { user, loading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const {
    seller: storedSeller,
    allSellers,
    loading: sellerLoading,
    applyAsSeller,
    resyncPendingApplication,
    cancelPendingApplication,
    applicationSynced,
    applicationSyncError,
    resumeSeller,
    addProduct,
    addProducts,
    updateProduct,
    listingsMissingDurableImage,
    backfillListingPhoto,
    deleteProduct,
    requestPayout,
    updateSellerProfile,
  } = useSeller();
  const seller = useMemo(
    () =>
      sellerForSignedInAccount(
        storedSeller,
        allSellers,
        user?.email,
        user?.uid
      ),
    [storedSeller, allSellers, user?.email, user?.uid]
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const openedAddFromQuery = useRef(false);
  const addIntent = searchParams.get("add");

  const [tab, setTab] = useState<SellerTab>("overview");
  const [resubmitting, setResubmitting] = useState(false);
  const [confirmCancelApplication, setConfirmCancelApplication] =
    useState(false);
  const [cancellingApplication, setCancellingApplication] = useState(false);
  const [cancelApplicationError, setCancelApplicationError] = useState<
    string | null
  >(null);
  const [shopName, setShopName] = useState("");
  const [bio, setBio] = useState("");
  const [story, setStory] = useState("");
  const [sellerType, setSellerType] = useState<SellerType>("business");
  const [tradingName, setTradingName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [servicesOffered, setServicesOffered] = useState("");
  const [professionalBackground, setProfessionalBackground] = useState("");
  const [location, setLocation] = useState("");
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [confirmTypeSwitch, setConfirmTypeSwitch] = useState(false);
  const [panel, setPanel] = useState<ProductPanel>("none");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [listingPhotos, setListingPhotos] = useState<ListingPhoto[]>([]);
  const [bulkMode, setBulkMode] = useState<"csv" | "form">("csv");
  const [bulkDrafts, setBulkDrafts] = useState<ProductDraft[]>([
    emptyDraft(),
    emptyDraft(),
    emptyDraft(),
  ]);
  const [bulkMessage, setBulkMessage] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [listingSubmitError, setListingSubmitError] = useState<string | null>(
    null
  );
  const [listingSubmitting, setListingSubmitting] = useState(false);
  const [catalogFilter, setCatalogFilter] = useState<
    "All" | ProductApprovalStatus
  >("All");

  useEffect(() => {
    if (
      !seller ||
      seller.status !== "approved" ||
      openedAddFromQuery.current
    ) {
      return;
    }
    if (addIntent !== "product" && addIntent !== "1") return;
    openedAddFromQuery.current = true;
    setEditingId(null);
    setListingPhotos([]);
    setForm({
      ...emptyForm,
      listingType: "product",
      category: defaultCategoryFor("product"),
      stock: "25",
    });
    setPanel("single");
    setTab("products");
  }, [seller, addIntent]);

  useEffect(() => {
    if (seller && seller.status === "approved") {
      setShopName(seller.shopName);
      setBio(seller.bio);
      setStory(seller.story ?? "");
      setSellerType(seller.sellerType ?? "business");
      setTradingName(seller.tradingName ?? "");
      setCompanyName(seller.companyName ?? "");
      setServicesOffered(seller.servicesOffered ?? "");
      setProfessionalBackground(seller.professionalBackground ?? "");
      setLocation(seller.location ?? "");
    }
  }, [seller]);

  const pendingCount = useMemo(
    () =>
      (seller?.products ?? []).filter((p) => p.status === "pending").length,
    [seller?.products]
  );
  const approvedCount = useMemo(
    () =>
      (seller?.products ?? []).filter((p) => p.status === "approved").length,
    [seller?.products]
  );
  const rejectedCount = useMemo(
    () =>
      (seller?.products ?? []).filter((p) => p.status === "rejected").length,
    [seller?.products]
  );
  const catalogProducts = useMemo(
    () =>
      (seller?.products ?? []).filter(
        (p) =>
          catalogFilter === "All" || (p.status ?? "pending") === catalogFilter
      ),
    [seller?.products, catalogFilter]
  );

  const leaValleyHub = Boolean(seller && isLeaValleySeller(seller));
  const [hireRequests, setHireRequests] = useState<HireRequest[]>([]);
  const [hireRequestsReady, setHireRequestsReady] = useState(false);
  const [hireCardOpen, setHireCardOpen] = useState(false);

  useEffect(() => {
    if (!leaValleyHub) {
      setHireRequests([]);
      setHireRequestsReady(true);
      setHireCardOpen(false);
      return;
    }

    let cancelled = false;
    setHireRequestsReady(false);
    void listLeaValleyHireRequests()
      .then((rows) => {
        if (!cancelled) setHireRequests(rows);
      })
      .catch(() => {
        if (!cancelled) setHireRequests([]);
      })
      .finally(() => {
        if (!cancelled) setHireRequestsReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [leaValleyHub, seller?.uid]);

  const hireNewCount = unseenHireRequestCount(hireRequests);

  function openHireRequests() {
    setHireCardOpen(true);
    const ids = hireRequests.filter((row) => !row.seen).map((row) => row.id);
    if (ids.length === 0) return;
    setHireRequests((rows) =>
      rows.map((row) => (ids.includes(row.id) ? { ...row, seen: true } : row))
    );
    void markLeaValleyHireRequestsSeen(ids);
  }

  async function decideHireRequest(
    id: string,
    status: Extract<HireRequestStatus, "Confirmed" | "Declined">
  ) {
    const row = hireRequests.find((item) => item.id === id);
    const previous = row?.status ?? "new";
    if (!row) throw new Error("That request is gone.");
    if (
      status === "Confirmed" &&
      hireRequestOverlapsConfirmed(row, hireRequests)
    ) {
      throw new Error("Overlaps a confirmed hire for that bike.");
    }
    setHireRequests((rows) =>
      rows.map((item) => (item.id === id ? { ...item, status } : item))
    );
    try {
      const mail = await requestHireDecisionEmail({
        email: row.email,
        listingTitle: row.listingTitle,
        dates: row.dates,
        decision: status,
        requestId: row.id,
        listingId: row.listingId,
      });
      if (!mail.ok) {
        throw new Error(mail.error ?? "Could not send that email.");
      }
      await setLeaValleyHireRequestStatus(id, status);
    } catch (error) {
      setHireRequests((rows) =>
        rows.map((item) => (item.id === id ? { ...item, status: previous } : item))
      );
      throw error;
    }
  }

  if (authLoading || sellerLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cream text-muted-foreground">
        Loading seller hub…
      </div>
    );
  }

  // Logged out — welcoming gate with sign-in
  if (!user) {
    return (
      <MarketingShell>
        <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-16">
          <BecomeSellerHero />
          <Card className="border-primary/20">
            <CardHeader>
              <CardTitle className="font-heading">Sign in to apply</CardTitle>
              <CardDescription>
                Create a free account — then choose Individual / Self-Employed
                or Business / Company in a short application.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 sm:flex-row">
              <Button
                nativeButton={false}
                render={<Link href={buildLoginHref("/seller")} />}
                className="flex-1"
              >
                Sign in to continue
              </Button>
              <Button
                nativeButton={false}
                render={<Link href={buildRegisterHref("/seller")} />}
                variant="outline"
                className="flex-1"
              >
                Create free account
              </Button>
            </CardContent>
          </Card>
          <p className="mt-6 text-center text-sm text-muted-foreground">
            Already selling?{" "}
            <Link
              href={buildLoginHref("/seller")}
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              Open Seller Hub
            </Link>
          </p>
        </div>
      </MarketingShell>
    );
  }

  // Not applied yet — or canceled (re-apply)
  if (!seller || seller.status === "none") {
    const isReapply = Boolean(
      seller?.canceledAt || (seller?.products?.length ?? 0) > 0
    );
    return (
      <MarketingShell>
        <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6 sm:py-14">
          <BecomeSellerHero />
          {isReapply && seller && (
            <div className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50/60 px-4 py-3 text-sm text-emerald-950">
              <p className="font-medium">Welcome back</p>
              <p className="mt-1 text-emerald-900/85">
                Your previous catalog ({seller.products.length} listing
                {seller.products.length === 1 ? "" : "s"}) and earnings are
                still saved. Submit a new application to sell again — listings
                stay hidden until you&apos;re approved.
              </p>
            </div>
          )}
          <BecomeSellerApplicationForm
            onSubmit={applyAsSeller}
            initial={
              seller
                ? {
                    sellerType: seller.sellerType,
                    shopName: seller.shopName,
                    bio: seller.bio,
                    story: seller.story,
                    location: seller.location,
                    tradingName: seller.tradingName,
                    servicesOffered: seller.servicesOffered,
                    professionalBackground: seller.professionalBackground,
                    companyName: seller.companyName,
                  }
                : undefined
            }
          />
          <p className="mt-6 text-center text-sm text-muted-foreground">
            Prefer to browse first?{" "}
            <Link
              href="/shop"
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              See seller shops
            </Link>{" "}
            or{" "}
            <Link
              href="/marketplace"
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              the marketplace
            </Link>
            .
          </p>
        </div>
      </MarketingShell>
    );
  }

  // Pending approval — confirmation after submit
  if (seller.status === "pending") {
    const isSolo = seller.sellerType === "individual";
    const applicantEmail = seller.email || user?.email || null;
    return (
      <MarketingShell>
        <div className="mx-auto max-w-lg px-4 py-12 sm:px-6 sm:py-16">
          <div className="text-center">
            <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-gold/20">
              <Leaf className="size-7 text-primary" />
            </div>
            <h1 className="font-heading text-2xl font-semibold text-primary sm:text-3xl">
              You&apos;re on the list
            </h1>
            <p className="mt-2 text-sm text-foreground/80">
              <strong>{seller.shopName}</strong> is pending review.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Badge className="bg-gold/25 text-primary">Pending review</Badge>
              <Badge
                variant="outline"
                className={
                  isSolo ? "border-sky-300 bg-sky-50 text-sky-900" : undefined
                }
              >
                {isSolo ? "Individual / Self-Employed" : "Business / Company"}
              </Badge>
            </div>
          </div>

          <Card className="mt-8 border-primary/20">
            <CardContent className="pt-6">
              <BecomeSellerApplicationConfirmation
                shopName={seller.shopName}
                applicantEmail={applicantEmail}
                syncError={applicationSyncError}
                syncing={resubmitting}
                onResubmit={async () => {
                  setResubmitting(true);
                  try {
                    await resyncPendingApplication();
                  } finally {
                    setResubmitting(false);
                  }
                }}
              />
              {!applicationSyncError ? (
                <div className="mt-4 border-t border-border/60 px-1 pt-4 text-center text-xs text-muted-foreground">
                  {applicationSynced
                    ? "Your application is in the review queue."
                    : "Syncing your application to the review queue…"}{" "}
                  <button
                    type="button"
                    disabled={resubmitting}
                    onClick={() => {
                      setResubmitting(true);
                      void resyncPendingApplication().finally(() =>
                        setResubmitting(false)
                      );
                    }}
                    className="font-medium text-primary underline-offset-2 hover:underline disabled:opacity-60"
                  >
                    {resubmitting ? "Resubmitting…" : "Resubmit"}
                  </button>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card className="mt-6 border-border/80">
            <CardHeader className="pb-3">
              <CardTitle className="font-heading text-lg">
                Application summary
              </CardTitle>
              <CardDescription>
                Submitted{" "}
                {seller.appliedAt
                  ? new Date(seller.appliedAt).toLocaleDateString()
                  : "recently"}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {applicantEmail && (
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Applicant email
                  </p>
                  <p className="text-foreground/85">{applicantEmail}</p>
                </div>
              )}
              {isSolo && seller.tradingName && (
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Trading name
                  </p>
                  <p>{seller.tradingName}</p>
                </div>
              )}
              {!isSolo && seller.companyName && (
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Company
                  </p>
                  <p>{seller.companyName}</p>
                </div>
              )}
              {seller.servicesOffered && (
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Offerings
                  </p>
                  <p>{seller.servicesOffered}</p>
                </div>
              )}
              {seller.professionalBackground && (
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Background
                  </p>
                  <p className="text-foreground/85">
                    {seller.professionalBackground}
                  </p>
                </div>
              )}
              {seller.bio && (
                <div>
                  <p className="text-sm font-medium text-foreground">Bio</p>
                  <p>{seller.bio}</p>
                </div>
              )}
              {seller.location && (
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Location
                  </p>
                  <p>{seller.location}</p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="mt-6 border-border/80">
            <CardContent className="space-y-3 pt-6">
              {confirmCancelApplication ? (
                <div
                  className="rounded-xl border border-destructive/30 bg-destructive/5 p-4"
                  role="dialog"
                  aria-labelledby="cancel-application-title"
                >
                  <p
                    id="cancel-application-title"
                    className="flex items-center gap-2 font-medium text-destructive"
                  >
                    <AlertTriangle className="size-4 shrink-0" />
                    Cancel this application?
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    We&apos;ll remove{" "}
                    <strong className="text-foreground">
                      {seller.shopName}
                    </strong>{" "}
                    from the review queue. You can submit a new application
                    anytime with this account.
                  </p>
                  {cancelApplicationError ? (
                    <p
                      className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                      role="alert"
                    >
                      {cancelApplicationError}
                    </p>
                  ) : null}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-destructive/40 text-destructive hover:bg-destructive/5"
                      disabled={cancellingApplication}
                      onClick={() => {
                        setCancellingApplication(true);
                        setCancelApplicationError(null);
                        void cancelPendingApplication()
                          .then((result) => {
                            if (!result.ok) {
                              setCancelApplicationError(
                                result.error ||
                                  "Could not cancel your application. Please try again."
                              );
                              setCancellingApplication(false);
                              return;
                            }
                            setConfirmCancelApplication(false);
                            setCancellingApplication(false);
                          })
                          .catch((err) => {
                            setCancelApplicationError(
                              err instanceof Error
                                ? err.message
                                : "Could not cancel your application. Please try again."
                            );
                            setCancellingApplication(false);
                          });
                      }}
                    >
                      {cancellingApplication
                        ? "Cancelling…"
                        : "Yes, cancel application"}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={cancellingApplication}
                      onClick={() => {
                        setConfirmCancelApplication(false);
                        setCancelApplicationError(null);
                      }}
                    >
                      Keep my application
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      Changed your mind?
                    </p>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      Cancel removes you from the pending review list.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="border-destructive/35 text-destructive hover:bg-destructive/5"
                    onClick={() => {
                      setCancelApplicationError(null);
                      setConfirmCancelApplication(true);
                    }}
                  >
                    Cancel application
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<Link href="/marketplace" />}
            >
              Browse marketplace
            </Button>
            <Button
              variant="ghost"
              size="sm"
              nativeButton={false}
              render={<Link href="/dashboard" />}
            >
              Dashboard
            </Button>
          </div>
        </div>
      </MarketingShell>
    );
  }

  // Paused — shop & listings hidden; resume or cancel
  if (seller.status === "paused") {
    return (
      <SellerShell shopName={seller.shopName}>
        <div className="mx-auto max-w-xl space-y-6">
          <div className="text-center">
            <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-amber-100">
              <Store className="size-7 text-amber-900" />
            </div>
            <h1 className="font-heading text-2xl font-semibold text-primary">
              Selling paused
            </h1>
            <p className="mt-2 text-muted-foreground">
              <strong>{seller.shopName}</strong> is hidden from shoppers. Your
              listings and earnings are safe — resume when you&apos;re ready, or
              leave the program and re-apply later.
            </p>
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="font-heading text-lg">
                What&apos;s hidden right now
              </CardTitle>
              <CardDescription>
                Soft pause — nothing was deleted from your catalog.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <p>
                · Public shop page (/shop/{seller.slug}) not listed
              </p>
              <p>
                · {seller.products.length} listing
                {seller.products.length === 1 ? "" : "s"} kept offline
              </p>
              <p>· Earnings &amp; payout history unchanged</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="font-heading text-lg">
                Seller status
              </CardTitle>
            </CardHeader>
            <CardContent>
              <SellerAccountControls />
            </CardContent>
          </Card>
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              size="sm"
              className="gap-1.5"
              onClick={resumeSeller}
            >
              Resume selling
            </Button>
            <Button
              size="sm"
              variant="outline"
              nativeButton={false}
              render={<Link href="/dashboard" />}
            >
              Dashboard
            </Button>
          </div>
        </div>
      </SellerShell>
    );
  }

  // Rejected — allow re-apply
  if (seller.status === "rejected") {
    return (
      <MarketingShell>
        <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-16">
          <div className="mb-8 text-center">
            <h1 className="font-heading text-2xl font-semibold text-primary sm:text-3xl">
              Let&apos;s try again
            </h1>
            <p className="mt-2 text-muted-foreground">
              Your previous application for <strong>{seller.shopName}</strong>{" "}
              wasn&apos;t approved. Update your details — especially eco clarity
              — and resubmit. Solo makers and companies are still welcome.
            </p>
          </div>
          <BecomeSellerApplicationForm
            onSubmit={applyAsSeller}
            initial={{
              sellerType: seller.sellerType,
              shopName: seller.shopName,
              bio: seller.bio,
              story: seller.story,
              location: seller.location,
              tradingName: seller.tradingName,
              servicesOffered: seller.servicesOffered,
              professionalBackground: seller.professionalBackground,
              companyName: seller.companyName,
            }}
          />
          <div className="mt-6 text-center">
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<Link href="/dashboard" />}
            >
              Back to dashboard
            </Button>
          </div>
        </div>
      </MarketingShell>
    );
  }

  // Approved seller dashboard
  const hireFocused = Boolean(
    seller.servicesOffered &&
      /rental|hire/i.test(seller.servicesOffered)
  );

  function openAdd(listingType: ListingType = "product") {
    setEditingId(null);
    setListingPhotos([]);
    setListingSubmitError(null);
    setForm({
      ...emptyForm,
      listingType,
      category: defaultCategoryFor(listingType),
      stock: listingType === "product" ? "25" : "1",
    });
    setPanel("single");
    setTab("products");
  }

  function openBulk() {
    setEditingId(null);
    setBulkMessage(null);
    setBulkError(null);
    setBulkMode("csv");
    setBulkDrafts([emptyDraft(), emptyDraft(), emptyDraft()]);
    setPanel("bulk");
    setTab("products");
  }

  function closePanel() {
    setPanel("none");
    setEditingId(null);
    setForm(emptyForm);
    setListingPhotos([]);
    setBulkMessage(null);
    setBulkError(null);
    setListingSubmitError(null);
    setListingSubmitting(false);
  }

  function openEdit(product: SellerProduct) {
    setEditingId(product.id);
    setListingSubmitError(null);
    setListingPhotos(listingPhotosFromProduct(product));
    const listingType: ListingType =
      product.listingType === "service"
        ? "service"
        : product.listingType === "rental"
          ? "rental"
          : "product";
    const bookable = bookableFormFromSlots(product.bookableSlots);
    const hireUnit: HirePeriodUnit = isHirePeriodUnit(product.hirePeriodUnit)
      ? product.hirePeriodUnit
      : "day";
    const pickup: PickupDeliveryOption = isPickupDeliveryOption(
      product.pickupDelivery
    )
      ? product.pickupDelivery
      : "pickup";
    setForm({
      listingType,
      name: product.name,
      subtitle: product.subtitle ?? "",
      description: product.description,
      category: product.category,
      tags: product.tags ?? [],
      tagInput: "",
      price: String(product.price),
      ecoScore: String(product.ecoScore),
      stock: String(product.stock),
      materials: product.materials ?? "",
      madeIn: product.madeIn ?? "",
      careNotes: product.careNotes ?? "",
      fitGuide: product.fitGuide ?? "",
      dimensions: product.dimensions ?? "",
      includeSizeChart: Boolean(product.sizeChart?.rows?.length),
      sizeChartNote: product.sizeChart?.note ?? "",
      duration: product.duration ?? "",
      hireTerms: product.hireTerms ?? "",
      deliveryMode: product.deliveryMode ?? "remote",
      deliveryNote: product.deliveryNote ?? "",
      availabilityNote: product.availabilityNote ?? "",
      whatsIncluded:
        product.whatsIncluded ??
        (listingType === "service" || listingType === "rental"
          ? product.materials ?? ""
          : ""),
      requirements: product.requirements ?? "",
      groupSize: product.groupSize ?? "",
      ...bookable,
      hirePeriodUnit: hireUnit,
      minHirePeriods:
        product.minHirePeriods != null ? String(product.minHirePeriods) : "",
      maxHirePeriods:
        product.maxHirePeriods != null ? String(product.maxHirePeriods) : "",
      depositAmount:
        product.depositAmount != null ? String(product.depositAmount) : "",
      pickupDelivery: pickup,
      condition: product.condition ?? "",
      imageUrl: product.imageUrl ?? "",
      vehicleMake: product.vehicleMake ?? "",
      vehicleModel: product.vehicleModel ?? "",
      vehicleYear: product.vehicleYear ?? "",
      oemNote: product.oemNote ?? "",
    });
    setPanel("single");
    setTab("products");
  }

  function addTagFromInput() {
    const next = parseTags(form.tagInput);
    if (next.length === 0) return;
    setForm((f) => ({
      ...f,
      tags: [...new Set([...f.tags, ...next])].slice(0, 12),
      tagInput: "",
    }));
  }

  function removeTag(tag: string) {
    setForm((f) => ({ ...f, tags: f.tags.filter((t) => t !== tag) }));
  }

  async function saveProduct(e: React.FormEvent) {
    e.preventDefault();
    if (listingSubmitting) return;
    setListingSubmitError(null);
    const existing = editingId
      ? seller?.products.find((p) => p.id === editingId)
      : undefined;
    const isProduct = form.listingType === "product";
    const apparelListing = isProduct && isApparelCategory(form.category);
    const includeVehicleFitment =
      isProduct && isVehicleCategory(form.category);
    const required = validateListingRequiredFields({
      listingType: form.listingType,
      name: form.name,
      price: form.price,
      description: form.description,
      category: form.category,
      duration: form.duration,
      hirePeriodUnit: form.hirePeriodUnit,
    });
    if (!required.ok) {
      setListingSubmitError(
        `Please complete: ${required.missing.join(", ")}.`
      );
      return;
    }
    const uploadedUrls = listingPhotos.map((p) => p.previewUrl);
    const heroImage = resolveListingHeroImage({
      uploadedUrls,
      imageUrl: form.imageUrl,
      existingImageUrl: existing?.imageUrl,
    });
    // Empty photo list clears gallery (edit path loads existing photos into state,
    // so untouched edits still re-save the same gallery).
    const galleryFromPhotos =
      uploadedUrls.length > 0 ? uploadedUrls.slice(0, 4) : undefined;
    const typed = sanitizeListingDetailsForType({
      listingType: form.listingType,
      category: form.category,
      materials: form.materials,
      madeIn: form.madeIn,
      careNotes: form.careNotes,
      dimensions: form.dimensions,
      fitGuide: form.fitGuide,
      duration: form.duration,
      hireTerms: form.hireTerms,
      deliveryMode: form.deliveryMode,
      deliveryNote: form.deliveryNote,
      availabilityNote: form.availabilityNote,
      whatsIncluded: form.whatsIncluded,
      requirements: form.requirements,
      groupSize: form.groupSize,
      bookableSlots: bookableSlotsFromForm(form),
      hirePeriodUnit: form.hirePeriodUnit,
      minHirePeriods: form.minHirePeriods,
      maxHirePeriods: form.maxHirePeriods,
      depositAmount: form.depositAmount,
      pickupDelivery: form.pickupDelivery,
      condition: form.condition,
      stock: form.stock,
      vehicleMake: form.vehicleMake,
      vehicleModel: form.vehicleModel,
      vehicleYear: form.vehicleYear,
      oemNote: form.oemNote,
    });
    const payload: Omit<SellerProduct, "id" | "createdAt"> = {
      listingType: form.listingType,
      name: form.name.trim(),
      subtitle: form.subtitle.trim(),
      description: form.description.trim(),
      category: form.category,
      tags: form.tags,
      price: Number(form.price) || 0,
      ecoScore: Math.min(100, Math.max(0, Number(form.ecoScore) || 0)),
      stock: typed.stock ?? Math.max(0, Number(form.stock) || 0),
      materials: typed.materials,
      madeIn: typed.madeIn,
      careNotes: typed.careNotes,
      fitGuide: typed.fitGuide,
      dimensions: typed.dimensions,
      sizeChart:
        apparelListing && form.includeSizeChart
          ? apparelSizeChart(form.sizeChartNote.trim() || undefined)
          : undefined,
      duration: typed.duration,
      hirePeriod: typed.hirePeriod,
      hirePeriodUnit: typed.hirePeriodUnit,
      minHirePeriods: typed.minHirePeriods,
      maxHirePeriods: typed.maxHirePeriods,
      hireTerms: typed.hireTerms,
      priceNote: typed.priceNote,
      deliveryMode: typed.deliveryMode,
      deliveryNote: typed.deliveryNote,
      availabilityNote: typed.availabilityNote,
      whatsIncluded: typed.whatsIncluded,
      requirements: typed.requirements,
      groupSize: typed.groupSize,
      bookableSlots: typed.bookableSlots,
      depositAmount: typed.depositAmount,
      pickupDelivery: typed.pickupDelivery,
      condition: typed.condition,
      // Uploaded photos take priority; Image URL / existing stay as fallbacks
      // so older URL-only listings keep working when sellers edit without re-upload.
      imageUrl: heroImage,
      gallery: galleryFromPhotos,
      vehicleMake: includeVehicleFitment ? typed.vehicleMake : undefined,
      vehicleModel: includeVehicleFitment ? typed.vehicleModel : undefined,
      vehicleYear: includeVehicleFitment ? typed.vehicleYear : undefined,
      oemNote: includeVehicleFitment ? typed.oemNote : undefined,
      status: "pending",
      views: 0,
      sales: 0,
      // Preserve storytelling assets when editing
      storySnippet: existing?.storySnippet,
      impactNote: existing?.impactNote,
    };
    if (!payload.name) return;

    setListingSubmitting(true);
    try {
      if (editingId) {
        await updateProduct(editingId, {
          ...payload,
          views: existing?.views ?? 0,
          sales: existing?.sales ?? 0,
          status: existing?.status ?? "pending",
        });
      } else {
        await addProduct(payload);
      }
      closePanel();
    } catch (err) {
      setListingSubmitError(
        err instanceof Error
          ? err.message
          : "Could not save your listing for admin review. Please try again."
      );
    } finally {
      setListingSubmitting(false);
    }
  }

  function draftToPayload(
    draft: ProductDraft
  ): Omit<SellerProduct, "id" | "createdAt"> | null {
    const name = draft.name.trim();
    if (!name) return null;
    return {
      listingType: "product",
      name,
      subtitle: draft.subtitle.trim(),
      description: draft.description.trim(),
      category: draft.category,
      tags: parseTags(draft.tags),
      price: Math.max(0, Number(draft.price) || 0),
      ecoScore: Math.min(100, Math.max(0, Number(draft.ecoScore) || 80)),
      stock: Math.max(0, Number(draft.stock) || 0),
      status: "pending",
      views: 0,
      sales: 0,
    };
  }

  async function saveBulkForm(e: React.FormEvent) {
    e.preventDefault();
    setBulkError(null);
    const payloads = bulkDrafts
      .map(draftToPayload)
      .filter((p): p is Omit<SellerProduct, "id" | "createdAt"> => p !== null);

    if (payloads.length === 0) {
      setBulkError("Add at least one product with a title.");
      return;
    }

    try {
      const count = await addProducts(payloads);
      setBulkMessage(
        `Listed ${count} sustainable product${count === 1 ? "" : "s"}.`
      );
      setBulkDrafts([emptyDraft(), emptyDraft()]);
    } catch (err) {
      setBulkError(
        err instanceof Error
          ? err.message
          : "Could not save your listings for admin review. Please try again."
      );
    }
  }

  async function handleCsvFile(file: File) {
    setBulkError(null);
    setBulkMessage(null);
    try {
      const text = await file.text();
      const { products, errors } = parseCsvProducts(text);
      if (products.length === 0) {
        setBulkError(errors[0] || "No valid products found in CSV.");
        return;
      }
      const count = await addProducts(products);
      setBulkMessage(
        `Imported ${count} product${count === 1 ? "" : "s"} from CSV.` +
          (errors.length ? ` (${errors.length} row${errors.length === 1 ? "" : "s"} skipped)` : "")
      );
    } catch (err) {
      setBulkError(
        err instanceof Error
          ? err.message
          : "Could not read that CSV file. Try the template format."
      );
    }
  }

  const tabs: { id: SellerTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: "overview", label: "Overview", icon: TrendingUp },
    { id: "products", label: "Products", icon: ShoppingBag },
    { id: "analytics", label: "Analytics", icon: BarChart3 },
    { id: "earnings", label: "Earnings", icon: Wallet },
    { id: "profile", label: "Profile", icon: Store },
  ];

  return (
    <SellerShell shopName={seller.shopName} hireNewCount={hireNewCount}>
      <div className="mb-5 flex flex-col gap-4 sm:mb-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-heading text-xl font-semibold text-primary sm:text-3xl">
              {seller.shopName}
            </h1>
            <Badge className="bg-emerald-100 text-emerald-800">Approved</Badge>
            <Badge
              className={
                seller.trustTier === "trusted"
                  ? "bg-emerald-100 text-emerald-800"
                  : seller.trustTier === "standard"
                    ? "bg-primary/10 text-primary"
                    : "bg-muted text-muted-foreground"
              }
            >
              {seller.trustTier === "trusted"
                ? "Trusted"
                : seller.trustTier === "standard"
                  ? "Standard"
                  : "New seller"}
            </Badge>
          </div>
          <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
            {seller.bio || "Your eco seller dashboard"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={openBulk} className="gap-1.5 flex-1 sm:flex-none">
            <Upload className="size-4" />
            Bulk upload
          </Button>
          {hireFocused ? (
            <>
              <Button
                onClick={() => openAdd("rental")}
                className="gap-1.5 flex-1 sm:flex-none"
              >
                <Plus className="size-4" />
                Add hire listing
              </Button>
              <Button
                variant="outline"
                onClick={() => openAdd("product")}
                className="gap-1.5 flex-1 sm:flex-none"
              >
                <Plus className="size-4" />
                Add product
              </Button>
            </>
          ) : (
            <Button
              onClick={() => openAdd("product")}
              className="gap-1.5 flex-1 sm:flex-none"
            >
              <Plus className="size-4" />
              Add product
            </Button>
          )}
        </div>
      </div>

      <nav className="scrollbar-none -mx-3 mb-6 flex gap-1 overflow-x-auto px-3 pb-1 sm:mx-0 sm:mb-8 sm:px-0">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              tab === item.id
                ? "bg-primary text-primary-foreground"
                : "text-foreground/70 hover:bg-muted hover:text-primary"
            }`}
          >
            <item.icon className="size-4" />
            {item.label}
            {item.id === "overview" && hireNewCount > 0 ? (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                  tab === item.id
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : "bg-amber-100 text-amber-900"
                }`}
              >
                {hireNewCount} new
              </span>
            ) : null}
          </button>
        ))}
      </nav>

      {tab === "overview" && (
        <Suspense fallback={<SellerPanelFallback />}>
          <SellerOverviewPanel
            seller={seller}
            onTab={setTab}
            onAddFirstProduct={() => openAdd("product")}
            hireRequests={hireRequests}
            hireRequestsReady={hireRequestsReady}
            hireNewCount={hireNewCount}
            hireCardOpen={hireCardOpen}
            onOpenHireRequests={openHireRequests}
            onHireRequestStatus={decideHireRequest}
          />
        </Suspense>
      )}

      {tab === "products" && (
        <div className="space-y-6">
          {panel === "single" && (
            <Card className="overflow-hidden border-primary/25 bg-gradient-to-br from-emerald-50/80 via-background to-cream">
              <CardHeader className="flex flex-row items-start justify-between gap-3 border-b border-primary/10 pb-4">
                <div>
                  <div className="mb-1 flex items-center gap-2 text-primary">
                    <Leaf className="size-4" />
                    <span className="text-xs font-semibold uppercase tracking-wide">
                      Eco listing
                    </span>
                  </div>
                  <CardTitle className="font-heading">
                    {editingId ? "Edit listing" : "Add a listing"}
                  </CardTitle>
                  <CardDescription className="mt-1">
                    Products or bookable services (legal, consulting,
                    workshops…). New listings go to admin approval.
                  </CardDescription>
                </div>
                <Button variant="ghost" size="icon" onClick={closePanel}>
                  <X className="size-4" />
                </Button>
              </CardHeader>
              <CardContent className="pt-6">
                <SellerListingForm
                  form={form}
                  setForm={setForm}
                  listingPhotos={listingPhotos}
                  setListingPhotos={setListingPhotos}
                  editingId={editingId}
                  onSubmit={saveProduct}
                  onCancel={closePanel}
                  addTagFromInput={addTagFromInput}
                  removeTag={removeTag}
                  defaultCategoryFor={defaultCategoryFor}
                  submitError={listingSubmitError}
                  submitting={listingSubmitting}
                />
              </CardContent>
            </Card>
          )}

          {panel === "bulk" && (
            <Card className="overflow-hidden border-primary/25">
              <CardHeader className="flex flex-row items-start justify-between gap-3 border-b border-primary/10 bg-emerald-50/50 pb-4">
                <div>
                  <div className="mb-1 flex items-center gap-2 text-primary">
                    <FileSpreadsheet className="size-4" />
                    <span className="text-xs font-semibold uppercase tracking-wide">
                      Bulk upload
                    </span>
                  </div>
                  <CardTitle className="font-heading">
                    Add multiple products
                  </CardTitle>
                  <CardDescription className="mt-1">
                    Upload a CSV or fill a few rows at once — same eco fields as
                    the single form.
                  </CardDescription>
                </div>
                <Button variant="ghost" size="icon" onClick={closePanel}>
                  <X className="size-4" />
                </Button>
              </CardHeader>
              <CardContent className="space-y-5 pt-6">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={bulkMode === "csv" ? "default" : "outline"}
                    onClick={() => setBulkMode("csv")}
                    className="gap-1.5"
                  >
                    <Upload className="size-3.5" />
                    CSV file
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={bulkMode === "form" ? "default" : "outline"}
                    onClick={() => setBulkMode("form")}
                    className="gap-1.5"
                  >
                    <Plus className="size-3.5" />
                    Quick form
                  </Button>
                </div>

                {bulkMessage && (
                  <p className="rounded-lg bg-emerald-100 px-3 py-2 text-sm text-emerald-900">
                    {bulkMessage}
                  </p>
                )}
                {bulkError && (
                  <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
                    {bulkError}
                  </p>
                )}

                {bulkMode === "csv" ? (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-dashed border-emerald-300 bg-emerald-50/40 px-5 py-8 text-center">
                      <Upload className="mx-auto size-8 text-primary/70" />
                      <p className="mt-3 text-sm font-medium text-foreground">
                        Drop a CSV or choose a file
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Columns: title, subtitle, description, category, tags,
                        price, eco_score, stock
                      </p>
                      <div className="mt-4 flex flex-wrap justify-center gap-2">
                        <Button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="gap-1.5"
                        >
                          <Upload className="size-4" />
                          Choose CSV
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={downloadCsvTemplate}
                          className="gap-1.5"
                        >
                          <Download className="size-4" />
                          Download template
                        </Button>
                      </div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".csv,text/csv"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleCsvFile(file);
                          e.target.value = "";
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <form onSubmit={saveBulkForm} className="space-y-4">
                    {bulkDrafts.map((draft, index) => (
                      <div
                        key={index}
                        className="rounded-xl border border-border/80 bg-muted/20 p-4"
                      >
                        <div className="mb-3 flex items-center justify-between">
                          <span className="text-xs font-semibold uppercase tracking-wide text-primary">
                            Product {index + 1}
                          </span>
                          {bulkDrafts.length > 1 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 text-destructive"
                              onClick={() =>
                                setBulkDrafts((rows) =>
                                  rows.filter((_, i) => i !== index)
                                )
                              }
                            >
                              Remove
                            </Button>
                          )}
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-xs text-muted-foreground">
                              Title
                            </label>
                            <input
                              value={draft.name}
                              onChange={(e) =>
                                setBulkDrafts((rows) =>
                                  rows.map((r, i) =>
                                    i === index
                                      ? { ...r, name: e.target.value }
                                      : r
                                  )
                                )
                              }
                              placeholder="Product title"
                              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-xs text-muted-foreground">
                              Subtitle
                            </label>
                            <input
                              value={draft.subtitle}
                              onChange={(e) =>
                                setBulkDrafts((rows) =>
                                  rows.map((r, i) =>
                                    i === index
                                      ? { ...r, subtitle: e.target.value }
                                      : r
                                  )
                                )
                              }
                              placeholder="Eco benefit line"
                              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs text-muted-foreground">
                              Category
                            </label>
                            <select
                              value={draft.category}
                              onChange={(e) =>
                                setBulkDrafts((rows) =>
                                  rows.map((r, i) =>
                                    i === index
                                      ? { ...r, category: e.target.value }
                                      : r
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                            >
                              {PRODUCT_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-xs text-muted-foreground">
                              Price (£)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={draft.price}
                              onChange={(e) =>
                                setBulkDrafts((rows) =>
                                  rows.map((r, i) =>
                                    i === index
                                      ? { ...r, price: e.target.value }
                                      : r
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs text-muted-foreground">
                              Eco score
                            </label>
                            <input
                              type="number"
                              min="0"
                              max="100"
                              value={draft.ecoScore}
                              onChange={(e) =>
                                setBulkDrafts((rows) =>
                                  rows.map((r, i) =>
                                    i === index
                                      ? { ...r, ecoScore: e.target.value }
                                      : r
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs text-muted-foreground">
                              Stock
                            </label>
                            <input
                              type="number"
                              min="0"
                              value={draft.stock}
                              onChange={(e) =>
                                setBulkDrafts((rows) =>
                                  rows.map((r, i) =>
                                    i === index
                                      ? { ...r, stock: e.target.value }
                                      : r
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-xs text-muted-foreground">
                              Tags (comma-separated)
                            </label>
                            <input
                              value={draft.tags}
                              onChange={(e) =>
                                setBulkDrafts((rows) =>
                                  rows.map((r, i) =>
                                    i === index
                                      ? { ...r, tags: e.target.value }
                                      : r
                                  )
                                )
                              }
                              placeholder="bamboo, organic, refill"
                              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-xs text-muted-foreground">
                              Description
                            </label>
                            <input
                              value={draft.description}
                              onChange={(e) =>
                                setBulkDrafts((rows) =>
                                  rows.map((r, i) =>
                                    i === index
                                      ? { ...r, description: e.target.value }
                                      : r
                                  )
                                )
                              }
                              placeholder="Brief product description"
                              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() =>
                          setBulkDrafts((rows) => [...rows, emptyDraft()])
                        }
                        className="gap-1.5"
                      >
                        <Plus className="size-4" />
                        Add another row
                      </Button>
                      <Button type="submit" className="gap-1.5">
                        <Leaf className="size-4" />
                        List all products
                      </Button>
                      <Button type="button" variant="ghost" onClick={closePanel}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="space-y-3 border-b pb-4">
              <div className="flex flex-row items-center justify-between gap-3">
                <div>
                  <CardTitle className="font-heading text-lg">
                    Your catalog
                  </CardTitle>
                  <CardDescription>
                    {seller.products.length} listing
                    {seller.products.length === 1 ? "" : "s"} · {approvedCount}{" "}
                    live
                  </CardDescription>
                </div>
                {panel === "none" && (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={openBulk}
                      className="gap-1"
                    >
                      <Upload className="size-3.5" />
                      Bulk
                    </Button>
                    {hireFocused ? (
                      <>
                        <Button
                          size="sm"
                          onClick={() => openAdd("rental")}
                          className="gap-1"
                        >
                          <Plus className="size-3.5" />
                          Add hire listing
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openAdd("product")}
                          className="gap-1"
                        >
                          <Plus className="size-3.5" />
                          Add product
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() => openAdd("product")}
                        className="gap-1"
                      >
                        <Plus className="size-3.5" />
                        Add
                      </Button>
                    )}
                  </div>
                )}
              </div>
              {seller.products.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["All", "All"],
                      ["pending", "Pending"],
                      ["approved", "Live"],
                      ["rejected", "Rejected"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setCatalogFilter(value)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                        catalogFilter === value
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted/60 text-foreground/70 hover:text-primary"
                      }`}
                    >
                      {label}
                      <span className="ml-1 opacity-70">
                        (
                        {value === "All"
                          ? seller.products.length
                          : value === "pending"
                            ? pendingCount
                            : value === "approved"
                              ? approvedCount
                              : rejectedCount}
                        )
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </CardHeader>
            <CardContent className="divide-y p-0">
              {listingsMissingDurableImage.length > 0 ? (
                <div className="space-y-3 bg-amber-50 px-5 py-4 text-sm text-amber-950">
                  <p className="font-medium">
                    Re-upload your photo to show it on the marketplace
                  </p>
                  <p className="text-amber-900/90">
                    {listingsMissingDurableImage.length} live listing
                    {listingsMissingDurableImage.length === 1 ? "" : "s"} are
                    missing a durable marketplace photo. Anonymous shoppers
                    still see a placeholder until you fix this — Live status
                    stays the same (no re-approval).
                  </p>
                  {listingSubmitError ? (
                    <p className="rounded-lg bg-destructive/10 px-3 py-2 text-destructive">
                      {listingSubmitError}
                    </p>
                  ) : null}
                  <ul className="space-y-2">
                    {listingsMissingDurableImage.map((id) => {
                      const product = seller.products.find((p) => p.id === id);
                      if (!product) return null;
                      return (
                        <li
                          key={id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-background/70 px-3 py-2"
                        >
                          <span className="font-medium">{product.name}</span>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => {
                                setListingSubmitError(null);
                                void backfillListingPhoto(id).then((result) => {
                                  if (!result.ok) {
                                    setListingSubmitError(
                                      result.error ||
                                        "Could not push the photo. Use Re-upload to choose a new file."
                                    );
                                  }
                                });
                              }}
                            >
                              Sync local photo
                            </Button>
                            <label className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-input bg-background px-3 py-1.5 text-sm font-medium hover:bg-muted">
                              Re-upload photo
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/gif"
                                className="sr-only"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  e.target.value = "";
                                  if (!file) return;
                                  setListingSubmitError(null);
                                  const check = validateListingPhotoFile(file);
                                  if (!check.ok) {
                                    setListingSubmitError(check.error);
                                    return;
                                  }
                                  void (async () => {
                                    try {
                                      const dataUrl =
                                        await fileToListingDataUrl(file);
                                      const dataCheck =
                                        validateListingPhotoDataUrl(dataUrl);
                                      if (!dataCheck.ok) {
                                        setListingSubmitError(dataCheck.error);
                                        return;
                                      }
                                      const result = await backfillListingPhoto(
                                        id,
                                        dataUrl
                                      );
                                      if (!result.ok) {
                                        setListingSubmitError(
                                          result.error ||
                                            "Could not save the marketplace photo."
                                        );
                                      }
                                    } catch {
                                      setListingSubmitError(
                                        "Could not read that image — try another file."
                                      );
                                    }
                                  })();
                                }}
                              />
                            </label>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
              {seller.products.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-primary/10">
                    <Leaf className="size-6 text-primary" />
                  </div>
                  <p className="font-medium text-foreground">
                    Open your shop — add your first product
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Your shop stays off the marketplace until you add a listing.
                    Start with one product or upload a CSV.
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {hireFocused ? (
                      <>
                        <Button
                          onClick={() => openAdd("rental")}
                          className="gap-1.5"
                        >
                          <Plus className="size-4" />
                          Add hire listing
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() => openAdd("product")}
                          className="gap-1.5"
                        >
                          <Plus className="size-4" />
                          Add product
                        </Button>
                      </>
                    ) : (
                      <Button
                        onClick={() => openAdd("product")}
                        className="gap-1.5"
                      >
                        <Plus className="size-4" />
                        Add product
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      onClick={openBulk}
                      className="gap-1.5"
                    >
                      <Upload className="size-4" />
                      Bulk upload
                    </Button>
                  </div>
                </div>
              ) : catalogProducts.length === 0 ? (
                <p className="px-6 py-10 text-center text-sm text-muted-foreground">
                  No products in this status filter.
                </p>
              ) : (
                catalogProducts.map((product) => (
                  <div
                    key={product.id}
                    className={`flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between ${
                      (product.status ?? "pending") === "pending"
                        ? "bg-gold/10"
                        : ""
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{product.name}</span>
                        <Badge
                          className={
                            productStatusBadge(product.status ?? "pending")
                              .className
                          }
                        >
                          {
                            productStatusBadge(product.status ?? "pending")
                              .label
                          }
                        </Badge>
                        {listingsMissingDurableImage.includes(product.id) ? (
                          <Badge className="bg-amber-100 text-amber-900">
                            No marketplace photo
                          </Badge>
                        ) : null}
                        <Badge variant="outline">{product.category}</Badge>
                        <Badge
                          variant="secondary"
                          className="text-xs capitalize"
                        >
                          {listingTypeLabel(product.listingType)}
                        </Badge>
                        <Badge className="bg-emerald-100 text-emerald-800">
                          {product.ecoScore}% eco
                        </Badge>
                      </div>
                      {product.subtitle ? (
                        <p className="mt-0.5 text-sm text-primary/80">
                          {product.subtitle}
                        </p>
                      ) : null}
                      <p className="mt-1 line-clamp-1 text-sm text-muted-foreground">
                        {product.description || "No description"}
                      </p>
                      {product.status === "rejected" && product.reviewNote ? (
                        <p className="mt-1 text-xs text-destructive">
                          Review note: {product.reviewNote}
                        </p>
                      ) : null}
                      {product.autoApproved ? (
                        <p className="mt-1 text-xs text-emerald-700">
                          Auto-approved (trusted seller)
                        </p>
                      ) : null}
                      {(product.flagHits?.length ?? 0) > 0 &&
                        product.status === "pending" && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {product.flagHits!.map((hit) => (
                              <span
                                key={`${product.id}-${hit.ruleId}`}
                                className="rounded-md bg-gold/20 px-1.5 py-0.5 text-[11px] text-primary"
                              >
                                Flagged: {hit.ruleId}
                              </span>
                            ))}
                          </div>
                        )}
                      {(product.tags?.length ?? 0) > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {product.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="text-right text-sm">
                        <div className="font-semibold tabular-nums">
                          £{product.price.toFixed(2)}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {product.stock}{" "}
                          {product.listingType === "service"
                            ? "slots"
                            : product.listingType === "rental"
                              ? "units"
                              : "stock"}{" "}
                          · {product.views ?? 0} views · {product.sales ?? 0}{" "}
                          {product.listingType === "rental" ? "hires" : "sales"}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1"
                        onClick={() => openEdit(product)}
                      >
                        <Pencil className="size-3.5" />
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => {
                          if (confirm("Remove this product?")) {
                            deleteProduct(product.id);
                          }
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "analytics" && (
        <Suspense fallback={<SellerPanelFallback />}>
          <SellerAnalyticsPanel seller={seller} />
        </Suspense>
      )}

      {tab === "earnings" && (
        <Suspense fallback={<SellerPanelFallback />}>
          <SellerEarningsPanel
            seller={seller}
            onRequestPayout={requestPayout}
          />
        </Suspense>
      )}

      {tab === "profile" && (
        <div className="space-y-6">
          <Card className="overflow-hidden border-primary/20 bg-gradient-to-br from-emerald-50/70 via-cream to-background">
            <CardHeader>
              <div className="mb-1 flex items-center gap-2 text-primary">
                <Leaf className="size-4" />
                <span className="text-xs font-semibold uppercase tracking-wide">
                  Seller profile
                </span>
              </div>
              <CardTitle className="font-heading">Bio, story & impact</CardTitle>
              <CardDescription>
                Help shoppers fall in love with why you sell — not just what you
                sell.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {profileMessage && (
                <p className="mb-4 rounded-lg bg-emerald-100 px-3 py-2 text-sm text-emerald-900">
                  {profileMessage}
                </p>
              )}
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  const prevType = seller.sellerType ?? "business";
                  if (sellerType !== prevType && !confirmTypeSwitch) {
                    setConfirmTypeSwitch(true);
                    return;
                  }
                  updateSellerProfile({
                    shopName,
                    bio,
                    story,
                    sellerType,
                    tradingName:
                      sellerType === "individual" ? tradingName : undefined,
                    companyName:
                      sellerType === "business" ? companyName : undefined,
                    servicesOffered,
                    professionalBackground:
                      sellerType === "individual"
                        ? professionalBackground
                        : undefined,
                    location,
                  });
                  setConfirmTypeSwitch(false);
                  setProfileMessage(
                    sellerType !== prevType
                      ? `Switched to ${
                          sellerType === "individual"
                            ? "Individual / Self-Employed"
                            : "Business / Company"
                        }. Your listings stay as they are.`
                      : "Profile saved — your story is looking strong."
                  );
                }}
              >
                <fieldset>
                  <legend className="mb-2 text-xs font-medium text-muted-foreground">
                    Seller type
                  </legend>
                  <p className="mb-2 text-xs text-muted-foreground">
                    Switch between Individual and Business anytime. We&apos;ll
                    confirm before changing how your shop is labeled.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        {
                          value: "individual" as const,
                          label: "Individual / Self-Employed",
                        },
                        {
                          value: "business" as const,
                          label: "Business / Company",
                        },
                      ] as const
                    ).map((opt) => (
                      <label
                        key={opt.value}
                        className={`cursor-pointer rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                          sellerType === opt.value
                            ? "border-primary bg-primary/5 text-primary"
                            : "border-input bg-background hover:bg-muted/40"
                        }`}
                      >
                        <input
                          type="radio"
                          name="profileSellerType"
                          value={opt.value}
                          checked={sellerType === opt.value}
                          onChange={() => {
                            setSellerType(opt.value);
                            setConfirmTypeSwitch(false);
                          }}
                          className="sr-only"
                        />
                        <span className="font-medium">{opt.label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                {confirmTypeSwitch &&
                  sellerType !== (seller.sellerType ?? "business") && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-3 text-sm text-amber-950">
                      <p className="font-medium">
                        Confirm switch to{" "}
                        {sellerType === "individual"
                          ? "Individual / Self-Employed"
                          : "Business / Company"}
                        ?
                      </p>
                      <p className="mt-1 text-amber-950/85">
                        Your public shop label updates. Listings stay online
                        with the same approval status — only how you&apos;re
                        presented changes. Fill in the fields for your new type
                        below, then save again to confirm.
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button type="submit" size="sm">
                          Yes, switch &amp; save
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setSellerType(seller.sellerType ?? "business");
                            setConfirmTypeSwitch(false);
                          }}
                        >
                          Keep current type
                        </Button>
                      </div>
                    </div>
                  )}
                {sellerType === "individual" && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-muted-foreground">
                        Trading name
                      </label>
                      <input
                        value={tradingName}
                        onChange={(e) => setTradingName(e.target.value)}
                        placeholder="Public practice name"
                        className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-muted-foreground">
                        Services offered
                      </label>
                      <input
                        value={servicesOffered}
                        onChange={(e) => setServicesOffered(e.target.value)}
                        placeholder="e.g. Legal, Consulting, Workshops"
                        className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-muted-foreground">
                        Professional background
                      </label>
                      <textarea
                        rows={2}
                        value={professionalBackground}
                        onChange={(e) =>
                          setProfessionalBackground(e.target.value)
                        }
                        placeholder="Credentials and who you help"
                        className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                      />
                    </div>
                  </>
                )}
                {sellerType === "business" && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted-foreground">
                      Company / brand name
                    </label>
                    <input
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="Legal or brand name"
                      className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                    />
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    Shop name
                  </label>
                  <input
                    required
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                  />
                </div>
                {seller.status === "approved" && seller.slug && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-3 text-sm text-emerald-950">
                    <p className="font-medium">Public shop</p>
                    <p className="mt-0.5 text-emerald-800/80">
                      forestbuddies.com/shop/{seller.slug}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-2"
                      nativeButton={false}
                      render={<Link href={`/shop/${seller.slug}`} />}
                    >
                      View public shop
                    </Button>
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    Location
                  </label>
                  <input
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Austin, TX"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    Short bio
                  </label>
                  <textarea
                    rows={2}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="One-line mission shoppers see first"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    Your story
                  </label>
                  <textarea
                    rows={5}
                    value={story}
                    onChange={(e) => setStory(e.target.value)}
                    placeholder="Origins, materials, makers, the future you’re growing…"
                    className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                  />
                </div>
                <Button type="submit" className="gap-1.5">
                  <Leaf className="size-4" />
                  {confirmTypeSwitch &&
                  sellerType !== (seller.sellerType ?? "business")
                    ? "Confirm switch & save"
                    : "Save profile"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card id="seller-status" className="scroll-mt-20 border-border/80">
            <CardHeader>
              <div className="mb-1 flex items-center gap-2 text-primary">
                <Store className="size-4" />
                <span className="text-xs font-semibold uppercase tracking-wide">
                  Profile · Settings
                </span>
              </div>
              <CardTitle className="font-heading">
                Pause or cancel seller status
              </CardTitle>
              <CardDescription>
                Hide your shop temporarily, or leave the program and re-apply
                later. Listings are soft-hidden — never hard-deleted.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <SellerAccountControls />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="font-heading">Impact you support</CardTitle>
              <CardDescription>
                Causes your shop helps grow — update as real sales come in.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-3">
              {(seller.impact ?? []).map((row) => {
                const cause = getCause(row.causeId);
                return (
                  <div
                    key={row.causeId}
                    className="rounded-xl border border-emerald-100 bg-emerald-50/40 px-4 py-3"
                  >
                    <div className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
                      {cause?.name ?? row.causeId}
                    </div>
                    <div className="mt-1 font-heading text-2xl font-semibold tabular-nums text-emerald-950">
                      {row.unitsSupported}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {row.label ?? cause?.tagline}
                    </p>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      )}
    </SellerShell>
  );
}

export default function SellerPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-sage/20 via-cream to-cream px-4 text-sm text-muted-foreground">
          Loading seller hub…
        </div>
      }
    >
      <SellerPageInner />
    </Suspense>
  );
}

function SellerShell({
  children,
  shopName,
  hireNewCount = 0,
}: {
  children: React.ReactNode;
  shopName?: string;
  hireNewCount?: number;
}) {
  return (
    <div className="min-h-screen bg-gradient-to-b from-sage/20 via-cream to-cream">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-cream/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 py-3 sm:gap-4 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground sm:size-9">
              <Store className="size-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <div className="font-heading text-sm font-semibold text-primary sm:text-base">
                  Forest Buddies® Seller Hub
                </div>
                {hireNewCount > 0 ? (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-amber-900">
                    {hireNewCount} new
                  </span>
                ) : null}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {shopName ?? "Sales, analytics & earnings"}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Button
              nativeButton={false}
              render={<Link href="/" />}
              variant="ghost"
              size="sm"
              className="hidden px-2 sm:inline-flex sm:px-3"
            >
              Home
            </Button>
            <Button
              nativeButton={false}
              render={<Link href="/dashboard" />}
              variant="outline"
              size="sm"
              className="gap-1 px-2 sm:px-3"
            >
              <ArrowLeft className="size-3.5" />
              <span className="hidden sm:inline">Dashboard</span>
            </Button>
            <Button
              nativeButton={false}
              render={<Link href="/marketplace" />}
              variant="ghost"
              size="sm"
              className="px-2 sm:px-3"
            >
              <span className="sm:hidden">Shop</span>
              <span className="hidden sm:inline">Marketplace</span>
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-3 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}

