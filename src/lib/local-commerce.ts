/**
 * Local commerce helpers for Buy Local + Ask Leafy nearest-store.
 *
 * Store filter heuristic (All / Zero-waste / Markets / Other): see
 * `deriveStoreFilterBucket`. Eco ranking for Ask Leafy photo matches lives in
 * `@/lib/ask-leafy-local-bridge` (`rankNearbyStoresForEco`).
 */
import { MARKETPLACE_PRODUCTS } from "@/lib/marketplace-catalog";
import type { Product } from "@/types";

export interface GeoPoint {
  lat: number;
  lng: number;
}

export type LocationCountry = "gb" | "us";

export interface UserLocationOption {
  id: string;
  label: string;
  region: string;
  lat: number;
  lng: number;
  /** Drives Google Places region bias + distance labels */
  country: LocationCountry;
}

/** Demo “where you are” — UK first; browser geolocation also supported. */
export const USER_LOCATION_OPTIONS: UserLocationOption[] = [
  {
    id: "london",
    label: "London, UK — Shoreditch",
    region: "Greater London",
    lat: 51.5255,
    lng: -0.0789,
    country: "gb",
  },
  {
    id: "manchester",
    label: "Manchester, UK — Northern Quarter",
    region: "North West England",
    lat: 53.4839,
    lng: -2.2339,
    country: "gb",
  },
  {
    id: "bristol",
    label: "Bristol, UK — Stokes Croft",
    region: "South West England",
    lat: 51.4626,
    lng: -2.5909,
    country: "gb",
  },
  {
    id: "edinburgh",
    label: "Edinburgh, UK — Stockbridge",
    region: "Scotland",
    lat: 55.958,
    lng: -3.2085,
    country: "gb",
  },
  {
    id: "portland",
    label: "Portland, OR — Pearl District",
    region: "Pacific Northwest",
    lat: 45.5308,
    lng: -122.6815,
    country: "us",
  },
  {
    id: "san-diego",
    label: "San Diego, CA — North Park",
    region: "Southern California",
    lat: 32.7442,
    lng: -117.1295,
    country: "us",
  },
  {
    id: "austin",
    label: "Austin, TX — South Congress",
    region: "Central Texas",
    lat: 30.2495,
    lng: -97.7501,
    country: "us",
  },
  {
    id: "seattle",
    label: "Seattle, WA — Capitol Hill",
    region: "Pacific Northwest",
    lat: 47.6253,
    lng: -122.3222,
    country: "us",
  },
  {
    id: "denver",
    label: "Denver, CO — RiNo",
    region: "Front Range",
    lat: 39.7675,
    lng: -104.9798,
    country: "us",
  },
];

export function getLocationOption(id: string): UserLocationOption {
  return (
    USER_LOCATION_OPTIONS.find((l) => l.id === id) ?? USER_LOCATION_OPTIONS[0]
  );
}

export interface LocalMaker {
  id: string;
  name: string;
  city: string;
  /** Street-level address for Maps / directions */
  address?: string;
  blurb: string;
  lat: number;
  lng: number;
  /** Marketplace product ids this maker carries locally */
  productIds: string[];
  /** Optional public shop slug */
  shopSlug?: string;
  /** Local services (pickup, workshops, etc.) */
  services: string[];
  tags: string[];
  /** Shopper-facing hours hint */
  hoursHint?: string;
  /** Public website when known (https://…) */
  websiteUrl?: string;
}

/** Shopper-facing maker category for Buy Local cards. */
export type LocalMakerType = {
  id: string;
  label: string;
};

/** Infer a simple maker type from tags/services — display only. */
export function inferMakerType(
  maker: Pick<LocalMaker, "name" | "blurb" | "tags" | "services">
): LocalMakerType {
  const text =
    `${maker.name} ${maker.blurb} ${maker.tags.join(" ")} ${maker.services.join(" ")}`.toLowerCase();
  if (/refill|zero.?waste|byo|package.?free|jar/.test(text)) {
    return { id: "refill", label: "Refill" };
  }
  if (/apothecary|skincare|beauty|soap|balm/.test(text)) {
    return { id: "apothecary", label: "Apothecary" };
  }
  if (/co-?op|collective/.test(text)) {
    return { id: "coop", label: "Co-op" };
  }
  if (/studio|lantern|solar|workshop|trail/.test(text)) {
    return { id: "studio", label: "Studio" };
  }
  if (/repair|recycled|ocean|circular/.test(text)) {
    return { id: "circular", label: "Circular" };
  }
  if (/producer|farm|provisions|kitchen|handmade|market|goods/.test(text)) {
    return { id: "producer", label: "Producer" };
  }
  return { id: "maker", label: "Maker" };
}

