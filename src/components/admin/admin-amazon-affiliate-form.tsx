"use client";

import { ExternalLink, Loader2, ShoppingBag } from "lucide-react";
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
  extractAsinFromAmazonUrl,
  isAmazonShortLink,
  isBareAmazonAsin,
} from "@/lib/amazon-affiliate";
import { formatAmazonDuplicateSaveMessage } from "@/lib/amazon-duplicate";
import { isFirebaseClientConfigured } from "@/lib/firebase/config";
import {
  AMAZON_IMPORT_CATEGORIES,
  defaultCategoryFor,
} from "@/lib/listing-categories";

type AmazonFormState = {
  name: string;
  price: string;
  amazonAffiliateUrl: string;
  imageUrl: string;
  category: string;
  description: string;
  ecoScore: string;
};

const emptyForm = (): AmazonFormState => ({
  name: "",
  price: "",
  amazonAffiliateUrl: "",
  imageUrl: "",
  category: defaultCategoryFor("product"),
  description: "",
  ecoScore: "",
});

export type AdminAmazonAffiliateFormProps = {
  onSaved: (product: AdminCatalogProduct) => void | Promise<void>;
};

/**
 * Compact admin-only form to add an Amazon affiliate listing to the same
 * marketplace catalog as other products (Firestore `products` + click tracking).
 */
