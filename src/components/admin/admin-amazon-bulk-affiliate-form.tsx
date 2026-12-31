"use client";

import { ExternalLink, Loader2, ListPlus, RefreshCw } from "lucide-react";
import { useState, type FormEvent } from "react";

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
  listAdminCatalogProducts,
  saveAdminCatalogProduct,
  type AdminCatalogProduct,
} from "@/lib/admin-catalog-products";
import {
  catalogAmazonAsin,
  extractAsinFromAmazonUrl,
  parseAmazonBulkLine,
  splitAmazonBulkLines,
} from "@/lib/amazon-affiliate";
import { findCatalogProductByAsin } from "@/lib/amazon-duplicate";
import {
  amazonDisplayDescription,
  amazonDisplayTitle,
  amazonBulkExistingListingChanged,
  amazonExistingListingLabel,
  amazonHasListedPrice,
  amazonImportQuality,
  catalogProductCount,
  formatAmazonBulkSuccessMessage,
  formatAmazonRefreshSuccessMessage,
  isAmazonPlaceholderTitle,
  isRealAmazonProductImage,
} from "@/lib/amazon-catalog-display";
import { isFirebaseClientConfigured } from "@/lib/firebase/config";
import {
  AMAZON_CATEGORY_FALLBACK,
  canonicalizeAmazonSaveCategory,
} from "@/lib/amazon-category";
import { AMAZON_IMPORT_CATEGORIES } from "@/lib/listing-categories";

export type AdminAmazonBulkAffiliateFormProps = {
  onSaved: (product: AdminCatalogProduct) => void | Promise<void>;
};

type BulkFailure = { input: string; reason: string };

type AmazonFetchPayload = {
  asin?: string | null;
  title?: string | null;
  imageUrl?: string | null;
  price?: number | null;
  description?: string | null;
  category?: string | null;
  categoryDetected?: boolean;
  available?: boolean | null;
  detailsFetched?: boolean;
  error?: string;
};

function usefulFetchedTitle(title: string | null | undefined): boolean {
  const t = title?.trim() || "";
  return Boolean(
    t &&
      !/^Amazon product [A-Z0-9]{8,10}$/i.test(t) &&
      !/^amazon uk (?:product|listing)$/i.test(t) &&
      !isAmazonPlaceholderTitle(t)
  );
}

function fetchLooksComplete(payload: AmazonFetchPayload): boolean {
  if (
    payload.available === false &&
    usefulFetchedTitle(payload.title) &&
    isRealAmazonProductImage(payload.imageUrl)
  ) {
    return true;
  }
  return (
    amazonImportQuality({
      title: payload.title,
      imageUrl: payload.imageUrl,
      price: payload.price,
    }) === "full"
  );
}

/**
 * Admin-only bulk add: paste Amazon URLs or ASINs (one per line).
 * Fetches title / image / price when possible, then saveAdminCatalogProduct.
 */