/** Eco makers with realistic neighborhood coordinates near demo cities. */
export const LOCAL_MAKERS: LocalMaker[] = [
  {
    id: "maker-grove",
    name: "Green Grove Goods",
    city: "Portland, OR",
    address: "1624 NE Alberta St, Portland, OR 97211",
    blurb:
      "Regenerative kitchen tools — Saturday pickup at the Alberta makers market stall.",
    lat: 45.5591,
    lng: -122.6487,
    productIds: ["2", "5", "9", "14", "18"],
    shopSlug: "green-grove",
    services: ["Local pickup", "Zero-waste refill"],
    tags: ["kitchen", "handmade", "refill"],
    hoursHint: "Sat 9am–2pm market · Tue–Fri by appointment",
  },
  {
    id: "maker-cedar",
    name: "Cedar & Steam Co-op",
    city: "Portland, OR",
    address: "820 NW 23rd Ave, Portland, OR 97210",
    blurb: "Plant-based cleaners and home staples made within city limits.",
    lat: 45.5289,
    lng: -122.6984,
    productIds: ["3", "12", "16"],
    services: ["Same-day bike delivery", "Workshop nights"],
    tags: ["home", "co-op", "cleaners"],
    hoursHint: "Daily 10am–6pm",
  },
  {
    id: "maker-hawthorne",
    name: "Hawthorne Refill Bar",
    city: "Portland, OR",
    address: "3538 SE Hawthorne Blvd, Portland, OR 97214",
    blurb: "Bulk oils, soaps, and jar-friendly pantry staples on Hawthorne.",
    lat: 45.5122,
    lng: -122.6281,
    productIds: ["3", "5", "9", "18"],
    services: ["Bring-your-own jar", "Curbside"],
    tags: ["kitchen", "refill", "zero-waste"],
    hoursHint: "Mon–Sat 11am–7pm",
  },
  {
    id: "maker-tide",
    name: "Tide Line Collective",
    city: "San Diego, CA",
    address: "3010 Upas St, San Diego, CA 92104",
    blurb:
      "Ocean-bound plastic remade into daily gear — shore cleanups every month.",
    lat: 32.7418,
    lng: -117.1299,
    productIds: ["1", "4", "9", "17"],
    shopSlug: "tide-line",
    services: ["Beach pickup hub", "Repair clinic"],
    tags: ["ocean", "recycled", "outdoors"],
    hoursHint: "Wed–Sun 11am–6pm",
  },
  {
    id: "maker-canyon",
    name: "Canyon Light Studio",
    city: "San Diego, CA",
    address: "2228 Bacon St, San Diego, CA 92107",
    blurb: "Solar lanterns and trail kits for coastal hikers in OB.",
    lat: 32.7477,
    lng: -117.2491,
    productIds: ["8", "10"],
    services: ["Trailhead meetup"],
    tags: ["outdoors", "solar", "camping"],
    hoursHint: "Fri–Sun 10am–5pm",
  },
  {
    id: "maker-libra",
    name: "Libra Zero Waste",
    city: "San Diego, CA",
    address: "3811 30th St, San Diego, CA 92104",
    blurb: "Package-free grocery and beauty refills in North Park.",
    lat: 32.7456,
    lng: -117.1302,
    productIds: ["5", "7", "10", "15", "16"],
    services: ["Refill bar", "Local delivery"],
    tags: ["beauty", "grocery", "refill"],
    hoursHint: "Daily 10am–7pm",
  },
  {
    id: "maker-pecan",
    name: "Pecan Street Provisions",
    city: "Austin, TX",
    address: "1700 S Congress Ave, Austin, TX 78704",
    blurb: "Fair-trade apparel and plantable cards from a riverside studio.",
    lat: 30.2479,
    lng: -97.7505,
    productIds: ["6", "11", "13", "7"],
    services: ["Studio open house", "Gift wrapping"],
    tags: ["gifts", "apparel", "stationery"],
    hoursHint: "Tue–Sun 11am–6pm",
  },
  {
    id: "maker-barton",
    name: "Barton Creek Botanicals",
    city: "Austin, TX",
    address: "1401 E 7th St, Austin, TX 78702",
    blurb: "Organic balms and cotton rounds from a small East Austin workshop.",
    lat: 30.2651,
    lng: -97.7274,
    productIds: ["7", "15", "10"],
    services: ["Curbside pickup"],
    tags: ["beauty", "local", "skincare"],
    hoursHint: "Wed–Sat 12pm–6pm",
  },
  {
    id: "maker-wildflower",
    name: "Wildflower Supply Co.",
    city: "Austin, TX",
    address: "2110 S Lamar Blvd, Austin, TX 78704",
    blurb: "Reusable kitchen kits and beeswax wraps near Zilker.",
    lat: 30.2488,
    lng: -97.7699,
    productIds: ["2", "5", "9", "14"],
    services: ["In-store demos", "Pickup locker"],
    tags: ["kitchen", "zero-waste"],
    hoursHint: "Mon–Sat 10am–7pm · Sun 11am–5pm",
  },
  {
    id: "maker-pine",
    name: "Pine & Parcel Market",
    city: "Seattle, WA",
    address: "516 Broadway E, Seattle, WA 98102",
    blurb: "Capitol Hill hub for hemp apparel and durable outdoor bottles.",
    lat: 47.6236,
    lng: -122.3208,
    productIds: ["1", "4", "9", "11", "17"],
    services: ["Same-day courier", "Repair nights"],
    tags: ["apparel", "outdoors", "kitchen"],
    hoursHint: "Daily 10am–8pm",
  },
  {
    id: "maker-front",
    name: "Front Range Refillery",
    city: "Denver, CO",
    address: "3350 Brighton Blvd, Denver, CO 80216",
    blurb: "RiNo refill shop for cleaners, balms, and jar pantry goods.",
    lat: 39.7698,
    lng: -104.9789,
    productIds: ["3", "5", "7", "15", "16"],
    services: ["BYO containers", "Bike delivery"],
    tags: ["home", "beauty", "refill"],
    hoursHint: "Tue–Sat 10am–6pm",
  },
  {
    id: "maker-shoreditch",
    name: "Brick Lane Refill Co.",
    city: "London, UK",
    address: "88 Brick Lane, London E1 6RL",
    blurb: "Zero-waste kitchen kits and stainless bottles near Shoreditch High Street.",
    lat: 51.5218,
    lng: -0.0718,
    productIds: ["2", "5", "9", "14", "18"],
    shopSlug: "brick-lane-refill",
    services: ["Click & collect", "BYO jar"],
    tags: ["kitchen", "zero-waste", "refill"],
    hoursHint: "Mon–Sat 10am–7pm · Sun 11am–5pm",
  },
  {
    id: "maker-hackney",
    name: "Hackney Botanical Apothecary",
    city: "London, UK",
    address: "142 Chatsworth Road, London E5 0JT",
    blurb: "Organic balms, bamboo brushes, and plant cleaners from East London makers.",
    lat: 51.5512,
    lng: -0.0426,
    productIds: ["3", "7", "10", "15", "16"],
    services: ["Local courier", "Workshop nights"],
    tags: ["beauty", "home", "local"],
    hoursHint: "Wed–Sun 11am–6pm",
  },
  {
    id: "maker-nq",
    name: "Northern Quarter Green Hub",
    city: "Manchester, UK",
    address: "22 Thomas Street, Manchester M4 1ER",
    blurb: "Hemp apparel, totes, and trail bottles in the heart of the NQ.",
    lat: 53.4831,
    lng: -2.2364,
    productIds: ["1", "4", "9", "11", "17"],
    services: ["Same-day bike delivery", "Repairs"],
    tags: ["apparel", "outdoors", "kitchen"],
    hoursHint: "Daily 10am–7pm",
  },
  {
    id: "maker-stokes",
    name: "Stokes Croft Supply",
    city: "Bristol, UK",
    address: "101 Stokes Croft, Bristol BS1 3RD",
    blurb: "Solar lanterns, wraps, and refill cleaners from Bristol independents.",
    lat: 51.4629,
    lng: -2.5901,
    productIds: ["3", "5", "8", "9", "14"],
    services: ["Pickup locker", "Refill bar"],
    tags: ["home", "kitchen", "zero-waste"],
    hoursHint: "Tue–Sat 10am–6pm",
  },
  {
    id: "maker-stockbridge",
    name: "Stockbridge Pantry & Pack",
    city: "Edinburgh, UK",
    address: "30 Raeburn Place, Edinburgh EH4 1HN",
    blurb: "Reusable kitchen kits and organic cotton totes for Stockbridge shoppers.",
    lat: 55.9586,
    lng: -3.2098,
    productIds: ["1", "2", "5", "9", "14"],
    services: ["Click & collect", "Gift wrap"],
    tags: ["kitchen", "gifts", "local"],
    hoursHint: "Mon–Sat 9am–6pm · Sun 11am–4pm",
  },
];

