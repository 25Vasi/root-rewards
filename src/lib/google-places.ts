import "server-only";

import {
  milesBetween,
  type GeoPoint,
  type NearbyStore,
  googleMapsDirectionsUrl,
  googleMapsSearchUrl,
} from "@/lib/local-commerce";

const PLACES_TEXT_URL = "https://places.googleapis.com/v1/places:searchText";
const PLACES_NEARBY_URL =
  "https://places.googleapis.com/v1/places:searchNearby";

export type GooglePlacesStatus =
  | "ok"
  | "not_configured"
  | "error"
  | "zero_results";

export type GooglePlacesSearchResult = {
  stores: NearbyStore[];
  status: GooglePlacesStatus;
  /** Sanitized technical detail for logs / API — never includes the API key */
  errorDetail?: string;
};

export function isGooglePlacesConfigured(): boolean {
  return Boolean(process.env.GOOGLE_MAPS_API_KEY?.trim());
}

/** Strip secrets from error text before logging or returning to clients. */
export function sanitizePlacesErrorDetail(message: string): string {
  let msg = String(message ?? "");
  const key = process.env.GOOGLE_MAPS_API_KEY?.trim();
  if (key && msg.includes(key)) {
    msg = msg.split(key).join("[redacted]");
  }
  // Drop common key-shaped query params if Google echoes them
  msg = msg.replace(/key=[^&\s"']+/gi, "key=[redacted]");
  return msg.replace(/\s+/g, " ").trim().slice(0, 200);
}

export function friendlyPlacesStatusMessage(
  status: GooglePlacesStatus,
  options?: { includeDevHint?: boolean }
): string {
  switch (status) {
    case "not_configured":
      return options?.includeDevHint
        ? "Google Places isn’t configured on this server yet. Add GOOGLE_MAPS_API_KEY with Places API (New) enabled to show live nearby stores. Until then, any makers below are demo catalog matches — not live Maps results."
        : "Google Places isn’t configured yet. Add GOOGLE_MAPS_API_KEY (Places API New) on the server to show live shops near you.";
    case "error":
      return "We couldn’t reach Google Places right now. Check the API key and that Places API (New) is enabled, then try again — or pick another city.";
    case "zero_results":
      return "No Google Maps stores matched in this range. Widen the radius or try another city.";
    case "ok":
    default:
      return "";
  }
}

type PlacesOpeningHours = {
  openNow?: boolean;
  weekdayDescriptions?: string[];
};

type PlacesApiPlace = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  rating?: number;
  userRatingCount?: number;
  regularOpeningHours?: PlacesOpeningHours;
  currentOpeningHours?: PlacesOpeningHours;
  types?: string[];
  websiteUri?: string;
  googleMapsUri?: string;
  /** Enterprise SKU — already billed via hours/rating/website on Text Search */
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
};

function placeTypesForCategory(categoryHint?: string | null): string[] {
  const c = (categoryHint ?? "").toLowerCase();
  if (c.includes("beauty")) return ["beauty_salon", "drugstore", "store"];
  if (c.includes("apparel")) return ["clothing_store", "shoe_store", "store"];
  if (c.includes("kitchen") || c.includes("home")) {
    return ["home_goods_store", "supermarket", "store"];
  }
  if (c.includes("outdoors") || c.includes("camp")) {
    return ["sporting_goods_store", "store"];
  }
  return ["store", "supermarket", "home_goods_store"];
}

function availabilityFromPlace(place: PlacesApiPlace): string {
  const openNow =
    place.currentOpeningHours?.openNow ?? place.regularOpeningHours?.openNow;
  if (openNow === true) return "Open now · stock not verified";
  if (openNow === false) return "Closed now · check hours before you go";
  if (place.rating && place.rating >= 4.3) {
    return "Well-rated nearby · call to confirm stock";
  }
  return "Nearby option · availability not verified";
}

function toNearbyStore(
  place: PlacesApiPlace,
  from: GeoPoint,
  index: number
): NearbyStore | null {
  const lat = place.location?.latitude;
  const lng = place.location?.longitude;
  const name = place.displayName?.text?.trim();
  if (!name || lat == null || lng == null) return null;

  const distanceMi = milesBetween(from, { lat, lng });
  const address = place.formattedAddress?.trim();
  const city =
    address?.split(",").slice(-3, -1).join(",").trim() ||
    address?.split(",")[1]?.trim() ||
    "Nearby";

  const placeId = place.id?.replace(/^places\//, "") ?? `gplace-${index}`;
  const mapsUrl =
    place.googleMapsUri ||
    googleMapsSearchUrl(address ? `${name} ${address}` : name);

  const weeklyHours =
    place.regularOpeningHours?.weekdayDescriptions?.filter(
      (line): line is string => Boolean(line?.trim())
    ) ??
    place.currentOpeningHours?.weekdayDescriptions?.filter(
      (line): line is string => Boolean(line?.trim())
    ) ??
    undefined;

  const phone =
    place.nationalPhoneNumber?.trim() ||
    place.internationalPhoneNumber?.trim() ||
    undefined;

  const todayHint = (() => {
    if (!weeklyHours?.length) return undefined;
    const day = new Date().toLocaleDateString("en-US", { weekday: "long" });
    return (
      weeklyHours.find((line) =>
        line.toLowerCase().startsWith(day.toLowerCase())
      ) ?? weeklyHours[0]
    );
  })();

  return {
    id: `google-${placeId}`,
    name,
    city,
    address,
    distanceMi: Number(distanceMi.toFixed(2)),
    lat,
    lng,
    blurb:
      place.types?.slice(0, 2).join(" · ").replace(/_/g, " ") ||
      "Local store from Google Maps",
    source: "google",
    openNow:
      place.currentOpeningHours?.openNow ??
      place.regularOpeningHours?.openNow ??
      null,
    rating: place.rating,
    hoursHint: todayHint,
    weeklyHours: weeklyHours?.length ? weeklyHours : undefined,
    phoneNumber: phone,
    placeTypes: place.types?.length ? place.types : undefined,
    availabilityHint: availabilityFromPlace(place),
    matchingProductNames: [],
    placeId,
    mapsUrl,
    directionsUrl: googleMapsDirectionsUrl({ lat, lng, name }, from),
    websiteUrl: place.websiteUri?.trim() || undefined,
  };
}

async function placesPost(
  url: string,
  body: Record<string, unknown>,
  fieldMask: string
): Promise<PlacesApiPlace[]> {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY?.trim();
  if (!apiKey) return [];

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": fieldMask,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(
      sanitizePlacesErrorDetail(
        `Google Places ${res.status}: ${errText.slice(0, 180) || res.statusText}`
      )
    );
  }

  const data = (await res.json()) as { places?: PlacesApiPlace[] };
  return Array.isArray(data.places) ? data.places : [];
}