export function AdminAmazonBulkAffiliateForm({
  onSaved,
}: AdminAmazonBulkAffiliateFormProps) {
  const { user } = useAuth();
  const [lines, setLines] = useState("");
  const [category, setCategory] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [failures, setFailures] = useState<BulkFailure[]>([]);

  const categories = AMAZON_IMPORT_CATEGORIES;

  async function fetchProductDetails(opts: {
    affiliateUrl: string;
    asin: string | null;
    input: string;
  }): Promise<AmazonFetchPayload> {
    const email = user?.email?.trim();
    if (!email) return { detailsFetched: false };

    try {
      const res = await fetch("/api/admin/amazon-product", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-email": email,
        },
        body: JSON.stringify({
          url: opts.affiliateUrl || opts.input,
          asin: opts.asin || undefined,
        }),
      });
      if (!res.ok) return { detailsFetched: false };
      return (await res.json()) as AmazonFetchPayload;
    } catch {
      return { detailsFetched: false };
    }
  }

  async function fetchProductDetailsWithRetry(opts: {
    affiliateUrl: string;
    asin: string | null;
    input: string;
  }): Promise<AmazonFetchPayload> {
    const first = await fetchProductDetails(opts);
    if (fetchLooksComplete(first) && first.categoryDetected) return first;
    await new Promise((resolve) => setTimeout(resolve, 900));
    const second = await fetchProductDetails(opts);
    if (fetchLooksComplete(second)) return second;
    const firstScore =
      Number(usefulFetchedTitle(first.title)) +
      Number(amazonHasListedPrice(first.price)) +
      Number(isRealAmazonProductImage(first.imageUrl));
    const secondScore =
      Number(usefulFetchedTitle(second.title)) +
      Number(amazonHasListedPrice(second.price)) +
      Number(isRealAmazonProductImage(second.imageUrl));
    return secondScore >= firstScore ? second : first;
  }

  function catalogAsin(product: AdminCatalogProduct): string | null {
    return catalogAmazonAsin(product);
  }

  async function persistFetchedProduct(opts: {
    parsed: {
      affiliateUrl: string;
      asin: string | null;
      name: string;
      input: string;
    };
    fetched: AmazonFetchPayload;
    categoryValue: string;
    existing?: AdminCatalogProduct;
  }): Promise<{
    product: AdminCatalogProduct;
    quality: ReturnType<typeof amazonImportQuality>;
    categoryDetected: boolean;
    duplicateAction?: "created" | "updated" | "skipped";
  }> {
    const fetchedTitle = opts.fetched.title?.trim() || "";
    const usefulTitle = usefulFetchedTitle(fetchedTitle);
    const incomingName = amazonDisplayTitle({
      name: usefulTitle
        ? fetchedTitle
        : opts.existing?.name || opts.parsed.name,
      asin: opts.parsed.asin,
      amazonAffiliateUrl: opts.parsed.affiliateUrl,
    });
    const keepExistingTitle =
      opts.existing &&
      !usefulTitle &&
      !isAmazonPlaceholderTitle(opts.existing.name);
    const name = keepExistingTitle ? opts.existing!.name : incomingName;

    const unavailable = opts.fetched.available === false;
    const fetchedPrice =
      !unavailable && amazonHasListedPrice(opts.fetched.price)
        ? Number(opts.fetched.price)
        : 0;
    // Unavailable listings never keep or invent a GBP amount.
    // Keep a saved GBP price when the latest fetch has no confirmed featured amount.
    const price = unavailable
      ? 0
      : fetchedPrice > 0
        ? fetchedPrice
        : opts.existing && amazonHasListedPrice(opts.existing.price)
          ? opts.existing.price
          : 0;
    const amazonAvailable =
      opts.fetched.available === false
        ? false
        : opts.fetched.available === true || fetchedPrice > 0
          ? true
          : opts.existing?.amazonAvailable ?? null;

    const fetchedImage = opts.fetched.imageUrl?.trim() || "";
    const imageUrl = isRealAmazonProductImage(fetchedImage)
      ? fetchedImage
      : isRealAmazonProductImage(opts.existing?.imageUrl)
        ? opts.existing!.imageUrl
        : "/product-placeholder.svg";

    const description = amazonDisplayDescription(
      opts.fetched.description?.trim()
        ? opts.fetched.description.trim().slice(0, 500)
        : opts.existing?.description || "",
      name
    );

    if (
      opts.existing &&
      !amazonBulkExistingListingChanged(opts.existing, {
        name,
        imageUrl,
        price,
        category: opts.categoryValue,
        amazonAvailable,
      })
    ) {
      return {
        product: opts.existing,
        quality: amazonImportQuality({
          title: opts.existing.name,
          imageUrl: opts.existing.imageUrl,
          price: opts.existing.price,
        }),
        categoryDetected: Boolean(opts.fetched.categoryDetected),
        duplicateAction: "skipped",
      };
    }

    const result = await saveAdminCatalogProduct(
      {
        id: opts.existing?.id,
        name,
        category: opts.categoryValue,
        price,
        ecoScore: opts.existing?.sustainabilityScore ?? 90,
        stock: null,
        description,
        listingType: "product",
        commerceType: "affiliate",
        amazonAffiliateUrl: opts.parsed.affiliateUrl,
        amazonAsin: opts.parsed.asin || undefined,
        imageUrl,
        amazonAvailable,
      },
      {
        adminEmail: user?.email,
        existingCreatedAt: opts.existing?.createdAt,
      }
    );

    if (result.persist !== "firestore" && isFirebaseClientConfigured()) {
      throw new Error(
        "Save did not confirm Firestore write. Check the console and try again."
      );
    }

    return {
      product: result.product,
      quality: amazonImportQuality({
        title: result.product.name,
        imageUrl: result.product.imageUrl,
        price: result.product.price,
      }),
      categoryDetected: Boolean(opts.fetched.categoryDetected),
      duplicateAction: opts.existing
        ? "updated"
        : result.duplicateAction ?? "created",
    };
  }

  function resolveImportCategory(opts: {
    override: string;
    fetched: AmazonFetchPayload;
    existing?: AdminCatalogProduct;
  }): { category: string; detected: boolean } {
    const override = opts.override.trim();
    if (override) return { category: override, detected: false };
    const detected =
      canonicalizeAmazonSaveCategory(opts.fetched.category) ||
      opts.fetched.category?.trim() ||
      "";
    const existingRaw = opts.existing?.category?.trim() || "";
    const existingMapped = canonicalizeAmazonSaveCategory(existingRaw);
    const existingIsNarrowLeaf = Boolean(
      existingRaw && existingMapped && existingMapped !== existingRaw
    );
    if (opts.fetched.categoryDetected && detected) {
      return { category: detected, detected: true };
    }
    if (existingIsNarrowLeaf && existingMapped) {
      return { category: existingMapped, detected: true };
    }
    if (existingRaw) {
      return {
        category: existingMapped || existingRaw,
        detected: false,
      };
    }
    return { category: AMAZON_CATEGORY_FALLBACK, detected: false };
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccessMessage(null);
    setFailures([]);

    const rawLines = splitAmazonBulkLines(lines);
    if (rawLines.length === 0) {
      setError("Paste at least one Amazon product URL or ASIN (one per line).");
      return;
    }

    const categoryOverride = category.trim();
    const nextFailures: BulkFailure[] = [];
    let added = 0;
    let created = 0;
    let updated = 0;
    let skipped = 0;
    const skippedProducts: string[] = [];
    const updatedProducts: string[] = [];
    let full = 0;
    let partial = 0;
    let fallback = 0;
    let priced = 0;
    let priceFallback = 0;
    let categoryDetected = 0;
    let categoryFallback = 0;
    let availableCount = 0;
    let unavailableCount = 0;

    setSaving(true);
    try {
      let catalog: AdminCatalogProduct[] = [];
      try {
        catalog = await listAdminCatalogProducts();
      } catch (err) {
        setError(
          err instanceof Error
            ? `Could not check existing Amazon listings: ${err.message}`
            : "Could not check existing Amazon listings."
        );
        return;
      }

      for (const line of rawLines) {
        const parsed = parseAmazonBulkLine(line);
        if (!parsed.ok) {
          nextFailures.push({ input: parsed.input, reason: parsed.reason });
          continue;
        }

        try {
          const fetched = await fetchProductDetailsWithRetry({
            affiliateUrl: parsed.affiliateUrl,
            asin: parsed.asin,
            input: parsed.input,
          });

          const resolvedAsin =
            parsed.asin ||
            fetched.asin?.replace(/[^A-Za-z0-9]/g, "").toUpperCase() ||
            extractAsinFromAmazonUrl(parsed.affiliateUrl) ||
            null;
          const parsedWithAsin = { ...parsed, asin: resolvedAsin };

          const existing = resolvedAsin
            ? findCatalogProductByAsin(catalog, resolvedAsin)
            : undefined;

          const resolved = resolveImportCategory({
            override: categoryOverride,
            fetched,
            existing,
          });

          const saved = await persistFetchedProduct({
            parsed: parsedWithAsin,
            fetched,
            categoryValue: resolved.category,
            existing,
          });

          await onSaved(saved.product);
          catalog = [
            saved.product,
            ...catalog.filter((row) => row.id !== saved.product.id),
          ];
          const existingLabel = amazonExistingListingLabel({
            name: saved.product.name,
            asin: resolvedAsin,
            amazonAffiliateUrl: saved.product.amazonAffiliateUrl,
          });
          if (saved.duplicateAction === "skipped") {
            skipped += 1;
            skippedProducts.push(existingLabel);
            await new Promise((resolve) => setTimeout(resolve, 800));
            continue;
          }
          if (existing || saved.duplicateAction === "updated") {
            updated += 1;
            updatedProducts.push(existingLabel);
            added += 1;
          } else {
            created += 1;
            added += 1;
          }
          if (amazonHasListedPrice(saved.product.price)) priced += 1;
          else priceFallback += 1;
          if (
            saved.product.amazonAvailable === false ||
            fetched.available === false
          ) {
            unavailableCount += 1;
          } else if (
            saved.product.amazonAvailable === true ||
            amazonHasListedPrice(saved.product.price)
          ) {
            availableCount += 1;
          } else {
            unavailableCount += 1;
          }
          if (resolved.detected) categoryDetected += 1;
          else if (!categoryOverride) categoryFallback += 1;
          if (saved.quality === "full") full += 1;
          else if (saved.quality === "partial") partial += 1;
          else fallback += 1;
          await new Promise((resolve) => setTimeout(resolve, 800));
        } catch (err) {
          nextFailures.push({
            input: parsed.input,
            reason:
              err instanceof Error ? err.message : "Could not save product.",
          });
        }
      }

      setFailures(nextFailures);
      if (added > 0 || skipped > 0) {
        let totalProducts = catalogProductCount(catalog);
        try {
          totalProducts = catalogProductCount(await listAdminCatalogProducts());
        } catch {
          totalProducts = catalogProductCount(catalog);
        }
        setSuccessMessage(
          formatAmazonBulkSuccessMessage({
            added,
            created,
            updated,
            skipped,
            skippedProducts,
            updatedProducts,
            failed: nextFailures.length,
            full,
            partial,
            fallback,
            priced,
            priceFallback,
            categoryDetected,
            categoryFallback,
            available: availableCount,
            unavailable: unavailableCount,
            totalProducts,
          })
        );
        setLines("");
      }
      if (added === 0 && skipped === 0 && nextFailures.length === 0) {
        setError("Nothing was added.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleRefreshExisting() {
    setError(null);
    setSuccessMessage(null);
    setFailures([]);
    setRefreshing(true);
    const nextFailures: BulkFailure[] = [];
    let added = 0;
    let full = 0;
    let partial = 0;
    let fallback = 0;
    let priced = 0;
    let priceFallback = 0;
    let categoryDetected = 0;
    let categoryFallback = 0;
    let availableCount = 0;
    let unavailableCount = 0;

    try {
      const catalog = await listAdminCatalogProducts();
      const amazonRows = catalog.filter(
        (row) =>
          row.commerceType === "affiliate" ||
          Boolean(row.amazonAffiliateUrl?.trim())
      );
      if (amazonRows.length === 0) {
        setError("No Amazon listings to refresh.");
        return;
      }

      for (const row of amazonRows) {
        const asin = catalogAsin(row);
        const input = row.amazonAffiliateUrl || asin || row.name;
        try {
          const fetched = await fetchProductDetailsWithRetry({
            affiliateUrl: row.amazonAffiliateUrl || "",
            asin,
            input,
          });
          const resolved = resolveImportCategory({
            override: "",
            fetched,
            existing: row,
          });
          const saved = await persistFetchedProduct({
            parsed: {
              affiliateUrl: row.amazonAffiliateUrl || "",
              asin,
              name: row.name,
              input,
            },
            fetched,
            categoryValue: resolved.category,
            existing: row,
          });
          await onSaved(saved.product);
          added += 1;
          if (amazonHasListedPrice(saved.product.price)) priced += 1;
          else priceFallback += 1;
          if (
            saved.product.amazonAvailable === false ||
            fetched.available === false
          ) {
            unavailableCount += 1;
          } else if (
            saved.product.amazonAvailable === true ||
            amazonHasListedPrice(saved.product.price)
          ) {
            availableCount += 1;
          } else {
            unavailableCount += 1;
          }
          if (resolved.detected) categoryDetected += 1;
          else categoryFallback += 1;
          if (saved.quality === "full") full += 1;
          else if (saved.quality === "partial") partial += 1;
          else fallback += 1;
          await new Promise((resolve) => setTimeout(resolve, 800));
        } catch (err) {
          nextFailures.push({
            input,
            reason:
              err instanceof Error ? err.message : "Could not refresh product.",
          });
        }
      }

      setFailures(nextFailures);
      if (added > 0) {
        setSuccessMessage(
          formatAmazonRefreshSuccessMessage({
            refreshed: added,
            full,
            partial,
            fallback,
            priced,
            priceFallback,
            categoryDetected,
            categoryFallback,
            available: availableCount,
            unavailable: unavailableCount,
          })
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load Amazon listings to refresh."
      );
    } finally {
      setRefreshing(false);
    }
  }

  const busy = saving || refreshing;

  return (
    <Card className="border-primary/20" id="admin-amazon-bulk-affiliate-form">
      <CardHeader className="pb-3">
        <CardTitle className="font-heading flex items-center gap-2 text-lg">
          <ListPlus className="size-4 text-emerald-800" />
          Bulk add Amazon products
        </CardTitle>
        <CardDescription>
          Paste Amazon product URLs or ASINs, one per line. Category is detected
          from the Amazon page and mapped onto a marketplace category such as
          Kitchen, Home, or Personal care / Bathroom. If detection fails, Home
          is saved. Category for all is an optional override. We first check
          that the UK listing is available, then fetch the title, product photo,
          and GBP price only when Amazon shows a current offer. Unavailable
          products are still saved, marked Unavailable, and shown as See price
          on Amazon — no price is invented. If an ASIN is already listed, the
          existing product is updated when a better title, photo, price, or
          category is available, and skipped when nothing changed. The success
          message names those products and reports how many were newly added
          versus already existing. Refresh existing Amazon listings remains a
          separate action to fill missing titles, photos, prices, availability,
          and mapped categories on products already on the marketplace.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={handleSubmit}
          className="grid gap-4 sm:grid-cols-2"
          noValidate
        >
          <div className="sm:col-span-2">
            <label
              htmlFor="amazon-bulk-lines"
              className="mb-1 block text-xs font-medium text-muted-foreground"
            >
              Amazon URLs or ASINs
            </label>
            <textarea
              id="amazon-bulk-lines"
              rows={6}
              value={lines}
              onChange={(e) => setLines(e.target.value)}
              placeholder={
                "https://www.amazon.co.uk/dp/B0EXAMPLE01\nB0EXAMPLE02\nhttps://www.amazon.com/dp/B0EXAMPLE03"
              }
              className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-sm"
              autoComplete="off"
              spellCheck={false}
            />
          </div>

          <div className="sm:col-span-2 sm:max-w-sm">
            <label
              htmlFor="amazon-bulk-category"
              className="mb-1 block text-xs font-medium text-muted-foreground"
            >
              Category for all (optional override)
            </label>
            <select
              id="amazon-bulk-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="">Auto-detect from Amazon page</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {error ? (
            <p className="sm:col-span-2 text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          {successMessage ? (
            <p
              className="sm:col-span-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-950"
              role="status"
            >
              {successMessage}{" "}
              <a
                href="/marketplace"
                className="inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"
              >
                Open marketplace
                <ExternalLink className="size-3" />
              </a>
            </p>
          ) : null}

          {failures.length > 0 ? (
            <div
              className="sm:col-span-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950"
              role="status"
            >
              <p className="font-medium">
                {failures.length} failed (invalid or could not save)
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                {failures.map((f, i) => (
                  <li key={`${f.input}-${i}`}>
                    <span className="break-all font-mono">{f.input}</span>
                    {" — "}
                    {f.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex flex-col gap-2 sm:col-span-2 sm:flex-row">
            <Button
              type="submit"
              disabled={busy}
              className="h-11 w-full gap-2 sm:w-auto"
            >
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ListPlus className="size-4" />
              )}
              {saving ? "Fetching & adding…" : "Bulk add Amazon products"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              className="h-11 w-full gap-2 sm:w-auto"
              onClick={() => {
                void handleRefreshExisting();
              }}
            >
              {refreshing ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <RefreshCw className="size-4" />
              )}
              {refreshing
                ? "Refreshing Amazon listings…"
                : "Refresh existing Amazon listings"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