/** Open / farmers markets for Buy Local (curated demo — not live inventory). */
export interface LocalMarket {
  id: string;
  name: string;
  city: string;
  address?: string;
  blurb: string;
  lat: number;
  lng: number;
  /** Typical days/hours — illustrative, not live */
  hoursHint: string;
  tags: string[];
  websiteUrl?: string;
}

export const LOCAL_MARKETS: LocalMarket[] = [
  {
    id: "market-borough",
    name: "Borough Market",
    city: "London, UK",
    address: "8 Southwark St, London SE1 1TL",
    blurb:
      "Covered food market with produce, bakery, and pantry stalls — great for ingredients before a Kitchen cook.",
    lat: 51.5055,
    lng: -0.091,
    hoursHint: "Wed–Thu 10am–5pm · Fri 10am–6pm · Sat 8am–5pm (typical)",
    tags: ["farmers", "food", "produce"],
    websiteUrl: "https://boroughmarket.org.uk/",
  },
  {
    id: "market-broadway",
    name: "Broadway Market",
    city: "London, UK",
    address: "Broadway Market, London E8 4QJ",
    blurb:
      "East London street market for fresh food, flowers, and small makers — weekends are busiest.",
    lat: 51.5372,
    lng: -0.0618,
    hoursHint: "Sat 9am–5pm (typical)",
    tags: ["street", "food", "makers"],
    websiteUrl: "https://broadwaymarket.co.uk/",
  },
  {
    id: "market-nq",
    name: "Northern Quarter Craft & Food Market",
    city: "Manchester, UK",
    address: "Stevenson Square, Manchester M1 1AN",
    blurb:
      "Rotating outdoor stalls for local food, crafts, and zero-waste goods near the NQ.",
    lat: 53.4826,
    lng: -2.2348,
    hoursHint: "Sat–Sun 10am–4pm (typical · weather dependent)",
    tags: ["craft", "food", "outdoor"],
  },
  {
    id: "market-st-nicks",
    name: "St Nicholas Market",
    city: "Bristol, UK",
    address: "Corn St, Bristol BS1 1JQ",
    blurb:
      "Indoor historic market with produce, street food, and independent traders in the city centre.",
    lat: 51.4542,
    lng: -2.5945,
    hoursHint: "Mon–Sat 9:30am–5pm (typical)",
    tags: ["indoor", "food", "produce"],
    websiteUrl: "https://www.stnicholasmarketbristol.co.uk/",
  },
  {
    id: "market-stockbridge",
    name: "Stockbridge Market",
    city: "Edinburgh, UK",
    address: "Kerr St, Edinburgh EH3 6HU",
    blurb:
      "Sunday farmers market with Scottish produce, bakery, and small-batch makers.",
    lat: 55.9582,
    lng: -3.2089,
    hoursHint: "Sun 10am–3pm (typical)",
    tags: ["farmers", "produce", "sunday"],
  },
  {
    id: "market-portland-saturday",
    name: "Portland Saturday Market",
    city: "Portland, OR",
    address: "2 SW Naito Pkwy, Portland, OR 97204",
    blurb:
      "Handmade crafts and local food along the waterfront — classic weekend makers market.",
    lat: 45.5225,
    lng: -122.6705,
    hoursHint: "Sat–Sun 10am–5pm (Mar–Dec typical)",
    tags: ["makers", "craft", "food"],
    websiteUrl: "https://www.portlandsaturdaymarket.com/",
  },
  {
    id: "market-alberta",
    name: "Alberta Arts Street Fair stalls",
    city: "Portland, OR",
    address: "NE Alberta St, Portland, OR 97211",
    blurb:
      "Neighborhood weekend stalls for produce, kitchen goods, and local makers along Alberta.",
    lat: 45.559,
    lng: -122.6445,
    hoursHint: "Last Sat monthly · check organisers (typical)",
    tags: ["neighborhood", "makers", "produce"],
  },
  {
    id: "market-little-italy",
    name: "Little Italy Mercato",
    city: "San Diego, CA",
    address: "Date St & Kettner Blvd, San Diego, CA 92101",
    blurb:
      "Open-air farmers market with California produce, flowers, and prepared foods.",
    lat: 32.722,
    lng: -117.1685,
    hoursHint: "Sat 8am–2pm (typical)",
    tags: ["farmers", "produce", "outdoor"],
    websiteUrl: "https://littleitalysd.com/mercato/",
  },
  {
    id: "market-hope-austin",
    name: "HOPE Farmers Market",
    city: "Austin, TX",
    address: "1100 E 5th St, Austin, TX 78702",
    blurb:
      "East Austin farmers market with regional growers, eggs, and ready-to-eat stalls.",
    lat: 30.2642,
    lng: -97.7315,
    hoursHint: "Sun 11am–3pm (typical)",
    tags: ["farmers", "produce", "sunday"],
    websiteUrl: "https://www.hopefarmersmarket.org/",
  },
  {
    id: "market-udistrict",
    name: "University District Farmers Market",
    city: "Seattle, WA",
    address: "University Way NE & NE 50th St, Seattle, WA 98105",
    blurb:
      "Year-round outdoor market for Pacific Northwest produce, seafood, and bakery.",
    lat: 47.6615,
    lng: -122.3132,
    hoursHint: "Sat 9am–2pm (typical)",
    tags: ["farmers", "produce", "seafood"],
    websiteUrl: "https://seattlefarmersmarkets.org/markets/u-district",
  },
  {
    id: "market-rino",
    name: "RiNo Fresh Market",
    city: "Denver, CO",
    address: "3501 Wazee St, Denver, CO 80216",
    blurb:
      "Front Range growers and makers in RiNo — produce, pantry jars, and weekend food stalls.",
    lat: 39.7698,
    lng: -104.9792,
    hoursHint: "Sat 9am–1pm (typical · seasonal)",
    tags: ["farmers", "makers", "seasonal"],
  },
];

/** Wider options for Ask Leafy / recommend nearest-store UX */
export const DISTANCE_OPTIONS_MI = [10, 25, 50, 100, 500] as const;

/** Display unit for distances (filtering always uses miles internally). */
export type DistanceUnit = "mi" | "km";

export function distanceUnitFromCountry(
  country: LocationCountry
): DistanceUnit {
  return country === "gb" ? "km" : "mi";
}

function usesKm(countryOrUnit: LocationCountry | DistanceUnit): boolean {
  return countryOrUnit === "gb" || countryOrUnit === "km";
}

/** Haversine distance in miles. */
export function milesBetween(a: GeoPoint, b: GeoPoint): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 3958.8;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface LocalListing {
  maker: LocalMaker;
  product: Product;
  distanceMi: number;
  availability: LocalProductAvailability;
}

/** Simulated shelf status — not live inventory. */
export type LocalAvailabilityStatus =
  | "in_stock"
  | "limited"
  | "pickup_only"
  | "out_of_stock";

export interface LocalProductAvailability {
  status: LocalAvailabilityStatus;
  /** Approximate units when simulated as limited / in stock */
  qtyHint?: number;
  /** Short shopper-facing note */
  etaNote: string;
}

