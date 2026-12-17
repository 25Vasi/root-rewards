"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Archive,
  Check,
  DollarSign,
  Flag,
  HeartHandshake,
  Leaf,
  EyeOff,
  MessageCircleHeart,
  Package,
  Pencil,
  Plus,
  Shield,
  ShoppingBag,
  Star,
  Store,
  Trash2,
  TreePine,
  TrendingUp,
  Users,
  X,
  XCircle,
} from "lucide-react";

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
import { useModeration } from "@/contexts/moderation-context";
import { useSeller } from "@/contexts/seller-context";
import { AdminCausesPanel } from "@/components/admin/admin-causes-panel";
import { AdminFirestoreOpsBanner } from "@/components/admin/admin-firestore-ops-banner";
import { AdminMembersPanel } from "@/components/admin/admin-members-panel";
import { AdminOrdersPanel } from "@/components/admin/admin-orders-panel";
import { AdminOverviewPanel } from "@/components/admin/admin-overview-panel";
import { AdminReportsPanel } from "@/components/admin/admin-reports-panel";
import { AdminSellersPanel } from "@/components/admin/admin-sellers-panel";
import { useAdminPendingQueue } from "@/components/admin/use-admin-pending-queue";
import { isAdminUser } from "@/lib/admin";
import {
  parseAdminSellersView,
  type AdminSellersView,
} from "@/lib/admin-seller-shops";
import {
  type AdminCatalogProduct,
  deleteAdminCatalogProduct,
  listAdminCatalogProducts,
  saveAdminCatalogProduct,
} from "@/lib/admin-catalog-products";
import { commerceTypeLabel } from "@/lib/commerce-type";
import { isFirebaseClientConfigured } from "@/lib/firebase/config";
import {
  adminListingKindFromProduct,
  adminListingKindLabel,
  categoriesForListingType,
  DEFAULT_BOOKING_NOTE,
  defaultCategoryFor,
  listingAndCommerceFromKind,
  listingTypeLabel,
} from "@/lib/listing-categories";
import {
  deleteFeedback,
  feedbackStats,
  loadFeedback,
  setFeedbackStatus,
  subscribeFeedback,
} from "@/lib/feedback-storage";
import { TRUST_CONFIG, REPORT_FLAG_THRESHOLD } from "@/lib/moderation";
import {
  deleteReview,
  formatReviewDate,
  loadAllReviews,
  reviewStats,
  setReviewStatus,
  subscribeReviews,
} from "@/lib/review-storage";
import type { FeedbackItem, FeedbackStatus } from "@/types/feedback";
import { FEEDBACK_CATEGORY_LABELS } from "@/types/feedback";
import type {
  AdminListingKind,
  CommerceType,
  ListingType,
  ProviderType,
} from "@/types";
import { REPORT_REASON_LABELS } from "@/types/moderation";
import type { ProductReviewRecord, ReviewStatus } from "@/types/reviews";

type AdminTab =
  | "overview"
  | "reports"
  | "members"
  | "causes"
  | "products"
  | "sellers"
  | "moderation"
  | "reviews"
  | "feedback"
  | "orders"
  | "users"
  | "trees";
type OrderStatus = "Processing" | "Shipped" | "Delivered" | "Cancelled";

interface AdminOrder {
  id: string;
  customer: string;
  total: number;
  status: OrderStatus;
  date: string;
  items: number;
  trees: number;
}

interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: "customer" | "affiliate" | "admin";
  joined: string;
  orders: number;
  treesPlanted: number;
}

const CATEGORIES = [
  "Accessories",
  "Kitchen",
  "Home",
  "Apparel",
  "Beauty",
  "Stationery",
  "Camping",
];

const INITIAL_ORDERS: AdminOrder[] = [];
const INITIAL_USERS: AdminUser[] = [
  {
    id: "u1",
    name: "Maya Chen",
    email: "maya@eco.co",
    role: "affiliate",
    joined: "Mar 2026",
    orders: 12,
    treesPlanted: 28,
  },
  {
    id: "u2",
    name: "Jake Rivera",
    email: "jake@green.io",
    role: "customer",
    joined: "Apr 2026",
    orders: 5,
    treesPlanted: 8,
  },
  {
    id: "u3",
    name: "Luna Park",
    email: "luna@root.app",
    role: "affiliate",
    joined: "Jan 2026",
    orders: 21,
    treesPlanted: 64,
  },
  {
    id: "u4",
    name: "Sam Okonkwo",
    email: "sam@earth.org",
    role: "customer",
    joined: "May 2026",
    orders: 3,
    treesPlanted: 4,
  },
  {
    id: "u5",
    name: "Ada Forest",
    email: "ada@forest.co",
    role: "customer",
    joined: "Feb 2026",
    orders: 9,
    treesPlanted: 17,
  },
];

const emptyProductForm = {
  name: "",
  category: "Kitchen",
  price: "",
  ecoScore: "90",
  stock: "50",
  description: "",
  listingKind: "product_first_party" as AdminListingKind,
  listingType: "product" as ListingType,
  commerceType: "first_party" as CommerceType,
  amazonAffiliateUrl: "",
  imageUrl: "",
  availabilityNote: "",
  sellerId: "",
  vehicleMake: "",
  vehicleModel: "",
  vehicleYear: "",
  oemNote: "",
  providerType: "company" as ProviderType,
  providerName: "",
  areaServed: "",
  duration: "",
  hirePeriod: "",
  priceNote: "",
  bookingUrl: "",
  bookingNote: DEFAULT_BOOKING_NOTE,
  contactEmail: "",
  depositAmount: "",
  whatsIncluded: "",
  whatsNotIncluded: "",
};

function flagSeverityClass(severity: string) {
  switch (severity) {
    case "block":
    case "high":
      return "bg-destructive/10 text-destructive";
    case "warn":
      return "bg-gold/25 text-primary";
    default:
      return "bg-muted text-muted-foreground";
  }
}

