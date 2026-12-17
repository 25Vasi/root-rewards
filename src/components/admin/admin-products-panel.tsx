"use client";

import { useMemo, useState } from "react";
import { Check, Pencil, Trash2, XCircle } from "lucide-react";

import {
  AdminFilterChips,
  AdminStatusBadge,
  adminApproveButtonClass,
  adminRejectButtonClass,
} from "@/components/admin/admin-status-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import { useAppToast } from "@/components/ui/app-toast";
import { useAuth } from "@/contexts/auth-context";
import { useSeller } from "@/contexts/seller-context";
import {
  approveStudioTeeListing,
  ensureLocalSellerListingForReview,
} from "@/lib/admin-listing-review";
import type { AdminCatalogProduct } from "@/lib/admin-catalog-products";
import { isAdminListingRow, refreshShopApplicationsNow } from "@/lib/admin-seller-shops";
import {
  matchesAdminTextSearch,
  matchesProductStatus,
  sellerListingStatus,
  type AdminProductStatus,
  type AdminProductStatusFilter,
} from "@/lib/admin-queue-filters";
import { commerceTypeLabel } from "@/lib/commerce-type";
import { listingTypeLabel } from "@/lib/listing-categories";
import { isStudioTeeName } from "@/lib/studio-listing";
import type {
  ListingType,
  ProductApprovalStatus,
  SellerProduct,
  SellerProfile,
} from "@/types";

type ProductRow = {
  key: string;
  id: string;
  name: string;
  description: string;
  category: string;
  price: number;
  priceSuffix: string;
  status: AdminProductStatus;
  typeLabel: string;
  typeClassName: string;
  providerLine?: string;
  metaLine: string;
  lowStock: boolean;
  shopName?: string;
  shopUid?: string;
  listingType: ListingType;
  searchFields: string[];
  catalog?: AdminCatalogProduct;
  sellerProduct?: SellerProduct;
  sellerUid?: string;
};

function typeClassName(product: {
  listingType?: ListingType;
  commerceType?: string;
}) {
  if (product.listingType === "service") return "bg-sky-100 text-sky-900";
  if (product.listingType === "rental") return "bg-emerald-100 text-emerald-900";
  if (product.commerceType === "affiliate") return "bg-emerald-100 text-emerald-900";
  return "bg-secondary text-secondary-foreground";
}

function catalogMeta(product: AdminCatalogProduct) {
  const listingType = product.listingType ?? "product";
  const typeLabel =
    listingType === "service" || listingType === "rental"
      ? listingTypeLabel(product.listingType)
      : commerceTypeLabel(product.commerceType);
  const stockLabel =
    listingType === "service"
      ? "Service"
      : listingType === "rental"
        ? "Rental"
        : product.commerceType === "affiliate"
          ? "Stock N/A"
          : `${product.stock ?? 0} in stock`;
  return {
    listingType,
    typeLabel,
    typeClassName: typeClassName(product),
    priceSuffix: listingType === "rental" ? "/day" : "",
    metaLine: `${product.sustainabilityScore}% eco · ${stockLabel}`,
    lowStock:
      listingType === "product" &&
      product.commerceType !== "affiliate" &&
      product.stock != null &&
      product.stock < 60,
    providerLine:
      (listingType === "service" || listingType === "rental") &&
      product.providerName
        ? `${product.providerType === "self_employed" ? "Self-employed" : "Company"} · ${product.providerName}`
        : undefined,
  };
}

function sellerMeta(product: SellerProduct) {
  const listingType = product.listingType ?? "product";
  const stockLabel =
    listingType === "service"
      ? `${product.stock ?? 0} slots`
      : listingType === "rental"
        ? `${product.stock ?? 0} units`
        : `${product.stock ?? 0} in stock`;
  return {
    listingType,
    typeLabel: listingTypeLabel(product.listingType),
    typeClassName: typeClassName(product),
    priceSuffix: listingType === "rental" ? "/day" : "",
    metaLine: `${product.ecoScore}% eco · ${stockLabel}`,
    lowStock:
      listingType === "product" &&
      product.stock != null &&
      product.stock < 60,
  };
}