export interface LocalProductMatch {
  product: Product;
  availability: LocalProductAvailability;
}

export const STOCK_SIMULATION_DISCLAIMER =
  "Local availability is simulated for this demo — live store inventory and real-time stock checks come later.";

/**
 * Section-level Buy Local notice — use once at page level.
 * Store cards use LOCAL_STORE_STOCK_HINT; makers/markets keep their own short lines.
 */
export const LOCAL_STOCK_DISCLAIMER =
  "Nearby stores, makers, and markets: stock is not live on Forest Buddies®.";

/** Combined grocery/store card blurb + stock note (one line only — do not also append LOCAL_STORE_STOCK_HINT). */
export const LOCAL_STORE_STOCK_HINT =
  "Major retailer near you — check stock on their site or in person.";

/** Short per-card line for makers — avoid stacking multiple stock warnings. */
export const LOCAL_CARD_VERIFY_HINT =
  "Confirm stock or hours before you go.";

/** Markets: stalls and hours change — confirm on the day. */
export const LOCAL_MARKET_VERIFY_HINT =
  "Confirm on the day — stalls and hours vary.";

/** UK / US grocery & lifestyle chains for Buy Local (demo pins when Places is unset). */
export type RetailChainStore = {
  id: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  /** Chain homepage / groceries hub */
  websiteUrl: string;
  /** Prefer store-finder / locator for Check in-store */
  storeFinderUrl: string;
  locationIds: string[];
};

const SAINSBURYS_FINDER = "https://stores.sainsburys.co.uk/";
const TESCO_FINDER = "https://www.tesco.com/store-locator/uk";
const WAITROSE_FINDER = "https://www.waitrose.com/ecom/shop/findastore";

export const UK_RETAIL_CHAINS: RetailChainStore[] = [
  {
    id: "sainsburys-shoreditch",
    name: "Sainsbury’s",
    city: "London",
    address: "420 Hackney Rd, London E2 7AP",
    lat: 51.5302,
    lng: -0.0698,
    websiteUrl: "https://www.sainsburys.co.uk/gol-ui/groceries",
    storeFinderUrl: SAINSBURYS_FINDER,
    locationIds: ["london"],
  },
  {
    id: "tesco-shoreditch",
    name: "Tesco Extra",
    city: "London",
    address: "275 Old St, London EC1V 9LN",
    lat: 51.5259,
    lng: -0.0875,
    websiteUrl: "https://www.tesco.com/groceries/",
    storeFinderUrl: TESCO_FINDER,
    locationIds: ["london"],
  },
  {
    id: "waitrose-canary",
    name: "Waitrose & Partners",
    city: "London",
    address: "Canada Place, London E14 5AH",
    lat: 51.5045,
    lng: -0.0185,
    websiteUrl: "https://www.waitrose.com/",
    storeFinderUrl: WAITROSE_FINDER,
    locationIds: ["london"],
  },
  {
    id: "sainsburys-nq",
    name: "Sainsbury’s Local",
    city: "Manchester",
    address: "1 Piccadilly Gardens, Manchester M1 1RG",
    lat: 53.4805,
    lng: -2.2374,
    websiteUrl: "https://www.sainsburys.co.uk/gol-ui/groceries",
    storeFinderUrl: SAINSBURYS_FINDER,
    locationIds: ["manchester"],
  },
  {
    id: "tesco-manchester",
    name: "Tesco Metro",
    city: "Manchester",
    address: "55 Princess St, Manchester M2 4EQ",
    lat: 53.4789,
    lng: -2.2426,
    websiteUrl: "https://www.tesco.com/groceries/",
    storeFinderUrl: TESCO_FINDER,
    locationIds: ["manchester"],
  },
  {
    id: "waitrose-bristol",
    name: "Waitrose & Partners",
    city: "Bristol",
    address: "51 Queens Rd, Bristol BS8 1RE",
    lat: 51.4578,
    lng: -2.6079,
    websiteUrl: "https://www.waitrose.com/",
    storeFinderUrl: WAITROSE_FINDER,
    locationIds: ["bristol"],
  },
  {
    id: "sainsburys-bristol",
    name: "Sainsbury’s",
    city: "Bristol",
    address: "Unit 1, Glass Wharf, Bristol BS2 0ZX",
    lat: 51.4508,
    lng: -2.5821,
    websiteUrl: "https://www.sainsburys.co.uk/gol-ui/groceries",
    storeFinderUrl: SAINSBURYS_FINDER,
    locationIds: ["bristol"],
  },
  {
    id: "tesco-edinburgh",
    name: "Tesco",
    city: "Edinburgh",
    address: "26 Nicolson St, Edinburgh EH8 9DH",
    lat: 55.9462,
    lng: -3.1845,
    websiteUrl: "https://www.tesco.com/groceries/",
    storeFinderUrl: TESCO_FINDER,
    locationIds: ["edinburgh"],
  },
  {
    id: "waitrose-edinburgh",
    name: "Waitrose & Partners",
    city: "Edinburgh",
    address: "38 Comely Bank Rd, Edinburgh EH4 1BT",
    lat: 55.9589,
    lng: -3.2155,
    websiteUrl: "https://www.waitrose.com/",
    storeFinderUrl: WAITROSE_FINDER,
    locationIds: ["edinburgh"],
  },
];

export function findNearbyRetailChains(
  user: GeoPoint & { id?: string },
  maxMiles: number,
  locationId?: string
): Array<RetailChainStore & { distanceMi: number }> {
  return UK_RETAIL_CHAINS.map((store) => ({
    ...store,
    distanceMi: milesBetween(user, store),
  }))
    .filter((s) => {
      if (s.distanceMi > maxMiles) return false;
      if (locationId && s.locationIds.length > 0) {
        return s.locationIds.includes(locationId) || s.distanceMi <= 15;
      }
      return true;
    })
    .sort((a, b) => a.distanceMi - b.distanceMi);
}

type StoreLinkInput = {
  name: string;
  address?: string;
  city?: string;
  mapsUrl?: string;
  websiteUrl?: string;
  storeFinderUrl?: string;
  shopSlug?: string;
};

/** Infer a retailer store-finder URL from the brand name when not set explicitly. */
export function inferRetailerStoreFinderUrl(
  store: Pick<StoreLinkInput, "name" | "city" | "address">
): string | null {
  const name = store.name.toLowerCase();
  const query = [store.city, store.address].filter(Boolean).join(" ").trim();
  const withQ = (base: string) => {
    if (!query) return base;
    try {
      const url = new URL(base);
      url.searchParams.set("q", query);
      return url.toString();
    } catch {
      return base;
    }
  };

  if (name.includes("sainsbury")) return withQ(SAINSBURYS_FINDER);
  if (name.includes("tesco")) return withQ(TESCO_FINDER);
  if (name.includes("waitrose")) return withQ(WAITROSE_FINDER);
  if (name.includes("asda")) {
    return withQ("https://storelocator.asda.com/");
  }
  if (name.includes("aldi")) {
    return withQ("https://www.aldi.co.uk/store-finder");
  }
  if (name.includes("lidl")) {
    return withQ("https://www.lidl.co.uk/find-my-store");
  }
  if (name.includes("whole foods")) {
    return withQ("https://www.wholefoodsmarket.com/stores");
  }
  return null;
}