export default function AdminDashboard() {
  const { user, loading } = useAuth();
  const {
    allSellers,
    refreshSellers,
  } = useSeller();
  const {
    openFlags,
    openReports,
    resolveFlag,
    setReportStatus,
    refresh: refreshModeration,
  } = useModeration();
  const router = useRouter();

  const [tab, setTab] = useState<AdminTab>("overview");
  const [sellersPanelKey, setSellersPanelKey] = useState(0);
  const [sellersShopUid, setSellersShopUid] = useState<string | null>(null);
  const [sellersView, setSellersView] = useState<AdminSellersView>("shops");
  const [products, setProducts] = useState<AdminCatalogProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productSaveError, setProductSaveError] = useState<string | null>(null);
  const [productSaveSuccess, setProductSaveSuccess] = useState<string | null>(
    null
  );
  const [productSaving, setProductSaving] = useState(false);
  const [orders] = useState<AdminOrder[]>(INITIAL_ORDERS);
  const [users] = useState<AdminUser[]>(INITIAL_USERS);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyProductForm);
  const productFormRef = useRef<HTMLDivElement>(null);
  const [productQuery, setProductQuery] = useState("");
  const [listingTypeFilter, setListingTypeFilter] = useState<
    "All" | ListingType
  >("All");
  const [feedbackItems, setFeedbackItems] = useState<FeedbackItem[]>([]);
  const [feedbackFilter, setFeedbackFilter] = useState<
    "All" | FeedbackStatus
  >("new");
  const [reviewItems, setReviewItems] = useState<ProductReviewRecord[]>([]);
  const [reviewFilter, setReviewFilter] = useState<"All" | ReviewStatus>(
    "pending"
  );

  const isAdmin = isAdminUser(user?.email);
  const pending = useAdminPendingQueue(isAdmin);
  const sellersPendingCount = pending.ready ? pending.summary.total : 0;

  async function refreshCatalogProducts() {
    setProductsLoading(true);
    try {
      const rows = await listAdminCatalogProducts();
      setProducts(rows);
    } catch (err) {
      console.error("[admin] catalog refresh failed", err);
      setProductSaveError(
        err instanceof Error
          ? err.message
          : "Could not load products from Firestore."
      );
    } finally {
      setProductsLoading(false);
    }
  }

  useEffect(() => {
    if (isAdmin) {
      refreshSellers();
      refreshModeration();
      setFeedbackItems(loadFeedback());
      setReviewItems(loadAllReviews());
      void refreshCatalogProducts();
    }
  }, [isAdmin, refreshSellers, refreshModeration]);

  // Admin review emails link to /admin?tab=sellers&shop={applicationId};
  // Overview deep links add &view=shops|listings. Sales and search use ?tab=.
  useEffect(() => {
    if (!isAdmin) return;
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (tab === "sellers") {
      setSellersShopUid(params.get("shop")?.trim() || null);
      setSellersView(parseAdminSellersView(params.get("view")) ?? "shops");
      setSellersPanelKey((k) => k + 1);
      setTab("sellers");
      return;
    }
    if (
      tab === "orders" ||
      tab === "users" ||
      tab === "members" ||
      tab === "reports" ||
      tab === "causes"
    ) {
      setTab(tab);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    return subscribeFeedback(() => setFeedbackItems(loadFeedback()));
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    return subscribeReviews(() => setReviewItems(loadAllReviews()));
  }, [isAdmin]);

  useEffect(() => {
    if (!loading && !isAdmin) {
      router.push("/");
    }
  }, [loading, isAdmin, router]);

  const stats = useMemo(() => {
    const totalSales = orders
      .filter((o) => o.status !== "Cancelled")
      .reduce((sum, o) => sum + o.total, 0);
    const treesFromOrders = orders.reduce((sum, o) => sum + o.trees, 0);
    const treesFromUsers = users.reduce((sum, u) => sum + u.treesPlanted, 0);
    const treesPlanted = treesFromOrders + treesFromUsers;
    const activeUsers = users.length;
    const openOrders = orders.filter(
      (o) => o.status === "Processing" || o.status === "Shipped"
    ).length;
    const avgOrderValue =
      orders.filter((o) => o.status !== "Cancelled").length > 0
        ? totalSales /
          orders.filter((o) => o.status !== "Cancelled").length
        : 0;
    const lowStock = products.filter(
      (p) =>
        (p.listingType ?? "product") === "product" &&
        p.commerceType !== "affiliate" &&
        p.stock != null &&
        p.stock < 60
    ).length;
    const co2OffsetKg = treesPlanted * 22;

    return {
      totalSales,
      treesPlanted,
      treesThisMonth: treesFromOrders,
      activeUsers,
      openOrders,
      avgOrderValue,
      lowStock,
      co2OffsetKg,
      affiliates: users.filter((u) => u.role === "affiliate").length,
    };
  }, [orders, products, users]);

  const directoryUsers = useMemo(
    () => users.map((row) => ({ id: row.id, email: row.email, name: row.name })),
    [users]
  );

  const filteredProducts = products.filter((p) => {
    const q = productQuery.toLowerCase();
    const matchesQuery =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      listingTypeLabel(p.listingType).toLowerCase().includes(q) ||
      (p.providerName?.toLowerCase().includes(q) ?? false);
    const matchesType =
      listingTypeFilter === "All" ||
      (p.listingType ?? "product") === listingTypeFilter;
    return matchesQuery && matchesType;
  });

  function openAddForm() {
    setEditingId(null);
    setProductSaveError(null);
    setProductSaveSuccess(null);
    setForm(emptyProductForm);
    setFormOpen(true);
  }

  function openEditForm(product: AdminCatalogProduct) {
    setEditingId(product.id);
    setProductSaveError(null);
    setProductSaveSuccess(null);
    const listingKind = adminListingKindFromProduct(product);
    const { listingType, commerceType } =
      listingAndCommerceFromKind(listingKind);
    setForm({
      name: product.name,
      category: product.category,
      price: String(product.price),
      ecoScore: String(product.sustainabilityScore),
      stock: product.stock == null ? "" : String(product.stock),
      description: product.description,
      listingKind,
      listingType,
      commerceType,
      amazonAffiliateUrl: product.amazonAffiliateUrl ?? "",
      imageUrl:
        product.imageUrl === "/eco-cards.svg" ||
        product.imageUrl === "/eco-tote.svg" ||
        product.imageUrl === "/eco-tent.svg"
          ? ""
          : (product.imageUrl ?? ""),
      availabilityNote:
        product.areaServed ?? product.availabilityNote ?? "",
      sellerId: product.sellerId ?? product.sellerUid ?? "",
      vehicleMake: product.vehicleMake ?? "",
      vehicleModel: product.vehicleModel ?? "",
      vehicleYear: product.vehicleYear ?? "",
      oemNote: product.oemNote ?? "",
      providerType: product.providerType ?? "company",
      providerName: product.providerName ?? "",
      areaServed: product.areaServed ?? product.availabilityNote ?? "",
      duration: product.duration ?? "",
      hirePeriod: product.hirePeriod ?? "",
      priceNote: product.priceNote ?? "",
      bookingUrl: product.bookingUrl ?? "",
      bookingNote: product.bookingNote ?? DEFAULT_BOOKING_NOTE,
      contactEmail: product.contactEmail ?? "",
      depositAmount:
        product.depositAmount != null ? String(product.depositAmount) : "",
      whatsIncluded: product.whatsIncluded ?? "",
      whatsNotIncluded: product.whatsNotIncluded ?? "",
    });
    setFormOpen(true);
    // Open form and bring it into view so Edit feels immediate.
    requestAnimationFrame(() => {
      productFormRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }

  async function saveProduct(e: React.FormEvent) {
    e.preventDefault();
    setProductSaveError(null);
    setProductSaveSuccess(null);
    setProductSaving(true);
    try {
      const existing = editingId
        ? products.find((p) => p.id === editingId)
        : undefined;
      const ecoParsed = Number(form.ecoScore);
      const ecoScore =
        form.ecoScore.trim() === "" || !Number.isFinite(ecoParsed)
          ? 90
          : Math.min(100, Math.max(0, ecoParsed));

      const { listingType, commerceType } = listingAndCommerceFromKind(
        form.listingKind
      );
      const isBookable =
        listingType === "service" || listingType === "rental";
      const depositParsed = Number(form.depositAmount);
      const areaServed =
        form.areaServed.trim() || form.availabilityNote.trim();

      const result = await saveAdminCatalogProduct(
        {
          id: editingId ?? undefined,
          name: form.name.trim(),
          category: form.category.trim() || defaultCategoryFor(listingType),
          price: Number(form.price) || 0,
          ecoScore,
          stock:
            listingType !== "product" || commerceType === "affiliate"
              ? null
              : Math.max(0, Number(form.stock) || 0),
          description: form.description.trim(),
          listingType,
          commerceType,
          amazonAffiliateUrl:
            listingType === "product" && commerceType === "affiliate"
              ? form.amazonAffiliateUrl.trim()
              : "",
          imageUrl: form.imageUrl.trim(),
          availabilityNote: areaServed,
          areaServed: isBookable ? areaServed : undefined,
          sellerId:
            listingType === "product" && commerceType === "first_party"
              ? form.sellerId.trim()
              : undefined,
          vehicleMake:
            listingType === "product" && commerceType === "first_party"
              ? form.vehicleMake.trim()
              : undefined,
          vehicleModel:
            listingType === "product" && commerceType === "first_party"
              ? form.vehicleModel.trim()
              : undefined,
          vehicleYear:
            listingType === "product" && commerceType === "first_party"
              ? form.vehicleYear.trim()
              : undefined,
          oemNote:
            listingType === "product" && commerceType === "first_party"
              ? form.oemNote.trim()
              : undefined,
          providerType: isBookable ? form.providerType : undefined,
          providerName: isBookable ? form.providerName.trim() : undefined,
          duration:
            listingType === "service" ? form.duration.trim() : undefined,
          hirePeriod:
            listingType === "rental" ? form.hirePeriod.trim() : undefined,
          priceNote: isBookable ? form.priceNote.trim() : undefined,
          bookingUrl: isBookable ? form.bookingUrl.trim() : undefined,
          bookingNote: isBookable
            ? form.bookingNote.trim() || DEFAULT_BOOKING_NOTE
            : undefined,
          contactEmail: isBookable ? form.contactEmail.trim() : undefined,
          depositAmount:
            listingType === "rental" &&
            form.depositAmount.trim() !== "" &&
            Number.isFinite(depositParsed)
              ? Math.max(0, depositParsed)
              : null,
          whatsIncluded: isBookable ? form.whatsIncluded.trim() : undefined,
          whatsNotIncluded: isBookable
            ? form.whatsNotIncluded.trim()
            : undefined,
        },
        {
          adminEmail: user?.email,
          existingCreatedAt: existing?.createdAt,
        }
      );
      // Reload full Firestore catalog (affiliate + first-party + service + rental).
      setProducts((prev) => {
        const without = prev.filter((p) => p.id !== result.product.id);
        return [result.product, ...without];
      });
      await refreshCatalogProducts();
      if (result.persist !== "firestore" && isFirebaseClientConfigured()) {
        throw new Error(
          "Save did not confirm Firestore write. Check the console and try again."
        );
      }
      const shopHint =
        result.product.listingType === "service" ||
        result.product.listingType === "rental"
          ? " Saved to Firestore products — shows on Marketplace Services / Rentals."
          : result.product.commerceType === "affiliate"
            ? " Saved to Firestore products — Shop Amazon on Marketplace."
            : " Saved to Firestore products — Add to cart on Marketplace.";
      const base = editingId
        ? `Updated “${result.product.name}”.`
        : `Created “${result.product.name}”.`;
      setProductSaveSuccess(
        result.persist === "firestore"
          ? `${base}${shopHint}`
          : result.warning
            ? `${base} ${result.warning}`
            : base
      );
      setFormOpen(false);
      setEditingId(null);
      setForm(emptyProductForm);
    } catch (err) {
      setProductSaveError(
        err instanceof Error ? err.message : "Could not save product."
      );
    } finally {
      setProductSaving(false);
    }
  }

  async function deleteProduct(id: string) {
    if (!confirm("Delete this product? It will leave the live marketplace.")) {
      return;
    }
    try {
      await deleteAdminCatalogProduct(id, { adminEmail: user?.email });
      await refreshCatalogProducts();
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not delete product.");
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cream text-muted-foreground">
        Loading admin panel…
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-cream px-4 text-center">
        <h1 className="font-heading text-2xl font-semibold text-destructive">
          Access Denied
        </h1>
        <p className="text-muted-foreground">
          You do not have permission to view this page.
        </p>
        <Button nativeButton={false} render={<Link href="/" />} variant="outline">
          Back to home
        </Button>
      </div>
    );
  }

  const fbStats = feedbackStats(feedbackItems);
  const filteredFeedback = feedbackItems.filter(
    (item) => feedbackFilter === "All" || item.status === feedbackFilter
  );
  const rvStats = reviewStats(reviewItems);
  const filteredReviews = reviewItems.filter(
    (item) => reviewFilter === "All" || item.status === reviewFilter
  );

  const primaryTabs: {
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: "overview", label: "Overview", icon: TrendingUp },
    { id: "reports", label: "Reports", icon: Flag },
    { id: "members", label: "Members", icon: HeartHandshake },
    { id: "causes", label: "Causes", icon: TreePine },
  ];

  const moreTabs: {
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: "products", label: "Products", icon: ShoppingBag },
    { id: "sellers", label: "Sellers", icon: Store },
    { id: "moderation", label: "Moderation", icon: Shield },
    { id: "reviews", label: "Reviews", icon: Star },
    { id: "feedback", label: "Feedback", icon: MessageCircleHeart },
    { id: "orders", label: "Orders", icon: Package },
    { id: "users", label: "Users", icon: Users },
    { id: "trees", label: "Trees", icon: TreePine },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-b from-sage/20 via-cream to-cream">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-cream/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-3 sm:gap-4 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground sm:size-10">
              <Leaf className="size-4 sm:size-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-heading truncate text-lg font-semibold text-primary sm:text-2xl">
                Admin Dashboard
              </h1>
              <p className="hidden text-xs text-muted-foreground sm:block sm:text-sm">
                Forest Buddies® operations
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Badge className="hidden max-w-[12rem] truncate bg-emerald-100 text-emerald-800 sm:inline-flex">
              {user?.email}
            </Badge>
            <Button
              nativeButton={false}
              render={<Link href="/" />}
              variant="outline"
              size="sm"
              className="gap-1"
            >
              <ArrowLeft className="size-3.5" />
              <span className="hidden sm:inline">Site</span>
            </Button>
          </div>
        </div>

        <nav className="scrollbar-none mx-auto flex max-w-7xl gap-1 overflow-x-auto px-3 pb-3 sm:px-6">
          {primaryTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors sm:px-3 ${
                tab === item.id
                  ? "bg-primary text-primary-foreground"
                  : "text-foreground/70 hover:bg-muted hover:text-primary"
              }`}
            >
              <item.icon className="size-4" />
              <span className="max-sm:text-xs">{item.label}</span>
              {item.id === "reports" && openReports.length > 0 ? (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                    tab === item.id
                      ? "bg-cream/20 text-cream"
                      : "bg-amber-100 text-amber-950"
                  }`}
                >
                  {openReports.length}
                </span>
              ) : null}
            </button>
          ))}
          <span
            className="mx-1 hidden h-8 w-px shrink-0 self-center bg-border sm:block"
            aria-hidden
          />
          {moreTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === "sellers") setSellersView("shops");
                setTab(item.id);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors sm:px-3 ${
                tab === item.id
                  ? "bg-primary/90 text-primary-foreground"
                  : "text-foreground/55 hover:bg-muted hover:text-primary"
              }`}
            >
              <item.icon className="size-4" />
              <span className="max-sm:text-xs">{item.label}</span>
              {item.id === "sellers" && sellersPendingCount > 0 ? (
                <span
                  aria-label={`${sellersPendingCount} waiting for approval`}
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                    tab === item.id
                      ? "bg-cream/20 text-cream"
                      : "bg-amber-100 text-amber-950"
                  }`}
                >
                  {sellersPendingCount}
                </span>
              ) : null}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-7xl px-3 py-6 sm:px-6 sm:py-8">
        <AdminFirestoreOpsBanner />
        {tab === "overview" && (
          <AdminOverviewPanel
            pending={pending}
            directoryUsers={directoryUsers}
            onNavigate={(t, shopUid, view) => {
              if (t === "sellers") {
                setSellersShopUid(shopUid ?? null);
                setSellersView(view ?? "shops");
                setSellersPanelKey((k) => k + 1);
              }
              setTab(t);
            }}
          />
        )}

        {tab === "reports" && <AdminReportsPanel />}

        {tab === "members" && <AdminMembersPanel />}

        {tab === "causes" && <AdminCausesPanel />}

        {tab === "products" && (
          <div className="space-y-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="font-heading text-2xl font-semibold text-primary">
                  Product management
                </h2>
                <p className="mt-1 text-muted-foreground">
                  {isFirebaseClientConfigured()
                    ? "All listing types (Amazon, first-party, service, rental) save to the same Firestore products collection and reload together."
                    : "Firebase is not configured — listings save on this device only until NEXT_PUBLIC_FIREBASE_* is set."}
                </p>
              </div>
              <Button onClick={openAddForm} className="gap-1.5">
                <Plus className="size-4" />
                Add product
              </Button>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <input
                type="text"
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                placeholder="Search listings…"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring sm:max-w-sm"
              />
              <select
                value={listingTypeFilter}
                onChange={(e) =>
                  setListingTypeFilter(e.target.value as "All" | ListingType)
                }
                className="rounded-lg border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="All">All types</option>
                <option value="product">Product</option>
                <option value="service">Service</option>
                <option value="rental">Rental</option>
              </select>
              <span className="text-sm text-muted-foreground">
                {productsLoading
                  ? "Loading…"
                  : `${filteredProducts.length} listing${filteredProducts.length === 1 ? "" : "s"}`}
              </span>
            </div>

            {productSaveSuccess && (
              <div
                role="status"
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950"
              >
                <div className="flex items-start justify-between gap-3">
                  <p>{productSaveSuccess}</p>
                  <button
                    type="button"
                    className="shrink-0 text-emerald-800/70 underline-offset-2 hover:underline"
                    onClick={() => setProductSaveSuccess(null)}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {formOpen && (
              <div
                ref={productFormRef}
                id="admin-product-form"
                className="scroll-mt-24"
              >
              <Card className="border-primary/20">
                <CardHeader className="flex flex-row items-center justify-between">
                  <div>
                    <CardTitle className="font-heading">
                      {editingId ? "Edit product" : "Add product"}
                    </CardTitle>
                    <CardDescription>
                      Saves to the live marketplace catalog.
                    </CardDescription>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setFormOpen(false)}
                  >
                    <X className="size-4" />
                  </Button>
                </CardHeader>
                <CardContent>
                  <form
                    onSubmit={saveProduct}
                    className="grid gap-4 sm:grid-cols-2"
                  >
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-muted-foreground">
                        Listing type
                      </label>
                      <select
                        value={form.listingKind}
                        onChange={(e) => {
                          const listingKind = e.target
                            .value as AdminListingKind;
                          const { listingType, commerceType } =
                            listingAndCommerceFromKind(listingKind);
                          setForm((f) => ({
                            ...f,
                            listingKind,
                            listingType,
                            commerceType,
                            category: defaultCategoryFor(listingType),
                            amazonAffiliateUrl:
                              listingKind === "product_affiliate_amazon"
                                ? f.amazonAffiliateUrl
                                : "",
                            bookingNote:
                              listingKind === "service" ||
                              listingKind === "rental"
                                ? f.bookingNote || DEFAULT_BOOKING_NOTE
                                : f.bookingNote,
                          }));
                        }}
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                      >
                        {(
                          [
                            "product_first_party",
                            "product_affiliate_amazon",
                            "service",
                            "rental",
                          ] as AdminListingKind[]
                        ).map((kind) => (
                          <option key={kind} value={kind}>
                            {adminListingKindLabel(kind)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-muted-foreground">
                        Name
                      </label>
                      <input
                        required
                        value={form.name}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, name: e.target.value }))
                        }
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                      />
                    </div>
                    {form.listingKind === "product_affiliate_amazon" && (
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-xs font-medium text-muted-foreground">
                          Amazon affiliate URL
                        </label>
                        <input
                          required
                          type="text"
                          inputMode="url"
                          autoComplete="off"
                          value={form.amazonAffiliateUrl}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              amazonAffiliateUrl: e.target.value,
                            }))
                          }
                          placeholder="https://www.amazon.co.uk/dp/…?tag=forestbuddies-21 or amzn.to/…"
                          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                        />
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          Required. Full amazon.com / amazon.co.uk links or
                          amzn.to short links. Existing tag= values are kept. If
                          missing: amazon.co.uk → forestbuddies-21, amazon.com →
                          forestbuddies-20. Image URL is optional.
                        </p>
                      </div>
                    )}
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-muted-foreground">
                        Image URL{" "}
                        <span className="font-normal">(optional)</span>
                      </label>
                      <input
                        type="text"
                        inputMode="url"
                        autoComplete="off"
                        value={form.imageUrl}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, imageUrl: e.target.value }))
                        }
                        placeholder="https://… (leave blank for a default image)"
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-muted-foreground">
                        Category
                      </label>
                      <input
                        list="admin-product-categories"
                        value={form.category}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, category: e.target.value }))
                        }
                        placeholder="Category or custom"
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                      />
                      <datalist id="admin-product-categories">
                        {categoriesForListingType(form.listingType).map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-muted-foreground">
                        Price (£)
                      </label>
                      <input
                        required
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.price}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, price: e.target.value }))
                        }
                        placeholder="45"
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                      />
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Number only — use Price note for “per visit / per hour”.
                      </p>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-muted-foreground">
                        Eco score{" "}
                        <span className="font-normal">(optional, default 90)</span>
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={form.ecoScore}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, ecoScore: e.target.value }))
                        }
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-muted-foreground">
                        Stock
                      </label>
                      {form.listingKind !== "product_first_party" ? (
                        <p className="rounded-lg border border-dashed border-border bg-muted/40 px-3 py-2.5 text-sm text-muted-foreground">
                          {form.listingKind === "service"
                            ? "N/A — services are bookable, not stocked"
                            : form.listingKind === "rental"
                              ? "N/A — manage hire via booking notes"
                              : "N/A — Amazon fulfils affiliate listings"}
                        </p>
                      ) : (
                        <input
                          type="number"
                          min="0"
                          value={form.stock}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, stock: e.target.value }))
                          }
                          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                        />
                      )}
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-muted-foreground">
                        Description
                      </label>
                      <textarea
                        rows={2}
                        value={form.description}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            description: e.target.value,
                          }))
                        }
                        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                      />
                    </div>
                    {(form.listingKind === "service" ||
                      form.listingKind === "rental") && (
                      <>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            Provider type
                          </label>
                          <select
                            required
                            value={form.providerType}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                providerType: e.target.value as ProviderType,
                              }))
                            }
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                          >
                            <option value="company">Company</option>
                            <option value="self_employed">Self-employed</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            Provider name
                          </label>
                          <input
                            required
                            type="text"
                            value={form.providerName}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                providerName: e.target.value,
                              }))
                            }
                            placeholder={
                              form.providerType === "self_employed"
                                ? "Person name"
                                : "Company name"
                            }
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            Area served
                          </label>
                          <input
                            type="text"
                            value={form.areaServed}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                areaServed: e.target.value,
                                availabilityNote: e.target.value,
                              }))
                            }
                            placeholder='e.g. "Ilford / Redbridge" or "UK-wide online"'
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                          />
                        </div>
                        {form.listingKind === "service" ? (
                          <div>
                            <label className="mb-1 block text-xs font-medium text-muted-foreground">
                              Duration
                            </label>
                            <input
                              type="text"
                              value={form.duration}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  duration: e.target.value,
                                }))
                              }
                              placeholder='e.g. "2 hours"'
                              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                            />
                          </div>
                        ) : (
                          <div>
                            <label className="mb-1 block text-xs font-medium text-muted-foreground">
                              Hire period
                            </label>
                            <input
                              type="text"
                              value={form.hirePeriod}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  hirePeriod: e.target.value,
                                }))
                              }
                              placeholder='e.g. "weekend" / "per day"'
                              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                            />
                          </div>
                        )}
                        <div>
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            Price note
                          </label>
                          <input
                            type="text"
                            value={form.priceNote}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                priceNote: e.target.value,
                              }))
                            }
                            placeholder='e.g. "per visit" / "per hour" / "per weekend"'
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                          />
                        </div>
                        {form.listingKind === "rental" && (
                          <div>
                            <label className="mb-1 block text-xs font-medium text-muted-foreground">
                              Deposit (£){" "}
                              <span className="font-normal">(optional)</span>
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={form.depositAmount}
                              onChange={(e) =>
                                setForm((f) => ({
                                  ...f,
                                  depositAmount: e.target.value,
                                }))
                              }
                              placeholder="0"
                              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                            />
                          </div>
                        )}
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            Booking URL{" "}
                            <span className="font-normal">
                              (optional Calendly / Google Calendar)
                            </span>
                          </label>
                          <input
                            type="url"
                            value={form.bookingUrl}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                bookingUrl: e.target.value,
                              }))
                            }
                            placeholder="https://calendly.com/…"
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                          />
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            Optional. Must be http:// or https://. Shown as
                            “Request a time” on the listing.
                          </p>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            Booking note
                          </label>
                          <input
                            type="text"
                            value={form.bookingNote}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                bookingNote: e.target.value,
                              }))
                            }
                            placeholder={DEFAULT_BOOKING_NOTE}
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                          />
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            Defaults to “{DEFAULT_BOOKING_NOTE}”
                          </p>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            Contact email{" "}
                            <span className="font-normal">(optional)</span>
                          </label>
                          <input
                            type="email"
                            value={form.contactEmail}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                contactEmail: e.target.value,
                              }))
                            }
                            placeholder="bookings@example.com"
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            What&apos;s included
                          </label>
                          <textarea
                            rows={2}
                            value={form.whatsIncluded}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                whatsIncluded: e.target.value,
                              }))
                            }
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            What&apos;s not included
                          </label>
                          <textarea
                            rows={2}
                            value={form.whatsNotIncluded}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                whatsNotIncluded: e.target.value,
                              }))
                            }
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                          />
                        </div>
                      </>
                    )}
                    {form.listingKind === "product_first_party" && (
                      <>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            Seller ID{" "}
                            <span className="font-normal">
                              (optional Firebase uid)
                            </span>
                          </label>
                          <input
                            type="text"
                            value={form.sellerId}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                sellerId: e.target.value,
                              }))
                            }
                            placeholder="seller uid for earnings attribution"
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            Vehicle make{" "}
                            <span className="font-normal">(optional)</span>
                          </label>
                          <input
                            type="text"
                            value={form.vehicleMake}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                vehicleMake: e.target.value,
                              }))
                            }
                            placeholder="e.g. Toyota"
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            Vehicle model{" "}
                            <span className="font-normal">(optional)</span>
                          </label>
                          <input
                            type="text"
                            value={form.vehicleModel}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                vehicleModel: e.target.value,
                              }))
                            }
                            placeholder="e.g. Corolla"
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            Year{" "}
                            <span className="font-normal">(optional)</span>
                          </label>
                          <input
                            type="text"
                            value={form.vehicleYear}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                vehicleYear: e.target.value,
                              }))
                            }
                            placeholder="e.g. 2015–2019"
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-muted-foreground">
                            OEM / part note{" "}
                            <span className="font-normal">(optional)</span>
                          </label>
                          <input
                            type="text"
                            value={form.oemNote}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                oemNote: e.target.value,
                              }))
                            }
                            placeholder="OEM number or cross-ref"
                            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                          />
                        </div>
                      </>
                    )}
                    {productSaveError && (
                      <p className="sm:col-span-2 text-sm text-destructive">
                        {productSaveError}
                      </p>
                    )}
                    <div className="flex gap-2 sm:col-span-2">
                      <Button type="submit" disabled={productSaving}>
                        {productSaving
                          ? "Saving…"
                          : editingId
                            ? "Save changes"
                            : "Create product"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setFormOpen(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
              </div>
            )}

            <Card>
              <CardContent className="divide-y p-0">
                {filteredProducts.map((product) => (
                  <div
                    key={product.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => openEditForm(product)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openEditForm(product);
                      }
                    }}
                    className="flex cursor-pointer flex-col gap-3 px-5 py-4 transition-colors hover:bg-muted/40 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{product.name}</span>
                        <Badge variant="outline">{product.category}</Badge>
                        <Badge
                          className={
                            product.listingType === "service"
                              ? "bg-sky-100 text-sky-900"
                              : product.listingType === "rental"
                                ? "bg-emerald-100 text-emerald-900"
                                : product.commerceType === "affiliate"
                                  ? "bg-emerald-100 text-emerald-900"
                                  : "bg-secondary text-secondary-foreground"
                          }
                        >
                          {product.listingType === "service" ||
                          product.listingType === "rental"
                            ? listingTypeLabel(product.listingType)
                            : commerceTypeLabel(product.commerceType)}
                        </Badge>
                        {(product.listingType === "service" ||
                          product.listingType === "rental") &&
                          product.providerName && (
                            <Badge variant="outline" className="font-normal">
                              {product.providerType === "self_employed"
                                ? "Self-employed"
                                : "Company"}{" "}
                              · {product.providerName}
                            </Badge>
                          )}
                        {product.listingType === "product" &&
                          product.commerceType !== "affiliate" &&
                          product.stock != null &&
                          product.stock < 60 && (
                            <Badge className="bg-gold/25 text-primary">
                              Low stock
                            </Badge>
                          )}
                      </div>
                      <p className="mt-1 line-clamp-1 text-sm text-muted-foreground">
                        {product.description}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4">
                      <div className="text-right text-sm">
                        <div className="font-semibold tabular-nums">
                          £{product.price}
                          {product.listingType === "rental" ? (
                            <span className="text-xs font-normal text-muted-foreground">
                              /day
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-emerald-700">
                          {product.sustainabilityScore}% eco ·{" "}
                          {product.listingType === "service"
                            ? "Service"
                            : product.listingType === "rental"
                              ? "Rental"
                              : product.commerceType === "affiliate"
                                ? "Stock N/A"
                                : `${product.stock ?? 0} in stock`}
                        </div>
                      </div>
                      <div
                        className="flex gap-1"
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openEditForm(product)}
                          className="gap-1"
                        >
                          <Pencil className="size-3.5" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => deleteProduct(product.id)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
                {filteredProducts.length === 0 && (
                  <p className="px-5 py-10 text-center text-sm text-muted-foreground">
                    {productsLoading
                      ? "Loading products…"
                      : productQuery
                        ? "No products match your search."
                        : "No saved products yet — add an Amazon affiliate or first-party item."}
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {tab === "sellers" && (
          <AdminSellersPanel
            key={sellersPanelKey}
            initialSubView={sellersView}
            initialShopUid={sellersShopUid}
          />
        )}

        {tab === "moderation" && (
          <div className="space-y-8">
            <div>
              <h2 className="font-heading text-2xl font-semibold text-primary">
                Moderation queue
              </h2>
              <p className="mt-1 text-muted-foreground">
                Rule flags, user reports, and trusted-seller automation.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard
                icon={Flag}
                label="Open flags"
                value={String(openFlags.length)}
                hint="Rule + report escalations"
                accent
              />
              <StatCard
                icon={Shield}
                label="Open reports"
                value={String(openReports.length)}
                hint="Shopper submissions"
              />
              <StatCard
                icon={Store}
                label="Trusted shops"
                value={String(
                  allSellers.filter((s) => s.trustTier === "trusted").length
                )}
                hint="Eligible for auto-approve"
              />
            </div>

            <Card className="overflow-hidden border-primary/20">
              <CardHeader className="border-b border-primary/10 bg-emerald-50/40">
                <CardTitle className="font-heading">AI-like flags</CardTitle>
                <CardDescription>
                  Low eco scores, greenwashing risk, spam titles, and suspicious
                  prices.
                </CardDescription>
              </CardHeader>
              <CardContent className="divide-y p-0">
                {openFlags.length === 0 ? (
                  <p className="px-6 py-10 text-center text-sm text-muted-foreground">
                    No open flags. Queue is clear.
                  </p>
                ) : (
                  openFlags.map((flag) => (
                    <div
                      key={flag.id}
                      className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{flag.productName}</span>
                          <Badge className={flagSeverityClass(flag.severity)}>
                            {flag.severity}
                          </Badge>
                          <Badge variant="outline">{flag.ruleId}</Badge>
                          <Badge variant="secondary">{flag.source}</Badge>
                        </div>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {flag.message}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {flag.shopName ?? "Catalog"} · {flag.createdAt.slice(0, 10)}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          className="gap-1"
                          onClick={() => resolveFlag(flag.id, "resolved")}
                        >
                          <Check className="size-3.5" />
                          Resolve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => resolveFlag(flag.id, "dismissed")}
                        >
                          Dismiss
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card className="overflow-hidden border-primary/20">
              <CardHeader className="border-b border-primary/10 bg-gold/10">
                <CardTitle className="font-heading">User reports</CardTitle>
                <CardDescription>
                  New listing reports also appear under Reports.{" "}
                  {REPORT_FLAG_THRESHOLD}+ new reports escalate to a high flag.
                </CardDescription>
              </CardHeader>
              <CardContent className="divide-y p-0">
                {openReports.length === 0 ? (
                  <p className="px-6 py-10 text-center text-sm text-muted-foreground">
                    No new reports.{" "}
                    <button
                      type="button"
                      className="font-medium text-primary underline-offset-2 hover:underline"
                      onClick={() => setTab("reports")}
                    >
                      Open Reports inbox
                    </button>
                  </p>
                ) : (
                  openReports.map((report) => (
                    <div
                      key={report.id}
                      className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{report.productName}</span>
                          <Badge className="bg-gold/25 text-primary">
                            {REPORT_REASON_LABELS[report.reason]}
                          </Badge>
                        </div>
                        {report.note ? (
                          <p className="mt-1 text-sm text-muted-foreground">
                            {report.note}
                          </p>
                        ) : null}
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {report.shopName ?? "Catalog"} ·{" "}
                          {report.createdAt.slice(0, 10)}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          onClick={() => setReportStatus(report.id, "reviewed")}
                        >
                          Reviewed
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setReportStatus(report.id, "resolved")}
                        >
                          Resolved
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {tab === "reviews" && (
          <div className="space-y-6">
            <div>
              <h2 className="font-heading text-2xl font-semibold text-primary">
                Reviews &amp; ratings
              </h2>
              <p className="mt-1 text-muted-foreground">
                Approve shopper reviews for products and services. Pending
                reviews stay private until you publish them.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard
                icon={Star}
                label="Pending"
                value={String(rvStats.pending)}
                hint="Awaiting moderation"
                accent
              />
              <StatCard
                icon={Check}
                label="Approved"
                value={String(rvStats.approved)}
                hint="Live on listings"
              />
              <StatCard
                icon={EyeOff}
                label="Hidden"
                value={String(rvStats.hidden)}
                hint="Removed from public"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {(["pending", "approved", "hidden", "All"] as const).map((f) => (
                <Button
                  key={f}
                  size="sm"
                  variant={reviewFilter === f ? "default" : "outline"}
                  onClick={() => setReviewFilter(f)}
                  className="capitalize"
                >
                  {f === "All" ? "All" : f}
                </Button>
              ))}
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="font-heading">Review queue</CardTitle>
                <CardDescription>
                  {filteredReviews.length} review
                  {filteredReviews.length === 1 ? "" : "s"}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {filteredReviews.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    No reviews in this filter. Shoppers leave ratings from
                    product and service detail pages.
                  </p>
                ) : (
                  filteredReviews.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl border border-border/70 bg-card p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary" className="capitalize">
                            {item.listingType}
                          </Badge>
                          <Badge
                            className={
                              item.status === "pending"
                                ? "bg-amber-100 text-amber-950"
                                : item.status === "approved"
                                  ? "bg-emerald-100 text-emerald-900"
                                  : "bg-muted text-muted-foreground"
                            }
                          >
                            {item.status}
                          </Badge>
                          <span className="inline-flex items-center gap-1 text-sm font-medium">
                            <Star className="size-3.5 fill-gold text-gold" />
                            {item.rating}/5
                          </span>
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {formatReviewDate(item.createdAt)}
                        </span>
                      </div>
                      <p className="mt-2 text-sm font-medium text-primary">
                        {item.productName}
                      </p>
                      <p className="mt-1 text-sm font-semibold text-foreground">
                        {item.title}
                      </p>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                        {item.body}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>{item.authorName}</span>
                        {item.authorEmail && <span>{item.authorEmail}</span>}
                        {item.location && <span>{item.location}</span>}
                        <span className="font-mono">{item.productId}</span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {item.status !== "approved" && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="gap-1"
                            onClick={() => {
                              setReviewStatus(item.id, "approved");
                              setReviewItems(loadAllReviews());
                            }}
                          >
                            <Check className="size-3.5" />
                            Approve
                          </Button>
                        )}
                        {item.status !== "hidden" && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="gap-1"
                            onClick={() => {
                              setReviewStatus(item.id, "hidden");
                              setReviewItems(loadAllReviews());
                            }}
                          >
                            <EyeOff className="size-3.5" />
                            Hide
                          </Button>
                        )}
                        {item.status === "hidden" && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="gap-1"
                            onClick={() => {
                              setReviewStatus(item.id, "pending");
                              setReviewItems(loadAllReviews());
                            }}
                          >
                            Re-queue
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="gap-1 text-destructive"
                          onClick={() => {
                            deleteReview(item.id);
                            setReviewItems(loadAllReviews());
                          }}
                        >
                          <Trash2 className="size-3.5" />
                          Delete
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {tab === "feedback" && (
          <div className="space-y-6">
            <div>
              <h2 className="font-heading text-2xl font-semibold text-primary">
                Community feedback
              </h2>
              <p className="mt-1 text-muted-foreground">
                Ideas, bugs, and feature wishes from{" "}
                <Link href="/feedback" className="text-primary underline-offset-2 hover:underline">
                  /feedback
                </Link>
                .
                {!isFirebaseClientConfigured()
                  ? " Stored in localStorage for this demo."
                  : null}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard
                icon={MessageCircleHeart}
                label="New"
                value={String(fbStats.newCount)}
                hint="Awaiting review"
                accent
              />
              <StatCard
                icon={Check}
                label="Reviewed"
                value={String(fbStats.reviewed)}
                hint="Acknowledged"
              />
              <StatCard
                icon={Archive}
                label="Archived"
                value={String(fbStats.archived)}
                hint="Parked for later"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {(["new", "reviewed", "archived", "All"] as const).map((f) => (
                <Button
                  key={f}
                  size="sm"
                  variant={feedbackFilter === f ? "default" : "outline"}
                  onClick={() => setFeedbackFilter(f)}
                  className="capitalize"
                >
                  {f === "All" ? "All" : f}
                </Button>
              ))}
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="font-heading">Inbox</CardTitle>
                <CardDescription>
                  {filteredFeedback.length} item
                  {filteredFeedback.length === 1 ? "" : "s"}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {filteredFeedback.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    No feedback in this filter yet. Encourage visitors to visit
                    /feedback.
                  </p>
                ) : (
                  filteredFeedback.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl border border-border/70 bg-card p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary">
                            {FEEDBACK_CATEGORY_LABELS[item.category]}
                          </Badge>
                          <Badge
                            className={
                              item.status === "new"
                                ? "bg-emerald-100 text-emerald-900"
                                : item.status === "reviewed"
                                  ? "bg-sky-100 text-sky-900"
                                  : "bg-muted text-muted-foreground"
                            }
                          >
                            {item.status}
                          </Badge>
                        </div>
                        <span className="font-mono text-xs text-muted-foreground">
                          {new Date(item.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                        {item.message}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        {item.name && <span>From: {item.name}</span>}
                        {item.email && <span>{item.email}</span>}
                        {item.pagePath && <span>Page: {item.pagePath}</span>}
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {item.status !== "reviewed" && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="gap-1"
                            onClick={() => {
                              setFeedbackStatus(item.id, "reviewed");
                              setFeedbackItems(loadFeedback());
                            }}
                          >
                            <Check className="size-3.5" />
                            Mark reviewed
                          </Button>
                        )}
                        {item.status !== "archived" && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="gap-1"
                            onClick={() => {
                              setFeedbackStatus(item.id, "archived");
                              setFeedbackItems(loadFeedback());
                            }}
                          >
                            <Archive className="size-3.5" />
                            Archive
                          </Button>
                        )}
                        {item.status !== "new" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setFeedbackStatus(item.id, "new");
                              setFeedbackItems(loadFeedback());
                            }}
                          >
                            Reopen
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => {
                            deleteFeedback(item.id);
                            setFeedbackItems(loadFeedback());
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

        {tab === "orders" && <AdminOrdersPanel />}

        {tab === "users" && (
          <div className="space-y-6">
            <div>
              <h2 className="font-heading text-2xl font-semibold text-primary">
                User management
              </h2>
              <p className="mt-1 text-muted-foreground">
                Overview of customers and affiliates (mock data).
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <StatCard
                icon={Users}
                label="Total users"
                value={String(users.length)}
                hint="Demo roster"
              />
              <StatCard
                icon={TrendingUp}
                label="Affiliates"
                value={String(stats.affiliates)}
                hint="Earning commissions"
              />
              <StatCard
                icon={TreePine}
                label="User tree total"
                value={String(
                  users.reduce((sum, u) => sum + u.treesPlanted, 0)
                )}
                hint="From checkout donations"
                accent
              />
            </div>

            <Card>
              <CardContent className="divide-y p-0">
                {users.map((u) => (
                  <div
                    key={u.id}
                    className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <div className="font-medium">{u.name}</div>
                      <div className="text-sm text-muted-foreground">
                        {u.email}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                      <Badge
                        className={
                          u.role === "affiliate"
                            ? "bg-gold/20 text-primary"
                            : u.role === "admin"
                              ? "bg-primary text-primary-foreground"
                              : "bg-muted text-foreground"
                        }
                      >
                        {u.role}
                      </Badge>
                      <span className="text-muted-foreground">
                        Joined {u.joined}
                      </span>
                      <span className="tabular-nums">
                        {u.orders} orders · {u.treesPlanted} trees
                      </span>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        )}

        {tab === "trees" && (
          <div className="space-y-6">
            <div>
              <h2 className="font-heading text-2xl font-semibold text-primary">
                Trees planted tracking
              </h2>
              <p className="mt-1 text-muted-foreground">
                Checkout donations and community impact (demo totals).
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                icon={TreePine}
                label="Total trees"
                value={stats.treesPlanted.toLocaleString()}
                hint="All sources"
                accent
              />
              <StatCard
                icon={Leaf}
                label="From orders"
                value={String(stats.treesThisMonth)}
                hint="Recent checkout donations"
              />
              <StatCard
                icon={Users}
                label="From users"
                value={String(
                  users.reduce((sum, u) => sum + u.treesPlanted, 0)
                )}
                hint="Lifetime lifetime totals"
              />
              <StatCard
                icon={TrendingUp}
                label="CO₂ offset"
                value={`${(stats.co2OffsetKg / 1000).toFixed(1)}t`}
                hint="~22 kg per tree"
              />
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card className="border-emerald-200 bg-emerald-50/40">
                <CardHeader>
                  <CardTitle className="font-heading text-emerald-800">
                    Donations by order
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {orders
                    .filter((o) => o.trees > 0)
                    .map((order) => (
                      <div
                        key={order.id}
                        className="flex items-center justify-between rounded-xl border border-emerald-200 bg-white/80 px-4 py-3 text-sm"
                      >
                        <div>
                          <div className="font-medium">{order.customer}</div>
                          <div className="text-xs text-emerald-700">
                            {order.id} · {order.date}
                          </div>
                        </div>
                        <div className="font-semibold text-emerald-800">
                          {order.trees} trees
                        </div>
                      </div>
                    ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="font-heading">Top planters</CardTitle>
                  <CardDescription>
                    Users with the most trees donated.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {[...users]
                    .sort((a, b) => b.treesPlanted - a.treesPlanted)
                    .map((u, index) => (
                      <div
                        key={u.id}
                        className="flex items-center justify-between rounded-xl border px-4 py-3 text-sm"
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                            {index + 1}
                          </span>
                          <div>
                            <div className="font-medium">{u.name}</div>
                            <div className="text-xs text-muted-foreground">
                              {u.email}
                            </div>
                          </div>
                        </div>
                        <div className="font-semibold text-emerald-700">
                          {u.treesPlanted}
                        </div>
                      </div>
                    ))}
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {!isFirebaseClientConfigured() ? (
          <p className="mt-10 text-center text-xs text-muted-foreground">
            Demo admin panel with session-local edits. Connect Firebase later for
            persistent roles, products, and orders.
          </p>
        ) : null}
      </main>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  accent,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint: string;
  accent?: boolean;
}) {
  return (
    <Card
      className={
        accent ? "border-emerald-200 bg-emerald-50/50" : "border-border/80"
      }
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
        <div
          className={`mt-1 text-xs ${
            accent ? "text-emerald-700" : "text-muted-foreground"
          }`}
        >
          {hint}
        </div>
      </CardContent>
    </Card>
  );
}