function buildProductRows(
  catalog: AdminCatalogProduct[],
  shops: SellerProfile[],
  statusOverrides: Record<string, ProductApprovalStatus>
): ProductRow[] {
  const sellerById = new Map<
    string,
    { shop: SellerProfile; product: SellerProduct }
  >();
  for (const shop of shops) {
    for (const product of shop.products ?? []) {
      if (!isAdminListingRow(product)) continue;
      if (!sellerById.has(product.id)) {
        sellerById.set(product.id, { shop, product });
      }
    }
  }

  const rows: ProductRow[] = [];
  const seen = new Set<string>();

  for (const product of catalog) {
    const hit = sellerById.get(product.id);
    seen.add(product.id);
    const meta = catalogMeta(product);
    const stored = hit?.product.status;
    const override = statusOverrides[product.id];
    rows.push({
      key: product.id,
      id: product.id,
      name: product.name,
      description: product.description,
      category: product.category,
      price: product.price,
      status: sellerListingStatus(override ?? (hit ? stored : "approved")),
      shopName: hit?.shop.shopName,
      shopUid: hit?.shop.uid,
      searchFields: [
        product.name,
        product.category,
        listingTypeLabel(product.listingType),
        product.providerName ?? "",
        hit?.shop.shopName ?? "",
      ],
      catalog: product,
      sellerProduct: hit?.product,
      sellerUid: hit?.shop.uid,
      ...meta,
    });
  }

  for (const [id, hit] of sellerById) {
    if (seen.has(id)) continue;
    const product = hit.product;
    const meta = sellerMeta(product);
    const override = statusOverrides[product.id];
    rows.push({
      key: `${hit.shop.uid}-${product.id}`,
      id: product.id,
      name: product.name,
      description: product.description,
      category: product.category,
      price: Number(product.price) || 0,
      status: sellerListingStatus(override ?? product.status),
      shopName: hit.shop.shopName,
      shopUid: hit.shop.uid,
      searchFields: [
        product.name,
        product.category,
        listingTypeLabel(product.listingType),
        hit.shop.shopName,
      ],
      sellerProduct: product,
      sellerUid: hit.shop.uid,
      ...meta,
    });
  }

  const pending = rows.filter((row) => row.status === "pending");
  const live = rows.filter((row) => row.status === "live");
  const rejected = rows.filter((row) => row.status === "rejected");
  return [...pending, ...live, ...rejected];
}

const STATUS_BADGE: Record<
  AdminProductStatus,
  { label: string; tone: "pending" | "live" | "rejected" }
> = {
  pending: { label: "Pending", tone: "pending" },
  live: { label: "Live", tone: "live" },
  rejected: { label: "Rejected", tone: "rejected" },
};