/**
 * “Check in-store” — prefer retailer store-finder / locator, then Maps branch search.
 * Never claims live stock.
 */
export function checkInStoreUrl(store: StoreLinkInput): string {
  if (store.storeFinderUrl) {
    const query = [store.city, store.address].filter(Boolean).join(" ").trim();
    if (query) {
      try {
        const url = new URL(store.storeFinderUrl);
        if (!url.searchParams.has("q")) url.searchParams.set("q", query);
        return url.toString();
      } catch {
        return store.storeFinderUrl;
      }
    }
    return store.storeFinderUrl;
  }

  const inferred = inferRetailerStoreFinderUrl(store);
  if (inferred) return inferred;

  if (store.address) {
    return googleMapsSearchUrl(`${store.name} ${store.address}`);
  }
  if (store.city) {
    return googleMapsSearchUrl(`${store.name} store near ${store.city}`);
  }
  if (store.mapsUrl) return store.mapsUrl;
  if (store.websiteUrl) return store.websiteUrl;
  return googleMapsSearchUrl(store.name);
}

/** Normalize http(s) or same-origin paths for Visit website links. */
export function normalizeExternalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  try {
    const withProto = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const url = new URL(withProto);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Infer a chain homepage from the store name when Places omits websiteUri. */
export function inferRetailerWebsiteUrl(
  store: Pick<StoreLinkInput, "name">
): string | null {
  const name = store.name.toLowerCase();
  if (name.includes("sainsbury")) return "https://www.sainsburys.co.uk/";
  if (name.includes("tesco")) return "https://www.tesco.com/";
  if (name.includes("waitrose")) return "https://www.waitrose.com/";
  if (name.includes("asda")) return "https://www.asda.com/";
  if (name.includes("aldi")) return "https://www.aldi.co.uk/";
  if (name.includes("lidl")) return "https://www.lidl.co.uk/";
  if (name.includes("whole foods")) return "https://www.wholefoodsmarket.com/";
  if (name.includes("boots")) return "https://www.boots.com/";
  if (
    name.includes("marks & spencer") ||
    name.includes("marks and spencer") ||
    /\bm&s\b/.test(name)
  ) {
    return "https://www.marksandspencer.com/";
  }
  if (name.includes("target")) return "https://www.target.com/";
  if (name.includes("walmart")) return "https://www.walmart.com/";
  if (name.includes("trader joe")) return "https://www.traderjoes.com/";
  if (name.includes("costco")) return "https://www.costco.com/";
  if (name.includes("co-op") || name.includes("coop food")) {
    return "https://www.coop.co.uk/";
  }
  return null;
}

/**
 * “Visit website” — real store/brand site only (not Maps / store-finder).
 * Prefers Places `websiteUri` / catalog URLs, then common-chain inference.
 */
export function visitWebsiteUrl(store: StoreLinkInput): string | null {
  if (store.websiteUrl) {
    const direct = normalizeExternalUrl(store.websiteUrl);
    if (direct) return direct;
  }
  const inferred = inferRetailerWebsiteUrl(store);
  if (inferred) return inferred;
  if (store.shopSlug?.trim()) return `/shop/${store.shopSlug.trim()}`;
  // Last resort so nearby Places cards still get an outbound link
  if (store.mapsUrl) {
    return normalizeExternalUrl(store.mapsUrl);
  }
  return null;
}

/** Maker “Visit website” — external site, else Forest Buddies shop page. */
export function visitMakerWebsiteUrl(
  maker: Pick<LocalMaker, "websiteUrl" | "shopSlug">
): string | null {
  if (maker.websiteUrl) {
    const direct = normalizeExternalUrl(maker.websiteUrl);
    if (direct) return direct;
  }
  if (maker.shopSlug?.trim()) return `/shop/${maker.shopSlug.trim()}`;
  return null;
}

export function retailChainToNearbyStore(
  store: RetailChainStore & { distanceMi: number },
  from: GeoPoint
): NearbyStore {
  return {
    id: store.id,
    name: store.name,
    city: store.city,
    address: store.address,
    distanceMi: store.distanceMi,
    lat: store.lat,
    lng: store.lng,
    blurb: LOCAL_STORE_STOCK_HINT,
    source: "google",
    availabilityHint: LOCAL_STORE_STOCK_HINT,
    matchingProductNames: [],
    mapsUrl: googleMapsSearchUrl(`${store.name} ${store.address}`),
    directionsUrl: googleMapsDirectionsUrl(store, from),
    websiteUrl: store.websiteUrl,
    storeFinderUrl: store.storeFinderUrl,
  };
}

const AVAILABILITY_RANK: Record<LocalAvailabilityStatus, number> = {
  in_stock: 0,
  limited: 1,
  pickup_only: 2,
  out_of_stock: 3,
};

/** Curated demo overrides so common vision matches feel intentional. */
const AVAILABILITY_OVERRIDES: Record<
  string,
  Omit<LocalProductAvailability, "etaNote"> & { etaNote?: string }
> = {
  "maker-grove:9": {
    status: "in_stock",
    qtyHint: 8,
    etaNote: "On shelf · Saturday market pickup",
  },
  "maker-grove:5": {
    status: "limited",
    qtyHint: 3,
    etaNote: "3 left · refill station",
  },
  "maker-tide:1": {
    status: "limited",
    qtyHint: 2,
    etaNote: "2 left at beach hub",
  },
  "maker-tide:9": {
    status: "in_stock",
    qtyHint: 12,
    etaNote: "Ready for same-day beach pickup",
  },
  "maker-tide:17": {
    status: "pickup_only",
    qtyHint: 4,
    etaNote: "Reserve jacket · pickup only",
  },
  "maker-pecan:11": {
    status: "in_stock",
    qtyHint: 6,
    etaNote: "Studio rack · try-on available",
  },
  "maker-barton:7": {
    status: "limited",
    qtyHint: 2,
    etaNote: "Fresh batch · 2 tins left",
  },
  "maker-cedar:3": {
    status: "pickup_only",
    qtyHint: 5,
    etaNote: "Bike delivery or co-op pickup",
  },
  "maker-canyon:8": {
    status: "in_stock",
    qtyHint: 4,
    etaNote: "Trailhead meetup stock",
  },
};

function hashKey(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return h;
}

/**
 * Deterministic mock shelf status for a maker × product.
 * Stable across reloads so demos feel consistent.
 */
export function simulateLocalAvailability(
  makerId: string,
  productId: string
): LocalProductAvailability {
  const key = `${makerId}:${productId}`;
  const override = AVAILABILITY_OVERRIDES[key];
  if (override) {
    return {
      status: override.status,
      qtyHint: override.qtyHint,
      etaNote:
        override.etaNote ??
        defaultEta(override.status, override.qtyHint),
    };
  }

  const h = hashKey(key);
  const bucket = h % 10;
  if (bucket <= 4) {
    const qtyHint = 5 + (h % 10);
    return {
      status: "in_stock",
      qtyHint,
      etaNote: defaultEta("in_stock", qtyHint),
    };
  }
  if (bucket <= 6) {
    const qtyHint = 1 + (h % 3);
    return {
      status: "limited",
      qtyHint,
      etaNote: defaultEta("limited", qtyHint),
    };
  }
  if (bucket <= 8) {
    const qtyHint = 2 + (h % 4);
    return {
      status: "pickup_only",
      qtyHint,
      etaNote: defaultEta("pickup_only", qtyHint),
    };
  }
  return {
    status: "out_of_stock",
    etaNote: defaultEta("out_of_stock"),
  };
}

function defaultEta(
  status: LocalAvailabilityStatus,
  qtyHint?: number
): string {
  switch (status) {
    case "in_stock":
      return qtyHint != null
        ? `~${qtyHint} on hand · ready today`
        : "Ready today (simulated)";
    case "limited":
      return qtyHint != null
        ? `Only ${qtyHint} left · confirm before visiting`
        : "Low stock · confirm before visiting";
    case "pickup_only":
      return "Reserve for same-day pickup (simulated)";
    case "out_of_stock":
      return "Out this week · restock simulated soon";
  }
}

export function availabilityLabel(status: LocalAvailabilityStatus): string {
  switch (status) {
    case "in_stock":
      return "In stock";
    case "limited":
      return "Limited";
    case "pickup_only":
      return "Pickup only";
    case "out_of_stock":
      return "Out of stock";
  }
}

export function getLocalListings(
  user: GeoPoint,
  maxMiles: number
): LocalListing[] {
  const byId = new Map(MARKETPLACE_PRODUCTS.map((p) => [p.id, p]));
  const rows: LocalListing[] = [];

  for (const maker of LOCAL_MAKERS) {
    const distanceMi = milesBetween(user, maker);
    if (distanceMi > maxMiles) continue;
    for (const pid of maker.productIds) {
      const product = byId.get(pid);
      if (!product) continue;
      rows.push({
        maker,
        product,
        distanceMi,
        availability: simulateLocalAvailability(maker.id, pid),
      });
    }
  }

  return rows.sort((a, b) => {
    const rank =
      AVAILABILITY_RANK[a.availability.status] -
      AVAILABILITY_RANK[b.availability.status];
    if (rank !== 0) return rank;
    return a.distanceMi - b.distanceMi;
  });
}

export function getNearbyMakers(user: GeoPoint, maxMiles: number) {
  return LOCAL_MAKERS.map((maker) => ({
    maker,
    distanceMi: milesBetween(user, maker),
  }))
    .filter((r) => r.distanceMi <= maxMiles)
    .sort((a, b) => a.distanceMi - b.distanceMi);
}

export function getNearbyMarkets(user: GeoPoint, maxMiles: number) {
  return LOCAL_MARKETS.map((market) => ({
    market,
    distanceMi: milesBetween(user, market),
  }))
    .filter((r) => r.distanceMi <= maxMiles)
    .sort((a, b) => a.distanceMi - b.distanceMi);
}

/** Normalize lat/lng into 0–100% for a fake map pin layout. */
export function mapBoundsForCountry(country: LocationCountry = "us"): {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
} {
  if (country === "gb") {
    return { minLat: 50.0, maxLat: 58.8, minLng: -6.8, maxLng: 1.9 };
  }
  return { minLat: 29.5, maxLat: 46.5, minLng: -123.5, maxLng: -96.5 };
}

export function pinPosition(
  point: GeoPoint,
  boundsOrCountry:
    | LocationCountry
    | {
        minLat: number;
        maxLat: number;
        minLng: number;
        maxLng: number;
      } = "us"
): { left: number; top: number } {
  const bounds =
    typeof boundsOrCountry === "string"
      ? mapBoundsForCountry(boundsOrCountry)
      : boundsOrCountry;
  const left =
    ((point.lng - bounds.minLng) / (bounds.maxLng - bounds.minLng)) * 100;
  const top =
    ((bounds.maxLat - point.lat) / (bounds.maxLat - bounds.minLat)) * 100;
  return {
    left: Math.min(92, Math.max(8, left)),
    top: Math.min(88, Math.max(12, top)),
  };
}

export function formatDistance(
  mi: number,
  countryOrUnit: LocationCountry | DistanceUnit = "us"
): string {
  if (usesKm(countryOrUnit)) {
    const km = mi * 1.60934;
    if (km < 1) return "< 1 km";
    if (km < 10) return `${km.toFixed(1)} km`;
    return `${Math.round(km)} km`;
  }
  if (mi < 1) return "< 1 mi";
  if (mi < 10) return `${mi.toFixed(1)} mi`;
  return `${Math.round(mi)} mi`;
}

export function distanceOptionLabel(
  mi: number,
  countryOrUnit: LocationCountry | DistanceUnit = "us"
): string {
  if (usesKm(countryOrUnit)) {
    const km = mi * 1.60934;
    if (km < 10) return `${km.toFixed(km < 5 ? 1 : 0)} km`;
    return `${Math.round(km)} km`;
  }
  return `${mi} mi`;
}

export interface LocalStoreMatch {
  maker: LocalMaker;
  distanceMi: number;
  /** Catalog products from the vision/recommend set this maker carries */
  matchingProducts: LocalProductMatch[];
  /** Best availability among matching products (for sorting) */
  bestAvailability: LocalAvailabilityStatus;
}

/** Find nearby makers that carry any of the given marketplace product ids. */
export function findLocalStoresForProducts(
  productIds: string[],
  user: GeoPoint,
  maxMiles: number
): LocalStoreMatch[] {
  if (productIds.length === 0) return [];
  const want = new Set(productIds);
  const byId = new Map(MARKETPLACE_PRODUCTS.map((p) => [p.id, p]));

  return LOCAL_MAKERS.map((maker) => {
    const matchingProducts: LocalProductMatch[] = maker.productIds
      .filter((id) => want.has(id))
      .map((id) => {
        const product = byId.get(id);
        if (!product) return null;
        return {
          product,
          availability: simulateLocalAvailability(maker.id, id),
        };
      })
      .filter((row): row is LocalProductMatch => Boolean(row))
      .sort(
        (a, b) =>
          AVAILABILITY_RANK[a.availability.status] -
          AVAILABILITY_RANK[b.availability.status]
      );

    const bestAvailability =
      matchingProducts[0]?.availability.status ?? "out_of_stock";

    return {
      maker,
      distanceMi: milesBetween(user, maker),
      matchingProducts,
      bestAvailability,
    };
  })
    .filter((r) => r.matchingProducts.length > 0 && r.distanceMi <= maxMiles)
    .sort((a, b) => {
      const rank =
        AVAILABILITY_RANK[a.bestAvailability] -
        AVAILABILITY_RANK[b.bestAvailability];
      if (rank !== 0) return rank;
      return a.distanceMi - b.distanceMi;
    });
}

function categoryTokens(categoryHint?: string | null, labels?: string[]): string[] {
  const raw = [
    categoryHint ?? "",
    ...(labels ?? []),
  ]
    .join(" ")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2);
  return [...new Set(raw)];
}

