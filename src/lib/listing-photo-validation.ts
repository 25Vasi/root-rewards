/**
 * Client-side listing photo validation + compression helpers.
 * Listings store images as data URLs (same approach as existing hire photos /
 * profile previews) — Firebase Storage is configured in env but unused for
 * catalog images today.
 */

export const MAX_LISTING_PHOTOS = 4;

/** Raw file size cap before we attempt compression. */
export const LISTING_PHOTO_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Soft cap on stored data URL length after compression.
 * Kept well under Firestore’s 1 MiB document limit so a shop application can
 * hold several listings with hero images (gallery stays local-only).
 */
export const LISTING_PHOTO_MAX_DATA_URL_CHARS = 400_000;

/** Alias used by durable write path / tests. */
export const LISTING_PHOTO_DURABLE_MAX_CHARS = LISTING_PHOTO_MAX_DATA_URL_CHARS;

export const LISTING_PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/gif";

export const LISTING_PHOTO_ACCEPT_ATTR = "image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif";

const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

export function isAllowedListingPhotoType(mime: string): boolean {
  return ALLOWED_TYPES.has(String(mime || "").toLowerCase().trim());
}

export type ListingPhotoValidationOk = { ok: true };
export type ListingPhotoValidationErr = { ok: false; error: string };
export type ListingPhotoValidationResult =
  | ListingPhotoValidationOk
  | ListingPhotoValidationErr;

export function validateListingPhotoFile(file: {
  type: string;
  size: number;
  name?: string;
}): ListingPhotoValidationResult {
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

export function validateListingPhotoBatch(input: {
  existingCount: number;
  incomingCount: number;
  max?: number;
}): ListingPhotoValidationResult {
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

export function validateListingPhotoDataUrl(
  dataUrl: string
): ListingPhotoValidationResult {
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

/**
 * Resolve the marketplace card image: uploaded photos win, then Image URL,
 * then any previously saved image. Keeps older URL-only listings intact.
 */
export function resolveListingHeroImage(input: {
  uploadedUrls: string[];
  imageUrl?: string;
  existingImageUrl?: string;
}): string | undefined {
  const fromUpload = input.uploadedUrls.find((u) => String(u ?? "").trim());
  if (fromUpload) return fromUpload.trim();
  const fromField = String(input.imageUrl ?? "").trim();
  if (fromField) return fromField;
  const existing = String(input.existingImageUrl ?? "").trim();
  return existing || undefined;
}

/** Resize / JPEG-compress a File into a data URL suitable for listing storage. */
export async function fileToListingDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not prepare the listing photo.");
    }

    const maxEdgePasses = [1200, 900, 700, 520];
    let dataUrl = "";
    for (const edge of maxEdgePasses) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(bitmap, 0, 0, w, h);
      let quality = edge >= 900 ? 0.78 : 0.68;
      dataUrl = canvas.toDataURL("image/jpeg", quality);
      while (
        dataUrl.length > LISTING_PHOTO_MAX_DATA_URL_CHARS &&
        quality > 0.4
      ) {
        quality -= 0.08;
        dataUrl = canvas.toDataURL("image/jpeg", quality);
      }
      if (dataUrl.length <= LISTING_PHOTO_MAX_DATA_URL_CHARS) break;
    }
    return dataUrl;
  } finally {
    bitmap.close();
  }
}