/**
 * Field mask for Text/Nearby Search (New).
 *
 * Billing: hours, rating, website, and phone are Enterprise SKU fields.
 * We already request hours/rating/website, so adding nationalPhoneNumber does
 * not raise the SKU further. Request only what the UI needs — never `*`.
 *
 * @see https://developers.google.com/maps/documentation/places/web-service/data-fields
 */
const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.rating",
  "places.userRatingCount",
  "places.currentOpeningHours",
  "places.regularOpeningHours",
  "places.types",
  "places.googleMapsUri",
  "places.websiteUri",
  "places.nationalPhoneNumber",
].join(",");

/**
 * Search Google Places (New) near a point for eco / category-relevant stores.
 * Requires GOOGLE_MAPS_API_KEY with Places API (New) enabled.
 * Server-only — never call from client components.
 */
export async function searchNearbyGooglePlaces(input: {
  user: GeoPoint;
  maxMiles: number;
  textQuery: string;
  categoryHint?: string | null;
  /** ISO country for Places region bias (e.g. "gb") */
  regionCode?: string | null;
  limit?: number;
}): Promise<GooglePlacesSearchResult> {
  if (!isGooglePlacesConfigured()) {
    return { stores: [], status: "not_configured" };
  }

  const limit = Math.min(8, Math.max(1, input.limit ?? 5));
  const radiusMeters = Math.min(
    50000,
    Math.max(500, Math.round(input.maxMiles * 1609.34))
  );
  const regionCode = input.regionCode?.trim().toUpperCase() || undefined;
  const languageCode = regionCode === "GB" ? "en-GB" : "en";

  let places: PlacesApiPlace[] = [];
  let lastError: string | undefined;

  try {
    places = await placesPost(
      PLACES_TEXT_URL,
      {
        textQuery: input.textQuery,
        pageSize: limit,
        languageCode,
        ...(regionCode ? { regionCode } : {}),
        locationBias: {
          circle: {
            center: {
              latitude: input.user.lat,
              longitude: input.user.lng,
            },
            radius: radiusMeters,
          },
        },
      },
      FIELD_MASK
    );
  } catch (err) {
    lastError = sanitizePlacesErrorDetail(
      err instanceof Error ? err.message : "Text search failed"
    );
    console.error("[google-places] text search failed", lastError);
  }

  if (places.length < 2) {
    try {
      const nearby = await placesPost(
        PLACES_NEARBY_URL,
        {
          includedTypes: placeTypesForCategory(input.categoryHint),
          maxResultCount: limit,
          rankPreference: "DISTANCE",
          languageCode,
          locationRestriction: {
            circle: {
              center: {
                latitude: input.user.lat,
                longitude: input.user.lng,
              },
              radius: radiusMeters,
            },
          },
        },
        FIELD_MASK
      );
      const seen = new Set(
        places.map((p) => p.id).filter((id): id is string => Boolean(id))
      );
      for (const p of nearby) {
        if (p.id && seen.has(p.id)) continue;
        places.push(p);
        if (p.id) seen.add(p.id);
      }
    } catch (err) {
      const detail = sanitizePlacesErrorDetail(
        err instanceof Error ? err.message : "Nearby search failed"
      );
      lastError = lastError ?? detail;
      console.error("[google-places] nearby search failed", detail);
    }
  }

  if (places.length === 0 && lastError) {
    return { stores: [], status: "error", errorDetail: lastError };
  }

  const stores = places
    .map((p, i) => toNearbyStore(p, input.user, i))
    .filter((s): s is NearbyStore => Boolean(s))
    .filter((s) => s.distanceMi <= input.maxMiles + 0.5)
    .sort((a, b) => a.distanceMi - b.distanceMi)
    .slice(0, limit);

  if (stores.length === 0) {
    return { stores: [], status: "zero_results" };
  }

  return { stores, status: "ok" };
}