/**
 * Vision-aware nearest Forest Buddies makers: prefer product id matches,
 * then category / label affinity. Pair with Google Places via /api/places/nearby.
 */
export function findNearestStoresForVision(input: {
  productIds: string[];
  categoryHint?: string | null;
  labels?: string[];
  user: GeoPoint;
  maxMiles: number;
  limit?: number;
}): LocalStoreMatch[] {
  const limit = input.limit ?? 5;
  const byProduct = findLocalStoresForProducts(
    input.productIds,
    input.user,
    input.maxMiles
  );
  if (byProduct.length >= 2) return byProduct.slice(0, limit);

  const tokens = categoryTokens(input.categoryHint, input.labels);
  const byId = new Map(MARKETPLACE_PRODUCTS.map((p) => [p.id, p]));
  const seen = new Set(byProduct.map((m) => m.maker.id));
  const extras: LocalStoreMatch[] = [];

  for (const maker of LOCAL_MAKERS) {
    if (seen.has(maker.id)) continue;
    const distanceMi = milesBetween(input.user, maker);
    if (distanceMi > input.maxMiles) continue;

    const hay = `${maker.name} ${maker.blurb} ${maker.tags.join(" ")} ${maker.services.join(" ")}`.toLowerCase();
    const tagHit =
      tokens.length === 0
        ? 0
        : tokens.reduce((n, t) => (hay.includes(t) ? n + 1 : n), 0);

    const relatedProducts: LocalProductMatch[] = maker.productIds
      .map((id) => {
        const product = byId.get(id);
        if (!product) return null;
        const productHay =
          `${product.name} ${product.category} ${product.description}`.toLowerCase();
        const productHit = tokens.reduce(
          (n, t) => (productHay.includes(t) ? n + 1 : n),
          0
        );
        const categoryHit =
          input.categoryHint &&
          product.category.toLowerCase() === input.categoryHint.toLowerCase()
            ? 2
            : 0;
        if (tagHit + productHit + categoryHit === 0 && tokens.length > 0) {
          return null;
        }
        // When no vision tokens, keep closest makers with any stock
        if (tokens.length === 0 && extras.length >= limit) return null;
        return {
          product,
          availability: simulateLocalAvailability(maker.id, id),
        };
      })
      .filter((row): row is LocalProductMatch => Boolean(row))
      .slice(0, 3);

    if (relatedProducts.length === 0) continue;

    extras.push({
      maker,
      distanceMi,
      matchingProducts: relatedProducts,
      bestAvailability:
        relatedProducts[0]?.availability.status ?? "out_of_stock",
    });
    seen.add(maker.id);
  }

  extras.sort((a, b) => a.distanceMi - b.distanceMi);

  return [...byProduct, ...extras]
    .sort((a, b) => a.distanceMi - b.distanceMi)
    .slice(0, limit);
}

