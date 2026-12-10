"use client";

import { ChevronDown, Leaf, Tags, X } from "lucide-react";
import { useMemo, useState } from "react";

import {
  SellerListingPhotoUpload,
  type ListingPhoto,
} from "@/components/seller/seller-listing-photo-upload";
import { SellerListingPreview } from "@/components/seller/seller-listing-preview";
import { Button } from "@/components/ui/button";
import {
  categoriesForListingType,
  DELIVERY_MODE_LABELS,
} from "@/lib/listing-categories";
import { resolveListingHeroImage } from "@/lib/listing-photo-validation";
import type { ListingType, ServiceDeliveryMode } from "@/types";

export type SellerListingFormState = {
  listingType: ListingType;
  name: string;
  subtitle: string;
  description: string;
  category: string;
  tags: string[];
  tagInput: string;
  price: string;
  ecoScore: string;
  stock: string;
  materials: string;
  madeIn: string;
  careNotes: string;
  fitGuide: string;
  dimensions: string;
  includeSizeChart: boolean;
  sizeChartNote: string;
  duration: string;
  hireTerms: string;
  deliveryMode: ServiceDeliveryMode;
  availabilityNote: string;
  imageUrl: string;
  vehicleMake: string;
  vehicleModel: string;
  vehicleYear: string;
  oemNote: string;
};

function FieldLabel({
  children,
  htmlFor,
  optional = false,
  required = false,
}: {
  children: React.ReactNode;
  htmlFor?: string;
  optional?: boolean;
  required?: boolean;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-1.5 block text-sm font-medium text-foreground"
    >
      {children}
      {required ? (
        <span className="text-destructive" aria-hidden>
          {" "}
          *
        </span>
      ) : null}
      {optional ? (
        <span className="font-normal text-foreground/70"> (optional)</span>
      ) : null}
    </label>
  );
}

function FieldHint({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
      {children}
    </p>
  );
}

const inputClass =
  "w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm";

type SellerListingFormProps = {
  form: SellerListingFormState;
  setForm: React.Dispatch<React.SetStateAction<SellerListingFormState>>;
  listingPhotos: ListingPhoto[];
  setListingPhotos: (photos: ListingPhoto[]) => void;
  editingId: string | null;
  onSubmit: (e: React.FormEvent) => void | Promise<void>;
  onCancel: () => void;
  addTagFromInput: () => void;
  removeTag: (tag: string) => void;
  defaultCategoryFor: (listingType: ListingType) => string;
  submitError?: string | null;
  submitting?: boolean;
};