export function AdminAmazonAffiliateForm({
  onSaved,
}: AdminAmazonAffiliateFormProps) {
  const { user } = useAuth();
  const [form, setForm] = useState<AmazonFormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const categories = AMAZON_IMPORT_CATEGORIES;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const name = form.name.trim();
    const amazonAffiliateUrl = form.amazonAffiliateUrl.trim();
    const imageUrl = form.imageUrl.trim();
    const category = form.category.trim() || defaultCategoryFor("product");
    const price = Number(form.price);
    const ecoRaw = form.ecoScore.trim();
    const ecoParsed = Number(ecoRaw);
    const ecoScore =
      ecoRaw === "" || !Number.isFinite(ecoParsed)
        ? 90
        : Math.min(100, Math.max(0, ecoParsed));

    if (!name) {
      setError("Product name is required.");
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setError("Enter a valid price (0 or more).");
      return;
    }
    if (!amazonAffiliateUrl) {
      setError("Amazon affiliate URL is required.");
      return;
    }
    if (!imageUrl) {
      setError("Image URL is required.");
      return;
    }

    setSaving(true);
    try {
      let amazonAsin =
        extractAsinFromAmazonUrl(amazonAffiliateUrl) ||
        (isBareAmazonAsin(amazonAffiliateUrl)
          ? amazonAffiliateUrl.trim().toUpperCase()
          : null);
      if (!amazonAsin && isAmazonShortLink(amazonAffiliateUrl) && user?.email) {
        try {
          const res = await fetch("/api/admin/amazon-product", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-admin-email": user.email,
            },
            body: JSON.stringify({ url: amazonAffiliateUrl }),
          });
          if (res.ok) {
            const payload = (await res.json()) as { asin?: string | null };
            amazonAsin = payload.asin?.trim() || null;
          }
        } catch {
          amazonAsin = amazonAsin;
        }
      }

      const result = await saveAdminCatalogProduct(
        {
          name,
          category,
          price,
          ecoScore,
          stock: null,
          description: form.description.trim(),
          listingType: "product",
          commerceType: "affiliate",
          amazonAffiliateUrl,
          amazonAsin: amazonAsin || undefined,
          imageUrl,
          amazonAvailable: null,
        },
        { adminEmail: user?.email }
      );

      if (result.persist !== "firestore" && isFirebaseClientConfigured()) {
        throw new Error(
          "Save did not confirm Firestore write. Check the console and try again."
        );
      }

      await onSaved(result.product);
      setForm(emptyForm());
      const duplicateCopy = formatAmazonDuplicateSaveMessage({
        action: result.duplicateAction ?? "created",
        name: result.product.name,
      });
      setSuccess(
        result.persist === "firestore"
          ? duplicateCopy
          : result.warning
            ? `${duplicateCopy} ${result.warning}`
            : `${duplicateCopy} Saved on this device.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save Amazon product."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="border-primary/20" id="admin-amazon-affiliate-form">
      <CardHeader className="pb-3">
        <CardTitle className="font-heading flex items-center gap-2 text-lg">
          <ShoppingBag className="size-4 text-emerald-800" />
          Add Amazon affiliate product
        </CardTitle>
        <CardDescription>
          Simple listing for Shop Amazon. Required fields below — description
          and eco score are optional. Uses the same catalog and Amazon click
          tracking as other affiliate products.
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
              htmlFor="amazon-product-name"
              className="mb-1 block text-xs font-medium text-muted-foreground"
            >
              Product name
            </label>
            <Input
              id="amazon-product-name"
              required
              value={form.name}
              onChange={(e) =>
                setForm((f) => ({ ...f, name: e.target.value }))
              }
              placeholder="e.g. Bamboo toothbrush set"
              autoComplete="off"
              className="h-11"
            />
          </div>

          <div>
            <label
              htmlFor="amazon-product-price"
              className="mb-1 block text-xs font-medium text-muted-foreground"
            >
              Price (£)
            </label>
            <Input
              id="amazon-product-price"
              required
              type="number"
              min="0"
              step="0.01"
              value={form.price}
              onChange={(e) =>
                setForm((f) => ({ ...f, price: e.target.value }))
              }
              placeholder="12.99"
              className="h-11"
            />
          </div>

          <div>
            <label
              htmlFor="amazon-product-category"
              className="mb-1 block text-xs font-medium text-muted-foreground"
            >
              Category
            </label>
            <select
              id="amazon-product-category"
              required
              value={form.category}
              onChange={(e) =>
                setForm((f) => ({ ...f, category: e.target.value }))
              }
              className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="amazon-affiliate-url"
              className="mb-1 block text-xs font-medium text-muted-foreground"
            >
              Amazon affiliate URL
            </label>
            <Input
              id="amazon-affiliate-url"
              required
              type="url"
              inputMode="url"
              autoComplete="off"
              value={form.amazonAffiliateUrl}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  amazonAffiliateUrl: e.target.value,
                }))
              }
              placeholder="https://www.amazon.co.uk/dp/…?tag=forestbuddies-21"
              className="h-11"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="amazon-image-url"
              className="mb-1 block text-xs font-medium text-muted-foreground"
            >
              Image URL
            </label>
            <Input
              id="amazon-image-url"
              required
              type="url"
              inputMode="url"
              autoComplete="off"
              value={form.imageUrl}
              onChange={(e) =>
                setForm((f) => ({ ...f, imageUrl: e.target.value }))
              }
              placeholder="https://…"
              className="h-11"
            />
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="amazon-description"
              className="mb-1 block text-xs font-medium text-muted-foreground"
            >
              Short description{" "}
              <span className="font-normal">(optional)</span>
            </label>
            <textarea
              id="amazon-description"
              rows={2}
              value={form.description}
              onChange={(e) =>
                setForm((f) => ({ ...f, description: e.target.value }))
              }
              placeholder="One or two sentences for the marketplace card"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="amazon-eco-score"
              className="mb-1 block text-xs font-medium text-muted-foreground"
            >
              Eco score{" "}
              <span className="font-normal">(optional, default 90)</span>
            </label>
            <Input
              id="amazon-eco-score"
              type="number"
              min="0"
              max="100"
              value={form.ecoScore}
              onChange={(e) =>
                setForm((f) => ({ ...f, ecoScore: e.target.value }))
              }
              placeholder="90"
              className="h-11"
            />
          </div>

          {error ? (
            <p
              className="sm:col-span-2 text-sm text-destructive"
              role="alert"
            >
              {error}
            </p>
          ) : null}
          {success ? (
            <p
              className="sm:col-span-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-950"
              role="status"
            >
              {success}{" "}
              <a
                href="/marketplace"
                className="inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"
              >
                Open marketplace
                <ExternalLink className="size-3" />
              </a>
            </p>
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
                <ShoppingBag className="size-4" />
              )}
              {saving ? "Saving…" : "Add Amazon product"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