export type NearbyStoreSource = "forest-buddies" | "google";

/** Unified card for Find Nearest Store (makers + Google Places). */
export interface NearbyStore {
  id: string;
  name: string;
  city: string;
  address?: string;
  distanceMi: number;
  lat: number;
  lng: number;
  blurb: string;
  source: NearbyStoreSource;
  openNow?: boolean | null;
  rating?: number;
  hoursHint?: string;
  /** Google Places weekdayDescriptions (Mon–Sun lines) when available */
  weeklyHours?: string[];
  /** National / local phone for tel: links */
  phoneNumber?: string;
  /** Raw Places types for filter heuristics */
  placeTypes?: string[];
  /** Short “why this matches” line from vision labels / products */
  matchReason?: string;
  availabilityHint: string;
  matchingProductNames: string[];
  shopSlug?: string;
  placeId?: string;
  mapsUrl: string;
  directionsUrl: string;
  /** Chain homepage / groceries hub */
  websiteUrl?: string;
  /** Retailer store-finder / locator (preferred for Check in-store) */
  storeFinderUrl?: string;
}

/**
 * Ask Leafy / Buy Local nearest-store filter chips.
 *
 * Heuristic (documented for tests + UI copy):
 * - **zero-waste** — name/blurb/types match zero-waste, refill, bulk, package-free,
 *   unpackaged, eco shop/store, sustainable shop, or Places types like
 *   `home_goods_store` + eco keywords.
 * - **markets** — Places types include `*market*` / `farmers_market` / `food_market`,
 *   or name/blurb matches farmers market, flea, bazaar, or “ market” as a word.
 * - **other** — everything else (grocery, pharmacy, general retail, makers).
 * - **all** — no filter (UI only).
 */
export type StoreFilterBucket = "all" | "zero-waste" | "markets" | "other";

export const STORE_FILTER_OPTIONS: {
  id: StoreFilterBucket;
  label: string;
}[] = [
  { id: "all", label: "All" },
  { id: "zero-waste", label: "Zero-waste" },
  { id: "markets", label: "Markets" },
  { id: "other", label: "Other" },
];

const ZERO_WASTE_RE =
  /zero[\s-]?waste|refill|bulk\b|package[\s-]?free|unpackaged|plastic[\s-]?free|eco[\s-]?shop|eco[\s-]?store|sustainable\s+(shop|store|market)|whole\s*foods|natural\s+grocer/;

const MARKET_RE =
  /farmers?[\s-]?market|\bmarket\b|\bflea\b|\bbazaar\b|street[\s-]?market|craft[\s-]?market/;

/** True Places market types — not supermarket / hypermarket substrings. */
function isPlacesMarketType(type: string): boolean {
  const t = type.toLowerCase();
  if (t.includes("supermarket") || t.includes("hypermarket")) return false;
  return (
    t === "farmers_market" ||
    t === "food_market" ||
    t === "market" ||
    t.endsWith("_market")
  );
}

/** Derive filter bucket from Places types + name/blurb keywords. */
export function deriveStoreFilterBucket(
  store: Pick<NearbyStore, "name" | "blurb" | "placeTypes" | "source">
): Exclude<StoreFilterBucket, "all"> {
  const types = (store.placeTypes ?? []).map((t) => t.toLowerCase());
  const text = `${store.name} ${store.blurb}`.toLowerCase();

  if (types.some(isPlacesMarketType) || MARKET_RE.test(text)) {
    return "markets";
  }

  if (ZERO_WASTE_RE.test(text)) {
    return "zero-waste";
  }

  return "other";
}