export function SellerListingForm({
  form,
  setForm,
  listingPhotos,
  setListingPhotos,
  editingId,
  onSubmit,
  onCancel,
  addTagFromInput,
  removeTag,
  defaultCategoryFor,
  submitError = null,
  submitting = false,
}: SellerListingFormProps) {
  const [moreOpen, setMoreOpen] = useState(false);

  const previewImage = useMemo(
    () =>
      resolveListingHeroImage({
        uploadedUrls: listingPhotos.map((p) => p.previewUrl),
        imageUrl: form.imageUrl,
      }),
    [listingPhotos, form.imageUrl]
  );

  const submitLabel = editingId
    ? "Save changes"
    : form.listingType === "service"
      ? "List service"
      : form.listingType === "rental"
        ? "List hire item"
        : "List product";

  return (
    <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
      <fieldset className="sm:col-span-2">
        <legend className="mb-2 text-sm font-medium text-foreground">
          Listing type
          <span className="text-destructive" aria-hidden>
            {" "}
            *
          </span>
        </legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(
            [
              {
                value: "product" as const,
                label: "Product",
                hint: "Physical or digital goods",
              },
              {
                value: "rental" as const,
                label: "Hire / rent",
                hint: "Gear, kits, equipment…",
              },
              {
                value: "service" as const,
                label: "Service",
                hint: "Legal, consulting, workshops…",
              },
            ] as const
          ).map((opt) => (
            <label
              key={opt.value}
              className={`cursor-pointer rounded-xl border px-3 py-3 text-sm transition-colors ${
                form.listingType === opt.value
                  ? "border-primary bg-primary/5 text-primary"
                  : "border-input bg-background hover:bg-muted/40"
              }`}
            >
              <input
                type="radio"
                name="listingType"
                value={opt.value}
                checked={form.listingType === opt.value}
                onChange={() =>
                  setForm((f) => ({
                    ...f,
                    listingType: opt.value,
                    category: defaultCategoryFor(opt.value),
                    includeSizeChart: false,
                    stock:
                      opt.value === "product" ? f.stock || "25" : "1",
                  }))
                }
                className="sr-only"
              />
              <span className="block font-medium">{opt.label}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {opt.hint}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="sm:col-span-2">
        <FieldLabel htmlFor="listing-title" required>
          Title
        </FieldLabel>
        <input
          id="listing-title"
          required
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          placeholder={
            form.listingType === "service"
              ? "e.g. Solo Founder Legal Hour"
              : form.listingType === "rental"
                ? "e.g. Family Tent Weekend Hire"
                : "e.g. Bamboo Travel Cutlery Set"
          }
          className={inputClass}
        />
      </div>

      <div>
        <FieldLabel htmlFor="listing-category" required>
          Category
        </FieldLabel>
        <select
          id="listing-category"
          value={form.category}
          onChange={(e) => {
            const category = e.target.value;
            setForm((f) => ({
              ...f,
              category,
              includeSizeChart:
                f.listingType === "product" && category === "Apparel"
                  ? true
                  : f.includeSizeChart,
            }));
          }}
          className={inputClass}
        >
          {categoriesForListingType(form.listingType).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div>
        <FieldLabel htmlFor="listing-price" required>
          Price (£)
        </FieldLabel>
        <input
          id="listing-price"
          required
          type="number"
          min="0"
          step="0.01"
          value={form.price}
          onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
          placeholder="24.00"
          className={inputClass}
        />
      </div>

      <div className="sm:col-span-2">
        <FieldLabel htmlFor="listing-description" required>
          Description
        </FieldLabel>
        <textarea
          id="listing-description"
          required
          rows={4}
          value={form.description}
          onChange={(e) =>
            setForm((f) => ({
              ...f,
              description: e.target.value,
            }))
          }
          placeholder={
            form.listingType === "service"
              ? "What’s included, who it’s for, and how the session works."
              : "Who it’s for, how it feels, what makes it last — rich detail reduces returns."
          }
          className={inputClass}
        />
      </div>

      <div className="sm:col-span-2">
        <SellerListingPhotoUpload
          photos={listingPhotos}
          onChange={setListingPhotos}
          label={
            form.listingType === "rental"
              ? "Hire listing photos"
              : form.listingType === "service"
                ? "Service photos"
                : "Product photos"
          }
          hint="Add up to 4 images (JPG, PNG, WebP, GIF). The first is the Marketplace thumbnail. Drag & drop or browse."
          optional
        />
      </div>

      <div className="sm:col-span-2">
        <FieldLabel htmlFor="listing-image-url" optional>
          Image URL
        </FieldLabel>
        <input
          id="listing-image-url"
          type="text"
          inputMode="url"
          value={form.imageUrl}
          onChange={(e) =>
            setForm((f) => ({
              ...f,
              imageUrl: e.target.value,
            }))
          }
          placeholder="https://… — secondary if you prefer a link instead of upload"
          className={inputClass}
        />
        <FieldHint>
          Optional fallback when you don’t upload a file. Uploaded photos take
          priority for the Marketplace card.
        </FieldHint>
      </div>

      <div className="sm:col-span-2">
        <button
          type="button"
          onClick={() => setMoreOpen((o) => !o)}
          aria-expanded={moreOpen}
          className="flex w-full items-center justify-between gap-3 rounded-xl border border-border/70 bg-secondary/20 px-3.5 py-3 text-left text-sm font-medium text-foreground transition-colors hover:bg-secondary/35"
        >
          <span>
            More details{" "}
            <span className="font-normal text-foreground/70">(optional)</span>
          </span>
          <ChevronDown
            className={`size-4 shrink-0 text-muted-foreground transition-transform ${
              moreOpen ? "rotate-180" : ""
            }`}
          />
        </button>
      </div>

      {moreOpen ? (
        <>
          <div className="sm:col-span-2">
            <FieldLabel htmlFor="listing-subtitle" optional>
              Subtitle
            </FieldLabel>
            <input
              id="listing-subtitle"
              value={form.subtitle}
              onChange={(e) =>
                setForm((f) => ({ ...f, subtitle: e.target.value }))
              }
              placeholder={
                form.listingType === "service"
                  ? "Who it’s for and what they leave with"
                  : form.listingType === "rental"
                    ? "Who it’s for and what’s included"
                    : "Short line that highlights the eco benefit"
              }
              className={inputClass}
            />
          </div>

          <div className="sm:col-span-2">
            <FieldLabel optional>
              <span className="inline-flex items-center gap-1.5">
                <Tags className="size-3.5" />
                Keywords / tags
              </span>
            </FieldLabel>
            <div className="flex flex-wrap gap-1.5 rounded-lg border border-input bg-background px-2 py-2">
              {form.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => removeTag(tag)}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900 hover:bg-emerald-200"
                >
                  {tag}
                  <X className="size-3" />
                </button>
              ))}
              <input
                value={form.tagInput}
                onChange={(e) =>
                  setForm((f) => ({ ...f, tagInput: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    addTagFromInput();
                  }
                }}
                onBlur={addTagFromInput}
                placeholder={
                  form.tags.length
                    ? "Add another…"
                    : form.listingType === "service"
                      ? "legal, remote, workshop…"
                      : form.listingType === "rental"
                        ? "camping, weekend, family…"
                        : "bamboo, zero waste, organic…"
                }
                className="min-w-[10rem] flex-1 bg-transparent px-1 py-0.5 text-sm outline-none"
              />
            </div>
            <FieldHint>Press Enter or comma to add. Up to 12 tags.</FieldHint>
          </div>

          <div>
            <FieldLabel htmlFor="listing-eco" optional>
              Eco score (0–100)
            </FieldLabel>
            <div className="flex items-center gap-3">
              <input
                id="listing-eco"
                type="range"
                min="0"
                max="100"
                value={form.ecoScore}
                onChange={(e) =>
                  setForm((f) => ({ ...f, ecoScore: e.target.value }))
                }
                className="w-full accent-emerald-700"
              />
              <input
                type="number"
                min="0"
                max="100"
                value={form.ecoScore}
                onChange={(e) =>
                  setForm((f) => ({ ...f, ecoScore: e.target.value }))
                }
                className="w-16 rounded-lg border border-input bg-background px-2 py-2 text-center text-sm tabular-nums"
              />
            </div>
            <FieldHint>
              Higher scores signal stronger sustainability credentials.
            </FieldHint>
          </div>

          <div>
            <FieldLabel htmlFor="listing-stock" optional>
              {form.listingType === "service"
                ? "Bookable slots"
                : form.listingType === "rental"
                  ? "Units available"
                  : "Stock"}
            </FieldLabel>
            <input
              id="listing-stock"
              type="number"
              min="0"
              value={form.stock}
              onChange={(e) =>
                setForm((f) => ({ ...f, stock: e.target.value }))
              }
              className={inputClass}
            />
          </div>

          {form.listingType === "product" && (
            <>
              <div>
                <FieldLabel htmlFor="listing-vehicle-make" optional>
                  Vehicle make
                </FieldLabel>
                <input
                  id="listing-vehicle-make"
                  type="text"
                  value={form.vehicleMake}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      vehicleMake: e.target.value,
                    }))
                  }
                  placeholder="e.g. Ford"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-vehicle-model" optional>
                  Vehicle model
                </FieldLabel>
                <input
                  id="listing-vehicle-model"
                  type="text"
                  value={form.vehicleModel}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      vehicleModel: e.target.value,
                    }))
                  }
                  placeholder="e.g. Focus"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-vehicle-year" optional>
                  Year
                </FieldLabel>
                <input
                  id="listing-vehicle-year"
                  type="text"
                  value={form.vehicleYear}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      vehicleYear: e.target.value,
                    }))
                  }
                  placeholder="e.g. 2012–2018"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-oem" optional>
                  OEM / part note
                </FieldLabel>
                <input
                  id="listing-oem"
                  type="text"
                  value={form.oemNote}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      oemNote: e.target.value,
                    }))
                  }
                  placeholder="OEM number or cross-ref"
                  className={inputClass}
                />
              </div>
            </>
          )}

          {form.listingType === "service" && (
            <>
              <div>
                <FieldLabel htmlFor="listing-duration" optional>
                  Duration
                </FieldLabel>
                <input
                  id="listing-duration"
                  value={form.duration}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      duration: e.target.value,
                    }))
                  }
                  placeholder="e.g. 60 min, half day"
                  className={inputClass}
                />
              </div>
              <div>
                <FieldLabel htmlFor="listing-delivery" optional>
                  Delivery
                </FieldLabel>
                <select
                  id="listing-delivery"
                  value={form.deliveryMode}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      deliveryMode: e.target.value as ServiceDeliveryMode,
                    }))
                  }
                  className={inputClass}
                >
                  {(
                    Object.keys(DELIVERY_MODE_LABELS) as ServiceDeliveryMode[]
                  ).map((mode) => (
                    <option key={mode} value={mode}>
                      {DELIVERY_MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-availability" optional>
                  Availability note
                </FieldLabel>
                <input
                  id="listing-availability"
                  value={form.availabilityNote}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      availabilityNote: e.target.value,
                    }))
                  }
                  placeholder="e.g. Tue–Thu mornings · confirm within 24h"
                  className={inputClass}
                />
              </div>
            </>
          )}

          {form.listingType === "rental" && (
            <>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-hire-period" optional>
                  Hire period
                </FieldLabel>
                <input
                  id="listing-hire-period"
                  value={form.duration}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      duration: e.target.value,
                    }))
                  }
                  placeholder='e.g. "weekend" / "per day" / "Fri–Mon"'
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-hire-terms" optional>
                  Terms
                </FieldLabel>
                <textarea
                  id="listing-hire-terms"
                  rows={5}
                  maxLength={4000}
                  value={form.hireTerms}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      hireTerms: e.target.value,
                    }))
                  }
                  placeholder="Collect, return, and deposit terms for this hire. Leave blank to use the Lea Valley lines."
                  className={inputClass}
                />
              </div>
            </>
          )}

          <div className="sm:col-span-2">
            <FieldLabel htmlFor="listing-materials" optional>
              {form.listingType === "service" || form.listingType === "rental"
                ? "What’s included"
                : "Materials"}
            </FieldLabel>
            <input
              id="listing-materials"
              value={form.materials}
              onChange={(e) =>
                setForm((f) => ({ ...f, materials: e.target.value }))
              }
              placeholder={
                form.listingType === "service"
                  ? "e.g. Written summary + checklist PDF"
                  : form.listingType === "rental"
                    ? "e.g. Tent, pegs, groundsheet, carry bag"
                    : "e.g. 55% organic hemp / 45% organic cotton"
              }
              className={inputClass}
            />
          </div>

          <div>
            <FieldLabel htmlFor="listing-made-in" optional>
              {form.listingType === "service"
                ? "Based in / coverage"
                : "Made in"}
            </FieldLabel>
            <input
              id="listing-made-in"
              value={form.madeIn}
              onChange={(e) =>
                setForm((f) => ({ ...f, madeIn: e.target.value }))
              }
              placeholder={
                form.listingType === "service"
                  ? "e.g. Austin, TX (remote nationwide)"
                  : "e.g. Portugal"
              }
              className={inputClass}
            />
          </div>

          {form.listingType === "product" && (
            <>
              <div>
                <FieldLabel htmlFor="listing-dimensions" optional>
                  Dimensions
                </FieldLabel>
                <input
                  id="listing-dimensions"
                  value={form.dimensions}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, dimensions: e.target.value }))
                  }
                  placeholder="e.g. 38 × 42 cm · 12 L"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-care" optional>
                  Care instructions
                </FieldLabel>
                <textarea
                  id="listing-care"
                  rows={2}
                  value={form.careNotes}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, careNotes: e.target.value }))
                  }
                  placeholder="Wash, dry, store — be specific to avoid damage returns."
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <FieldLabel htmlFor="listing-fit" optional>
                  Fit guide
                </FieldLabel>
                <textarea
                  id="listing-fit"
                  rows={2}
                  value={form.fitGuide}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, fitGuide: e.target.value }))
                  }
                  placeholder="Who it fits, model height/size, whether to size up or down…"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2 rounded-xl border border-border/70 bg-secondary/20 p-3.5">
                <label className="flex items-start gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    checked={form.includeSizeChart}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        includeSizeChart: e.target.checked,
                      }))
                    }
                    className="mt-1 accent-emerald-700"
                  />
                  <span>
                    <span className="font-medium text-primary">
                      Include EU / UK / US size chart{" "}
                      <span className="font-normal text-foreground/70">
                        (optional)
                      </span>
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      Recommended for apparel. Shows a standard conversion table
                      on the product page.
                    </span>
                  </span>
                </label>
                {form.includeSizeChart && (
                  <input
                    value={form.sizeChartNote}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        sizeChartNote: e.target.value,
                      }))
                    }
                    placeholder="Size note: e.g. True to size — size up for a relaxed fit"
                    className={`mt-3 ${inputClass}`}
                  />
                )}
              </div>
            </>
          )}
        </>
      ) : null}

      <SellerListingPreview
        listingType={form.listingType}
        name={form.name}
        subtitle={form.subtitle}
        description={form.description}
        category={form.category}
        price={form.price}
        ecoScore={form.ecoScore}
        imageUrl={previewImage}
      />

      {submitError ? (
        <div
          role="alert"
          className="sm:col-span-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          <p className="font-medium">Listing not saved</p>
          <p className="mt-1 text-destructive/90">{submitError}</p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" className="gap-1.5" disabled={submitting}>
          <Leaf className="size-4" />
          {submitting ? "Saving…" : submitLabel}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={submitting}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