export function AdminProductsPanel({
  products,
  productsLoading,
  shops,
  onEdit,
  onDelete,
  onReviewed,
  onOpenShop,
  children,
}: {
  products: AdminCatalogProduct[];
  productsLoading: boolean;
  shops: SellerProfile[];
  onEdit: (product: AdminCatalogProduct) => void;
  onDelete: (id: string) => void;
  onReviewed: () => void | Promise<void>;
  onOpenShop: (uid: string) => void;
  children?: React.ReactNode;
}) {
  const { user } = useAuth();
  const { allSellers, setProductApproval } = useSeller();
  const { showSuccess } = useAppToast();
  const [productQuery, setProductQuery] = useState("");
  const [listingTypeFilter, setListingTypeFilter] = useState<
    "All" | ListingType
  >("All");
  const [statusFilter, setStatusFilter] =
    useState<AdminProductStatusFilter>("all");
  const [statusOverrides, setStatusOverrides] = useState<
    Record<string, ProductApprovalStatus>
  >({});
  const [rejectingKey, setRejectingKey] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const rows = useMemo(
    () => buildProductRows(products, shops, statusOverrides),
    [products, shops, statusOverrides]
  );

  const searched = useMemo(
    () =>
      rows.filter((row) => {
        const matchesType =
          listingTypeFilter === "All" || row.listingType === listingTypeFilter;
        const matchesQuery = matchesAdminTextSearch(
          productQuery,
          row.searchFields
        );
        return matchesType && matchesQuery;
      }),
    [rows, listingTypeFilter, productQuery]
  );

  const counts = useMemo(
    () => ({
      all: searched.length,
      pending: searched.filter((row) => row.status === "pending").length,
      live: searched.filter((row) => row.status === "live").length,
      rejected: searched.filter((row) => row.status === "rejected").length,
    }),
    [searched]
  );

  const visible = searched.filter((row) =>
    matchesProductStatus(row.status, statusFilter)
  );

  async function reviewRow(
    row: ProductRow,
    status: ProductApprovalStatus,
    note?: string
  ) {
    if (!row.sellerUid || !row.sellerProduct) return;
    setReviewError(null);
    setBusyKey(row.key);
    try {
      if (status === "approved" && isStudioTeeName(row.sellerProduct.name)) {
        const idToken = user ? await user.getIdToken() : "";
        const ok = await approveStudioTeeListing({
          idToken,
          adminEmail: user?.email?.trim() || "",
        });
        if (!ok) {
          setReviewError("Could not approve the Forest Buddies tee.");
          return;
        }
        setStatusOverrides((prev) => ({ ...prev, [row.id]: "approved" }));
        showSuccess(
          "Listing is live",
          "Seller Hub and marketplace will show it as Live."
        );
        refreshShopApplicationsNow();
        await onReviewed();
        setRejectingKey(null);
        setRejectNote("");
        return;
      }

      ensureLocalSellerListingForReview({
        sellerUid: row.sellerUid,
        productId: row.sellerProduct.id,
        product: row.sellerProduct,
        status,
        shopApplications: [],
        sellers: [...allSellers, ...shops],
      });
      const result = await setProductApproval(
        row.sellerUid,
        row.sellerProduct.id,
        status,
        note
      );
      if (!result.ok) {
        setReviewError(result.error || "Could not update listing status.");
        return;
      }
      setStatusOverrides((prev) => ({ ...prev, [row.id]: status }));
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
      } else if (status === "rejected") {
        showSuccess("Listing rejected", "It stays off the marketplace.");
      }
      refreshShopApplicationsNow();
      await onReviewed();
      setRejectingKey(null);
      setRejectNote("");
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : "Could not update listing status."
      );
    } finally {
      setBusyKey(null);
    }
  }

  const emptyMessage = (() => {
    if (productsLoading && rows.length === 0) return "Loading products…";
    if (productQuery.trim() || listingTypeFilter !== "All") {
      return "No products match your search.";
    }
    if (statusFilter === "pending") return "No products are waiting for review.";
    if (statusFilter === "rejected") return "No rejected products.";
    if (statusFilter === "live") return "No live products yet.";
    return "No saved products yet — add an Amazon affiliate or first-party item.";
  })();

  return (
    <>
      <div className="space-y-3">
        <label className="block" htmlFor="admin-product-search">
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-primary/80">
            Search by product name
          </span>
          <input
            id="admin-product-search"
            type="search"
            value={productQuery}
            onChange={(e) => setProductQuery(e.target.value)}
            placeholder="Search by product name"
            autoComplete="off"
            className="h-11 w-full rounded-lg border border-input bg-background px-3 text-base focus:outline-none focus:ring-2 focus:ring-ring sm:max-w-md sm:text-sm"
          />
        </label>
        <AdminFilterChips
          label="Product status"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: "all", label: "All", count: counts.all },
            { value: "pending", label: "Pending", count: counts.pending },
            { value: "live", label: "Live", count: counts.live },
            { value: "rejected", label: "Rejected", count: counts.rejected },
          ]}
        />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="block sm:min-w-40">
            <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-primary/80">
              Type
            </span>
            <select
              value={listingTypeFilter}
              onChange={(e) =>
                setListingTypeFilter(e.target.value as "All" | ListingType)
              }
              aria-label="Listing type"
              className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="All">All types</option>
              <option value="product">Product</option>
              <option value="service">Service</option>
              <option value="rental">Rental</option>
            </select>
          </label>
          <span className="text-sm text-muted-foreground sm:mt-6">
            {productsLoading
              ? "Loading…"
              : `${visible.length} listing${visible.length === 1 ? "" : "s"}`}
          </span>
        </div>
      </div>

      {children}

      {reviewError ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          <p className="font-medium">Listing review not saved</p>
          <p className="mt-1">{reviewError}</p>
        </div>
      ) : null}

      <Card>
        <CardContent className="divide-y p-0">
          {visible.map((row) => {
            const badge = STATUS_BADGE[row.status];
            const isRejecting = rejectingKey === row.key;
            const busy = busyKey === row.key;
            const canReview = Boolean(row.sellerUid && row.sellerProduct);
            return (
              <div
                key={row.key}
                role={row.catalog ? "button" : undefined}
                tabIndex={row.catalog ? 0 : undefined}
                onClick={() => {
                  if (row.catalog) onEdit(row.catalog);
                }}
                onKeyDown={(e) => {
                  if (!row.catalog) return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onEdit(row.catalog);
                  }
                }}
                className={`flex flex-col gap-4 border-l-4 px-4 py-4 transition-colors sm:px-5 ${
                  row.catalog ? "cursor-pointer hover:bg-muted/40" : ""
                } ${
                  row.status === "pending"
                    ? "border-l-amber-400 bg-amber-50/50"
                    : row.status === "rejected"
                      ? "border-l-red-300"
                      : "border-l-emerald-600"
                }`}
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold text-primary">
                        {row.name}
                      </span>
                      <AdminStatusBadge label={badge.label} tone={badge.tone} />
                      <Badge variant="outline">{row.category}</Badge>
                      <Badge className={row.typeClassName}>{row.typeLabel}</Badge>
                      {row.providerLine ? (
                        <Badge variant="outline" className="font-normal">
                          {row.providerLine}
                        </Badge>
                      ) : null}
                      {row.lowStock ? (
                        <Badge className="bg-gold/25 text-primary">
                          Low stock
                        </Badge>
                      ) : null}
                    </div>
                    {row.description ? (
                      <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                        {row.description}
                      </p>
                    ) : null}
                    {row.shopName && row.shopUid ? (
                      <button
                        type="button"
                        className="mt-1 text-sm font-medium text-primary underline-offset-2 hover:underline"
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpenShop(row.shopUid!);
                        }}
                      >
                        {row.shopName}
                      </button>
                    ) : null}
                  </div>
                  <div className="text-sm sm:text-right">
                    <div className="font-semibold tabular-nums">
                      £{row.price}
                      {row.priceSuffix ? (
                        <span className="text-xs font-normal text-muted-foreground">
                          {row.priceSuffix}
                        </span>
                      ) : null}
                    </div>
                    <div className="text-xs text-emerald-700">{row.metaLine}</div>
                  </div>
                </div>

                <div
                  className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end"
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  {canReview && !isRejecting ? (
                    <>
                      {row.status !== "live" ? (
                        <Button
                          className={adminApproveButtonClass}
                          disabled={busy}
                          onClick={() => {
                            void reviewRow(row, "approved");
                          }}
                        >
                          <Check className="size-4" />
                          {busy ? "Saving…" : "Approve"}
                        </Button>
                      ) : null}
                      {row.status !== "rejected" ? (
                        <Button
                          className={adminRejectButtonClass}
                          disabled={busy}
                          onClick={() => {
                            setRejectingKey(row.key);
                            setRejectNote(row.sellerProduct?.reviewNote ?? "");
                          }}
                        >
                          <XCircle className="size-4" />
                          Reject
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                  {row.catalog ? (
                    <>
                      <Button
                        variant="outline"
                        className="h-11 min-h-11 w-full gap-1.5 sm:w-auto"
                        onClick={() => onEdit(row.catalog!)}
                      >
                        <Pencil className="size-4" />
                        Edit
                      </Button>
                      <Button
                        variant="outline"
                        className="h-11 min-h-11 w-full gap-1.5 text-destructive sm:w-auto"
                        onClick={() => onDelete(row.catalog!.id)}
                      >
                        <Trash2 className="size-4" />
                        Delete
                      </Button>
                    </>
                  ) : null}
                </div>

                {isRejecting ? (
                  <div
                    className="rounded-xl border border-red-200 bg-background p-3"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <label
                      className="mb-1 block text-xs font-medium text-muted-foreground"
                      htmlFor={`reject-note-${row.key}`}
                    >
                      Note for seller (optional)
                    </label>
                    <input
                      id={`reject-note-${row.key}`}
                      value={rejectNote}
                      onChange={(e) => setRejectNote(e.target.value)}
                      placeholder="e.g. Please clarify materials and eco score"
                      className="mb-3 h-11 w-full rounded-lg border border-input bg-background px-3 text-sm"
                    />
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Button
                        className={adminRejectButtonClass}
                        disabled={busy}
                        onClick={() => {
                          void reviewRow(row, "rejected", rejectNote);
                        }}
                      >
                        <XCircle className="size-4" />
                        {busy ? "Saving…" : "Confirm reject"}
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
                ) : null}
              </div>
            );
          })}
          {visible.length === 0 && (
            <p className="px-5 py-10 text-center text-sm text-muted-foreground">
              {emptyMessage}
            </p>
          )}
        </CardContent>
      </Card>
    </>
  );
}