export function filterStoresByBucket(
  stores: NearbyStore[],
  bucket: StoreFilterBucket
): NearbyStore[] {
  if (bucket === "all") return stores;
  return stores.filter((s) => deriveStoreFilterBucket(s) === bucket);
}

/**
 * Short “why this matches” line from vision categories / keywords.
 * Returns null when there is nothing useful to show.
 */
export function buildMatchReason(input: {
  labels?: string[] | null;
  categoryHint?: string | null;
  productNames?: string[] | null;
}): string | null {
  const labels = (input.labels ?? [])
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 3);
  const products = (input.productNames ?? [])
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 2);
  const category = input.categoryHint?.trim();

  if (labels.length > 0) {
    const joined = labels.join(" / ");
    return `Matches your ${joined} search`;
  }
  if (products.length > 0) {
    return `Matches your ${products.join(" / ")} search`;
  }
  if (category) {
    return `Matches your ${category} search`;
  }
  return null;
}

/** Prefer today’s weekdayDescriptions line; else first available line. */
export function formatStoreHoursHint(
  weeklyHours?: string[] | null,
  fallback?: string | null
): string | null {
  if (weeklyHours && weeklyHours.length > 0) {
    const day = new Date().toLocaleDateString("en-US", { weekday: "long" });
    const today = weeklyHours.find((line) =>
      line.toLowerCase().startsWith(day.toLowerCase())
    );
    if (today) return today;
    return weeklyHours[0] ?? null;
  }
  return fallback?.trim() || null;
}

/** Build a tel: href from a national / international phone string. */
export function storePhoneHref(phone?: string | null): string | null {
  if (!phone?.trim()) return null;
  const digits = phone.replace(/[^\d+]/g, "");
  if (digits.replace(/\D/g, "").length < 7) return null;
  return `tel:${digits}`;
}

/** Shopper-facing store category for Buy Local cards. */
export type NearbyStoreType = {
  id: string;
  label: string;
};

/** Infer a simple store type from name/blurb — display only, not inventory. */
export function inferNearbyStoreType(
  store: Pick<NearbyStore, "name" | "blurb" | "source">
): NearbyStoreType {
  const text = `${store.name} ${store.blurb}`.toLowerCase();
  if (
    /recycl|breaker|scrap|salvage|auto.?part|wrecker|junkyard/.test(text)
  ) {
    return { id: "recycler", label: "Recycler / breaker" };
  }
  if (
    /sainsbury|tesco|waitrose|supermarket|grocery|whole foods|aldi|asda|lidl|metro|extra|trader joe|safeway/.test(
      text
    )
  ) {
    return { id: "grocery", label: "Grocery" };
  }
  if (/pharmacy|boots|chemist|cvs|walgreens/.test(text)) {
    return { id: "pharmacy", label: "Pharmacy" };
  }
  if (/hardware|home depot|lowe|tool|diy|b&q/.test(text)) {
    return { id: "hardware", label: "Hardware" };
  }
  if (store.source === "forest-buddies") {
    return { id: "maker", label: "Local maker" };
  }
  return { id: "retail", label: "Retail store" };
}

/** Deep-link from Leafy Parts Finder to Buy Local recyclers view. */
export function partsLocalHref(partName?: string): string {
  const params = new URLSearchParams({ from: "parts" });
  if (partName?.trim()) params.set("part", partName.trim());
  return `/local?${params.toString()}#local-stores`;
}

export function googleMapsSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function googleMapsStoreUrl(maker: Pick<LocalMaker, "name" | "city" | "address" | "lat" | "lng">): string {
  if (maker.address) return googleMapsSearchUrl(maker.address);
  return googleMapsSearchUrl(`${maker.name} ${maker.city}`);
}

/** Directions link — works for makers and Google Places coords. */
export function googleMapsDirectionsUrl(
  dest: { lat: number; lng: number; name?: string },
  from?: GeoPoint
): string {
  const destination = `${dest.lat},${dest.lng}`;
  if (from) {
    return `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${destination}`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}`;
}

export function localMatchToNearbyStore(
  match: LocalStoreMatch,
  from: GeoPoint
): NearbyStore {
  const { maker, distanceMi, matchingProducts, bestAvailability } = match;
  const top = matchingProducts[0];
  const availabilityHint =
    top?.availability.etaNote ??
    (bestAvailability === "in_stock"
      ? "Likely in stock (demo)"
      : bestAvailability === "limited"
        ? "Limited stock (demo)"
        : bestAvailability === "pickup_only"
          ? "Pickup available (demo)"
          : "Call ahead (demo)");

  return {
    id: maker.id,
    name: maker.name,
    city: maker.city,
    address: maker.address,
    distanceMi,
    lat: maker.lat,
    lng: maker.lng,
    blurb: maker.blurb,
    source: "forest-buddies",
    hoursHint: maker.hoursHint,
    availabilityHint,
    matchingProductNames: matchingProducts.map((p) => p.product.name),
    shopSlug: maker.shopSlug,
    mapsUrl: googleMapsStoreUrl(maker),
    directionsUrl: googleMapsDirectionsUrl(maker, from),
    websiteUrl: maker.websiteUrl,
  };
}

export function localMatchesToNearbyStores(
  matches: LocalStoreMatch[],
  from: GeoPoint
): NearbyStore[] {
  return matches.map((m) => localMatchToNearbyStore(m, from));
}

/** Build a practical Google Text query from vision / product context. */
export function buildPlacesSearchQuery(input: {
  categoryHint?: string | null;
  labels?: string[];
  productNames?: string[];
  cityLabel?: string;
  country?: LocationCountry;
}): string {
  const label = input.labels?.[0] ?? input.categoryHint ?? "eco products";
  const product = input.productNames?.[0];
  const city = (input.cityLabel ?? "").split(/[\u2014-]/)[0]?.trim() ?? "";
  const focus = product ? `${product}` : `${label}`;
  const hint = (input.categoryHint ?? "").toLowerCase();
  const grocery =
    hint.includes("grocery") ||
    hint.includes("supermarket") ||
    hint.includes("retail");

  if (input.country === "gb" && grocery) {
    return `Sainsbury's Tesco Waitrose supermarket grocery store near ${city} UK`
      .replace(/\s+/g, " ")
      .trim();
  }
  if (input.country === "gb") {
    return `zero waste eco shop ${focus} near ${city} UK`
      .replace(/\s+/g, " ")
      .trim();
  }
  if (grocery) {
    return `grocery supermarket Whole Foods Target near ${city}`
      .replace(/\s+/g, " ")
      .trim();
  }
  return `sustainable eco store ${focus} near ${city}`
    .replace(/\s+/g, " ")
    .trim();
}
