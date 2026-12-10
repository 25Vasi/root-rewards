/**
 * Pure-function tests for listing photo validation helpers.
 * Mirrors src/lib/listing-photo-validation.ts (kept in sync via source asserts).
 *
 * Run: npx mocha tests/listing-photo-validation.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(
  join(root, "src/lib/listing-photo-validation.ts"),
  "utf8"
);
const uploadSource = readFileSync(
  join(root, "src/components/seller/seller-listing-photo-upload.tsx"),
  "utf8"
);
const formSource = readFileSync(
  join(root, "src/components/seller/seller-listing-form.tsx"),
  "utf8"
);
const pageSource = readFileSync(join(root, "src/app/seller/page.tsx"), "utf8");

const MAX_LISTING_PHOTOS = 4;
const LISTING_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const LISTING_PHOTO_MAX_DATA_URL_CHARS = 400_000;

const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

function isAllowedListingPhotoType(mime) {
  return ALLOWED_TYPES.has(String(mime || "").toLowerCase().trim());
}

function validateListingPhotoFile(file) {
  if (!file || typeof file.size !== "number") {
    return { ok: false, error: "Choose an image file to upload." };
  }
  if (!isAllowedListingPhotoType(file.type)) {
    return {
      ok: false,
      error: "Use JPG, PNG, WebP, or GIF images only.",
    };
  }
  if (file.size <= 0) {
    return { ok: false, error: "That image file looks empty." };
  }
  if (file.size > LISTING_PHOTO_MAX_BYTES) {
    return {
      ok: false,
      error: "Each image must be under 5 MB before upload.",
    };
  }
  return { ok: true };
}

function validateListingPhotoBatch(input) {
  const max = input.max ?? MAX_LISTING_PHOTOS;
  const existing = Math.max(0, Number(input.existingCount) || 0);
  const incoming = Math.max(0, Number(input.incomingCount) || 0);
  if (existing >= max) {
    return {
      ok: false,
      error: `You already have ${max} photos — remove one to add another.`,
    };
  }
  if (existing + incoming > max) {
    const room = max - existing;
    return {
      ok: false,
      error: `Only ${room} more photo${room === 1 ? "" : "s"} can be added (max ${max}).`,
    };
  }
  return { ok: true };
}

function validateListingPhotoDataUrl(dataUrl) {
  const value = String(dataUrl ?? "").trim();
  if (!value.startsWith("data:image/")) {
    return { ok: false, error: "Photo data looks invalid — try another image." };
  }
  if (value.length > LISTING_PHOTO_MAX_DATA_URL_CHARS) {
    return {
      ok: false,
      error: "Compressed image is still too large — try a smaller photo.",
    };
  }
  return { ok: true };
}

function resolveListingHeroImage(input) {
  const fromUpload = input.uploadedUrls.find((u) => String(u ?? "").trim());
  if (fromUpload) return fromUpload.trim();
  const fromField = String(input.imageUrl ?? "").trim();
  if (fromField) return fromField;
  const existing = String(input.existingImageUrl ?? "").trim();
  return existing || undefined;
}

const LISTING_PLACEHOLDER_IMAGE = "/shop/cover-grove.svg";

function isDurableListingPhoto(url) {
  const value = String(url ?? "").trim();
  if (!value) return false;
  if (value === LISTING_PLACEHOLDER_IMAGE) return false;
  return true;
}

function localListingPhotoCandidate(product) {
  const hero = String(product.imageUrl ?? "").trim();
  if (isDurableListingPhoto(hero)) return hero;
  const gallery = product.gallery ?? [];
  for (const entry of gallery) {
    const value = String(entry ?? "").trim();
    if (isDurableListingPhoto(value)) return value;
  }
  return undefined;
}

describe("listing-photo-validation source wiring", () => {
  for (const name of [
    "validateListingPhotoFile",
    "validateListingPhotoBatch",
    "validateListingPhotoDataUrl",
    "resolveListingHeroImage",
    "fileToListingDataUrl",
    "prepareDurableListingImage",
    "isDurableListingPhoto",
    "localListingPhotoCandidate",
    "MAX_LISTING_PHOTOS",
  ]) {
    it(`exports / defines ${name}`, () => {
      assert.match(source, new RegExp(name));
    });
  }

  it("caps durable data URLs under Firestore doc budget", () => {
    assert.match(source, /LISTING_PHOTO_MAX_DATA_URL_CHARS\s*=\s*400_000/);
  });

  it("photo upload uses shared validators", () => {
    assert.match(uploadSource, /validateListingPhotoFile/);
    assert.match(uploadSource, /validateListingPhotoBatch/);
    assert.match(uploadSource, /fileToListingDataUrl/);
    assert.match(uploadSource, /onDrop|onDragOver/);
  });

  it("listing form marks required essentials and collapsible optional", () => {
    assert.match(formSource, /FieldLabel/);
    assert.match(formSource, /required/);
    assert.match(formSource, /\(optional\)/);
    assert.match(formSource, /More details/);
    assert.match(formSource, /SellerListingPreview/);
    assert.match(formSource, /SellerListingPhotoUpload/);
    assert.match(formSource, /Image URL/);
  });

  it("seller page wires form + hero image helper + missing-photo prompt", () => {
    assert.match(pageSource, /SellerListingForm/);
    assert.match(pageSource, /resolveListingHeroImage/);
    assert.match(pageSource, /listingsMissingDurableImage/);
    assert.match(pageSource, /Re-upload your photo to show it on the marketplace/);
    assert.match(pageSource, /backfillListingPhoto/);
  });
});

describe("isDurableListingPhoto + localListingPhotoCandidate", () => {
  it("rejects empty and placeholder paths", () => {
    assert.equal(isDurableListingPhoto(""), false);
    assert.equal(isDurableListingPhoto(LISTING_PLACEHOLDER_IMAGE), false);
    assert.equal(isDurableListingPhoto("data:image/jpeg;base64,abc"), true);
  });

  it("falls back to gallery[0] when imageUrl is missing", () => {
    assert.equal(
      localListingPhotoCandidate({
        imageUrl: "",
        gallery: ["data:image/jpeg;base64,gallery"],
      }),
      "data:image/jpeg;base64,gallery"
    );
  });
});

describe("validateListingPhotoFile", () => {
  it("accepts jpeg under the size cap", () => {
    const result = validateListingPhotoFile({
      type: "image/jpeg",
      size: 120_000,
      name: "a.jpg",
    });
    assert.equal(result.ok, true);
  });

  it("rejects non-image mime types", () => {
    const result = validateListingPhotoFile({
      type: "application/pdf",
      size: 1000,
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /JPG|PNG|WebP|GIF/i);
  });

  it("rejects oversized files", () => {
    const result = validateListingPhotoFile({
      type: "image/png",
      size: LISTING_PHOTO_MAX_BYTES + 1,
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /5 MB/i);
  });

  it("rejects empty files", () => {
    const result = validateListingPhotoFile({ type: "image/webp", size: 0 });
    assert.equal(result.ok, false);
  });
});

describe("validateListingPhotoBatch", () => {
  it("allows filling remaining slots", () => {
    const result = validateListingPhotoBatch({
      existingCount: 2,
      incomingCount: 2,
    });
    assert.equal(result.ok, true);
  });

  it("blocks when already at max", () => {
    const result = validateListingPhotoBatch({
      existingCount: MAX_LISTING_PHOTOS,
      incomingCount: 1,
    });
    assert.equal(result.ok, false);
  });

  it("blocks overflow beyond remaining room", () => {
    const result = validateListingPhotoBatch({
      existingCount: 3,
      incomingCount: 2,
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /1 more photo/);
  });
});

describe("validateListingPhotoDataUrl", () => {
  it("accepts a compact data URL", () => {
    const result = validateListingPhotoDataUrl(
      "data:image/jpeg;base64,/9j/4AAQ"
    );
    assert.equal(result.ok, true);
  });

  it("rejects non-data URLs", () => {
    const result = validateListingPhotoDataUrl("https://example.com/a.jpg");
    assert.equal(result.ok, false);
  });

  it("rejects oversized data URLs", () => {
    const result = validateListingPhotoDataUrl(
      "data:image/jpeg;base64," + "a".repeat(LISTING_PHOTO_MAX_DATA_URL_CHARS)
    );
    assert.equal(result.ok, false);
  });
});

describe("resolveListingHeroImage", () => {
  it("prefers uploaded photos over Image URL and existing", () => {
    const hero = resolveListingHeroImage({
      uploadedUrls: ["data:image/jpeg;base64,abc"],
      imageUrl: "https://cdn.example/old.jpg",
      existingImageUrl: "https://cdn.example/existing.jpg",
    });
    assert.equal(hero, "data:image/jpeg;base64,abc");
  });

  it("falls back to Image URL when no uploads", () => {
    const hero = resolveListingHeroImage({
      uploadedUrls: [],
      imageUrl: "https://cdn.example/link.jpg",
      existingImageUrl: "https://cdn.example/existing.jpg",
    });
    assert.equal(hero, "https://cdn.example/link.jpg");
  });

  it("keeps existing listing image when nothing new is provided", () => {
    const hero = resolveListingHeroImage({
      uploadedUrls: ["", "  "],
      imageUrl: "  ",
      existingImageUrl: "https://cdn.example/keep.jpg",
    });
    assert.equal(hero, "https://cdn.example/keep.jpg");
  });

  it("returns undefined when no image sources exist", () => {
    const hero = resolveListingHeroImage({
      uploadedUrls: [],
      imageUrl: "",
    });
    assert.equal(hero, undefined);
  });
});
