"use client";

import { ExternalLink, Loader2, ListPlus } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/auth-context";
import {
  saveAdminCatalogProduct,
  type AdminCatalogProduct,
} from "@/lib/admin-catalog-products";
import {
  amazonCdnImageUrl,
  parseAmazonBulkLine,
  splitAmazonBulkLines,
} from "@/lib/amazon-affiliate";
import {
  amazonDisplayDescription,
  amazonDisplayTitle,
  amazonHasListedPrice,
} from "@/lib/amazon-catalog-display";
import { isFirebaseClientConfigured } from "@/lib/firebase/config";
import {
  categoriesForListingType,
  defaultCategoryFor,
} from "@/lib/listing-categories";

export type AdminAmazonBulkAffiliateFormProps = {
  onSaved: (product: AdminCatalogProduct) => void | Promise<void>;
};

type BulkFailure = { input: string; reason: string };

type AmazonFetchPayload = {
  title?: string | null;
  imageUrl?: string | null;
  price?: number | null;
  description?: string | null;
  detailsFetched?: boolean;
  error?: string;
};

/**
 * Admin-only bulk add: paste Amazon URLs or ASINs (one per line).
 * Fetches title / image / price when possible, then saveAdminCatalogProduct.
 */
export function AdminAmazonBulkAffiliateForm({
  onSaved,
}: AdminAmazonBulkAffiliateFormProps) {
  const { user } = useAuth();
  const [lines, setLines] = useState("");
  const [category, setCategory] = useState(defaultCategoryFor("product"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successCount, setSuccessCount] = useState<number | null>(null);
  const [detailsCount, setDetailsCount] = useState(0);
  const [fallbackCount, setFallbackCount] = useState(0);
  const [failures, setFailures] = useState<BulkFailure[]>([]);

  const categories = categoriesForListingType("product");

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
    if (first.detailsFetched && first.title?.trim()) return first;
    await new Promise((resolve) => setTimeout(resolve, 400));
    const second = await fetchProductDetails(opts);
    if (second.detailsFetched || second.title?.trim() || second.price != null) {
      return second;
    }
    return first.title?.trim() || first.price != null ? first : second;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccessCount(null);
    setDetailsCount(0);
    setFallbackCount(0);
    setFailures([]);

    const rawLines = splitAmazonBulkLines(lines);
    if (rawLines.length === 0) {
      setError("Paste at least one Amazon product URL or ASIN (one per line).");
      return;
    }

    const categoryValue = category.trim() || defaultCategoryFor("product");
    const nextFailures: BulkFailure[] = [];
    let added = 0;
    let withDetails = 0;
    let withFallback = 0;

    setSaving(true);
    try {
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

          const fetchedTitle = fetched.title?.trim() || "";
          const usefulTitle = Boolean(
            fetchedTitle &&
              !/^Amazon product [A-Z0-9]{8,10}$/i.test(fetchedTitle) &&
              !/^amazon uk product$/i.test(fetchedTitle)
          );
          const gotDetails = Boolean(fetched.detailsFetched && usefulTitle);
          const name = amazonDisplayTitle({
            name: usefulTitle ? fetchedTitle : parsed.name,
            asin: parsed.asin,
            amazonAffiliateUrl: parsed.affiliateUrl,
          });
          const price = amazonHasListedPrice(fetched.price)
            ? fetched.price!
            : 0;
          const imageUrl =
            (fetched.imageUrl?.trim() &&
            /^https?:\/\//i.test(fetched.imageUrl.trim())
              ? fetched.imageUrl.trim()
              : null) ||
            (parsed.asin ? amazonCdnImageUrl(parsed.asin) : null) ||
            "/eco-cards.svg";
          const description = amazonDisplayDescription(
            fetched.description?.trim()
              ? fetched.description.trim().slice(0, 500)
              : ""
          );

          const result = await saveAdminCatalogProduct(
            {
              name,
              category: categoryValue,
              price,
              ecoScore: 90,
              stock: null,
              description,
              listingType: "product",
              commerceType: "affiliate",
              amazonAffiliateUrl: parsed.affiliateUrl,
              imageUrl,
            },
            { adminEmail: user?.email }
          );

          if (result.persist !== "firestore" && isFirebaseClientConfigured()) {
            nextFailures.push({
              input: parsed.input,
              reason:
                "Save did not confirm Firestore write. Check the console and try again.",
            });
            continue;
          }

          await onSaved(result.product);
          added += 1;
          if (gotDetails) withDetails += 1;
          else withFallback += 1;
        } catch (err) {
          nextFailures.push({
            input: parsed.input,
            reason:
              err instanceof Error ? err.message : "Could not save product.",
          });
        }
      }

      setFailures(nextFailures);
      setSuccessCount(added);
      setDetailsCount(withDetails);
      setFallbackCount(withFallback);
      if (added > 0) {
        setLines("");
      }
      if (added === 0 && nextFailures.length === 0) {
        setError("Nothing was added.");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="border-primary/20" id="admin-amazon-bulk-affiliate-form">
      <CardHeader className="pb-3">
        <CardTitle className="font-heading flex items-center gap-2 text-lg">
          <ListPlus className="size-4 text-emerald-800" />
          Bulk add Amazon products
        </CardTitle>
        <CardDescription>
          Paste Amazon product URLs or ASINs, one per line. We fetch title,
          image, and price when Amazon allows; otherwise the ASIN fallback is
          saved so the affiliate link still works. Invalid lines are reported;
          the rest still save.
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
              Category for all
            </label>
            <Input
              id="amazon-bulk-category"
              required
              list="admin-amazon-bulk-categories"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Category"
              className="h-11"
            />
            <datalist id="admin-amazon-bulk-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>

          {error ? (
            <p className="sm:col-span-2 text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          {successCount != null && successCount > 0 ? (
            <p
              className="sm:col-span-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-950"
              role="status"
            >
              Added {successCount} Amazon product
              {successCount === 1 ? "" : "s"} to the catalog
              {detailsCount > 0 || fallbackCount > 0
                ? ` (${detailsCount} with full details, ${fallbackCount} ASIN fallback)`
                : ""}
              .{" "}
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

          <div className="sm:col-span-2">
            <Button
              type="submit"
              disabled={saving}
              className="h-11 w-full gap-2 sm:w-auto"
            >
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ListPlus className="size-4" />
              )}
              {saving ? "Fetching & adding…" : "Bulk add Amazon products"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
