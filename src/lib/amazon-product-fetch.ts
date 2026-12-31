/**
 * Best-effort Amazon product detail fetch (title, image, price, description).
 * Used by admin bulk import. Parses public product HTML — no PA-API keys.
 *
 * Uses node:https (not undici fetch) — Amazon often 503s TLS-fingerprinted
 * fetch() from datacenter IPs while https.request still returns product HTML.
 * Desktop /dp pages 503 first; the mobile /gp/aw/d page often still returns
 * title, photo, and buybox. When Amazon blocks product HTML, fall back to
 * unpaid markdown readers (urltomarkdown, then markdown.new, then jina) and
 * the UK search card for the same ASIN. UK pages keep GBP only.
 * Datacenter IPs are often treated as a non-UK delivery location, which
 * empties the featured buybox. Set a UK postcode before trusting a price,
 * then refetch the selected product page.
 * A UK 404 is not treated as a robot block, and reader interstitial titles
 * such as “Converted Content” are discarded. Last resort: CDN image by ASIN
 * plus a clean slug/ISBN title that does not expose the raw ASIN.
 * Featured buybox / one-time GBP wins. Subscribe & Save, other-seller,
 * related-product, and multi-option twister “from” amounts are ignored.
 * A selected ASIN with exactly one option may use that current from-price.
 * Fetch order: confirm the UK page loaded and is available, then title and
 * main image, then GBP price only if available, then category.
 * Category is detected from Amazon department / breadcrumbs when possible.
 */

import https from "node:https";
import { URL } from "node:url";
import zlib from "node:zlib";

import {
  amazonCdnImageUrl,
  extractAsinFromAmazonHtml,
  extractAsinFromAmazonUrl,
  getAmazonHost,
  isBareAmazonAsin,
  normalizeAmazonProductUrl,
  titleFromAmazonProductUrl,
} from "@/lib/amazon-affiliate";
import { detectAmazonCatalogCategory } from "@/lib/amazon-category";
import { isWeakAmazonProductImage } from "@/lib/amazon-catalog-display";

export { amazonCdnImageUrl };

export type AmazonProductDetails = {
  asin: string | null;
  title: string | null;
  imageUrl: string | null;
  /** Numeric price in the listing currency when parsed */
  price: number | null;
  /** ISO-ish currency hint when known (GBP preferred for .co.uk) */
  currency: string | null;
  description: string | null;
  /** Catalog category mapped from the Amazon page, or null when unknown. */
  category: string | null;
  /** True when category came from Amazon signals or the product title. */
  categoryDetected: boolean;
  /**
   * UK stock. `false` = currently unavailable (do not save a price).
   * `true` = in stock / buyable. `null` = page did not confirm either way.
   */
  available: boolean | null;
  /** True when we got a real product title (not ASIN placeholder). */
  detailsFetched: boolean;
  sourceUrl: string;
};

const FETCH_TIMEOUT_MS = 8_000;
const READER_TIMEOUT_MS = 12_000;
const RETRY_DELAY_MS = 1_100;
const BLOCK_RETRY_DELAY_MS = 2_200;
/** Keep one admin fetch inside Vercel maxDuration (60s) even when Amazon blocks. */
const FETCH_BUDGET_MS = 48_000;
const UK_SESSION_TTL_MS = 20 * 60 * 1000;

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";

const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1";

const AMAZON_HTML_HEADERS: Record<string, string> = {
  "User-Agent": BROWSER_UA,
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
  "Accept-Language": "en-GB,en;q=0.9",
  "Accept-Encoding": "gzip, deflate, br",
  "Cache-Control": "max-age=0",
  Cookie: "i18n-prefs=GBP; lc-acbuk=en_GB",
  Referer: "https://www.amazon.co.uk/",
  DNT: "1",
  "Upgrade-Insecure-Requests": "1",
  "Sec-CH-UA":
    '"Google Chrome";v="133", "Chromium";v="133", "Not_A Brand";v="24"',
  "Sec-CH-UA-Mobile": "?0",
  "Sec-CH-UA-Platform": '"Windows"',
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "same-origin",
  "Sec-Fetch-User": "?1",
  Connection: "keep-alive",
};

const AMAZON_MOBILE_HEADERS: Record<string, string> = {
  ...AMAZON_HTML_HEADERS,
  "User-Agent": MOBILE_UA,
  "Sec-CH-UA-Mobile": "?1",
  "Sec-CH-UA-Platform": '"iOS"',
};

/** Glow location AJAX rejects the heavier document-navigation headers. */
const AMAZON_AJAX_HEADERS: Record<string, string> = {
  "User-Agent": BROWSER_UA,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-GB,en;q=0.9",
  "Accept-Encoding": "gzip, deflate, br",
  Cookie: "i18n-prefs=GBP; lc-acbuk=en_GB",
  Referer: "https://www.amazon.co.uk/",
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isIsbnAsin(asin: string | null): boolean {
  return Boolean(asin && /^[0-9]{9}[0-9X]$/.test(asin));
}

function isUsableProductImage(url: string | null | undefined): boolean {
  const current = String(url ?? "").trim();
  return Boolean(current) && !isWeakAmazonProductImage(current);
}

function looksLikeNotFoundHtml(html: string): boolean {
  const head = html.slice(0, 4000);
  return (
    /<title[^>]*>\s*Page Not Found/i.test(head) ||
    /Looking for something\?/i.test(head) ||
    /cs_404_logo/i.test(head)
  );
}

function looksLikeBlockedHtml(html: string): boolean {
  const head = html.slice(0, 4000);
  if (looksLikeNotFoundHtml(html)) return false;
  return (
    /api-services-support@amazon\.com/i.test(head) ||
    /Robot Check/i.test(head) ||
    /<title[^>]*>\s*503\s*-/i.test(head) ||
    /Just a moment\.\.\./i.test(head) ||
    /AuthenticationRequiredError/i.test(head)
  );
}

function looksLikeReaderInterstitial(text: string): boolean {
  const head = text.slice(0, 1200);
  return (
    /click the button below to continue shopping/i.test(head) ||
    /^Title:\s*Converted Content\s*$/im.test(head) ||
    (/continue shopping/i.test(head) && /conditions of use/i.test(head))
  );
}

const UNAVAILABLE_COPY_RE =
  /currently unavailable|temporarily out of stock|\bout of stock\b|we don't know when or if this item will be back in stock|we do not know when or if this item will be back in stock|this item is currently unavailable/i;

function amazonHtmlHasFeaturedGbpPrice(html: string): boolean {
  return /customerVisiblePrice\]\[displayString\]"\s+value="(?:£|&pound;|GBP)/i.test(
    html
  );
}

/** True when the UK page still offers Add to basket / Buy now. */
export function amazonHtmlHasBuyBox(html: string): boolean {
  if (!html) return false;
  return (
    /id=["']add-to-cart-button["']/i.test(html) ||
    /name=["']submit\.add-to-cart["']/i.test(html) ||
    /id=["']buy-now-button["']/i.test(html) ||
    /id=["']submit\.buy-now["']/i.test(html)
  );
}

function amazonAvailabilityRegion(html: string): string {
  return [
    html.match(/id=["']availability["'][\s\S]{0,1400}/i)?.[0],
    html.match(/id=["']outOfStock["'][\s\S]{0,900}/i)?.[0],
    html.match(/id=["']buybox["'][\s\S]{0,2800}/i)?.[0],
    html.match(/id=["']desktop_buybox["'][\s\S]{0,2800}/i)?.[0],
    html.match(/id=["']qualifiedBuybox["'][\s\S]{0,2800}/i)?.[0],
    html.match(/id=["']availability_feature_div["'][\s\S]{0,1400}/i)?.[0],
  ]
    .filter(Boolean)
    .join("\n");
}

function jsonLdStock(html: string): "in" | "out" | null {
  for (const m of html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  )) {
    const raw = m[1] || "";
    if (/OutOfStock|Discontinued|SoldOut/i.test(raw)) return "out";
    if (/InStock|LimitedAvailability|PreOrder/i.test(raw)) return "in";
  }
  return null;
}

/**
 * Read UK availability before title, image, or price.
 * Featured GBP / buy box wins over related-item copy. Missing buy box on a
 * full product page with an availability widget is treated as unavailable.
 */
export function detectAmazonProductAvailability(html: string): {
  available: boolean | null;
} {
  if (!html || looksLikeNotFoundHtml(html) || looksLikeBlockedHtml(html)) {
    return { available: null };
  }
  if (!looksLikeProductHtml(html) && html.length < 400) {
    return { available: null };
  }

  if (amazonHtmlHasFeaturedGbpPrice(html)) return { available: true };

  const region = amazonAvailabilityRegion(html);
  if (region && UNAVAILABLE_COPY_RE.test(region)) return { available: false };
  if (/id=["']outOfStock["']/i.test(html)) return { available: false };

  const stock = jsonLdStock(html);
  if (stock === "out") return { available: false };

  if (
    /we don't know when or if this item will be back in stock/i.test(html) ||
    /Currently unavailable/i.test(html)
  ) {
    return { available: false };
  }

  if (amazonHtmlHasBuyBox(html) || stock === "in") return { available: true };

  const looksFullPage =
    html.length > 20_000 ||
    /id=["'](?:availability|buybox|desktop_buybox|qualifiedBuybox|outOfStock|availability_feature_div)["']/i.test(
      html
    );
  if (
    looksFullPage &&
    looksLikeProductHtml(html) &&
    !amazonHtmlHasBuyBox(html) &&
    !amazonHtmlHasFeaturedGbpPrice(html) &&
    (/id=["']availability["']/i.test(html) ||
      /see all buying options/i.test(html))
  ) {
    return { available: false };
  }

  return { available: null };
}

/** True when the UK product page has no current selling offer. */
export function amazonHtmlCurrentlyUnavailable(html: string): boolean {
  if (!html) return false;
  if (amazonHtmlHasFeaturedGbpPrice(html)) return false;
  return detectAmazonProductAvailability(html).available === false;
}

export function amazonReaderCurrentlyUnavailable(text: string): boolean {
  if (!text) return false;
  if (/"displayPrice"\s*:\s*"(?:£|GBP)/i.test(text) && !UNAVAILABLE_COPY_RE.test(text)) {
    return false;
  }
  return UNAVAILABLE_COPY_RE.test(text);
}

function looksLikeProductHtml(html: string): boolean {
  return (
    /id=["']productTitle["']/i.test(html) ||
    /id=["']title["']/i.test(html) ||
    /property=["']og:title["']/i.test(html) ||
    /"hiRes"\s*:/.test(html)
  );
}

function clipTitle(title: string, max = 200): string {
  const t = title.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return (sp >= 80 ? cut.slice(0, sp) : cut).trim();
}

function budgetLeft(startedAt: number): number {
  return FETCH_BUDGET_MS - (Date.now() - startedAt);
}

function unescapeReaderMarkdown(text: string): string {
  return text
    .replace(/\\"/g, '"')
    .replace(/\\_/g, "_")
    .replace(/\\\[/g, "[")
    .replace(/\\\]/g, "]");
}

function upgradeAmazonImageUrl(url: string): string {
  return url.replace(
    /\._(?:AC_)?(?:US|SS|SR|UL|SX|SY|SL|UF)[^.]*_(?=\.(?:jpg|png))/i,
    "._AC_SL1500_"
  );
}

function normalizeAmazonImageCandidate(raw: string): string | null {
  const original = raw.replace(/\\u002F/g, "/").replace(/\\\//g, "/").trim();
  if (!original || isWeakAmazonProductImage(original)) return null;
  const upgraded = upgradeAmazonImageUrl(original);
  return isWeakAmazonProductImage(upgraded) ? null : upgraded;
}

function isWeakAmazonTitle(title: string | null | undefined): boolean {
  if (!title) return true;
  const t = title.trim();
  return (
    !t ||
    /^amazon(\.co\.uk|\.com)?$/i.test(t) ||
    /^page not found$/i.test(t) ||
    /^503\b/i.test(t) ||
    /^Amazon product [A-Z0-9]{8,10}$/i.test(t) ||
    /^amazon uk product$/i.test(t) ||
    /^converted content$/i.test(t) ||
    /^continue shopping$/i.test(t) ||
    /^click the button below to continue shopping$/i.test(t)
  );
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      const code = Number.parseInt(h, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    });
}

function collapseWs(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** Canonical product page URL for fetching (strips tag noise, keeps host/ASIN). */
export function amazonProductFetchUrl(
  affiliateOrProductUrl: string,
  asinHint?: string | null
): string {
  const normalized = normalizeAmazonProductUrl(affiliateOrProductUrl);
  let host = getAmazonHost();
  let asin = asinHint?.replace(/[^A-Za-z0-9]/g, "").toUpperCase() || null;

  try {
    const url = new URL(normalized);
    const h = url.hostname.replace(/^www\./, "").toLowerCase();
    if (h.includes("amazon.")) {
      host = url.hostname.toLowerCase().startsWith("www.")
        ? url.hostname.toLowerCase()
        : `www.${h}`;
    }
    asin = asin || extractAsinFromAmazonUrl(normalized);
  } catch {
    // keep defaults
  }

  if (asin && asin.length >= 8) {
    return `https://${host}/dp/${asin}`;
  }
  return normalized.split("?")[0] || normalized;
}

function metaContent(html: string, nameOrProp: string): string | null {
  const escaped = nameOrProp.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
      "i"
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']${escaped}["']`,
      "i"
    ),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) return decodeHtmlEntities(m[1]);
  }
  return null;
}

function extractTitle(html: string): string | null {
  const productTitle = html.match(
    /id=["']productTitle["'][^>]*>\s*([^<]+)/i
  );
  if (productTitle?.[1]) {
    const t = collapseWs(decodeHtmlEntities(productTitle[1]));
    if (t) return clipTitle(t);
  }

  const mobileTitle = html.match(/id=["']title["'][^>]*>\s*([^<]+)/i);
  if (mobileTitle?.[1]) {
    const t = collapseWs(decodeHtmlEntities(mobileTitle[1]));
    if (t && !/^amazon\b/i.test(t)) return clipTitle(t);
  }

  const og = metaContent(html, "og:title");
  if (og) {
    const cleaned = collapseWs(
      og.replace(/\s*[|:]\s*Amazon\.co\.uk.*$/i, "").replace(/\s*[|:]\s*Amazon\.com.*$/i, "")
    );
    if (cleaned && !/^amazon\b/i.test(cleaned)) return clipTitle(cleaned);
  }

  const titleTag = html.match(/<title[^>]*>\s*([^<]+)/i);
  if (titleTag?.[1]) {
    let t = collapseWs(decodeHtmlEntities(titleTag[1]));
    t = t
      .replace(/\s*[|:]\s*Amazon\.co\.uk.*$/i, "")
      .replace(/\s*[|:]\s*Amazon\.com.*$/i, "")
      .replace(/\s*:\s*Amazon\.ca.*$/i, "")
      .trim();
    if (
      t &&
      !/^page not found$/i.test(t) &&
      !/^amazon\.co\.uk$/i.test(t) &&
      !/^amazon\.com$/i.test(t)
    ) {
      return clipTitle(t);
    }
  }

  return null;
}

function extractImage(html: string, asin: string | null): string | null {
  const candidates: string[] = [];
  const push = (raw: string | null | undefined) => {
    if (!raw) return;
    const url = normalizeAmazonImageCandidate(raw);
    if (!url || !/^https:\/\//i.test(url)) return;
    if (!isUsableProductImage(url)) return;
    if (!candidates.includes(url)) candidates.push(url);
  };

  for (const m of html.matchAll(
    /"hiRes"\s*:\s*"(https:\/\/m\.media-amazon\.com\/images\/[^"]+)"/gi
  )) {
    push(m[1]);
  }

  const landing = html.match(
    /id=["']landingImage["'][^>]+(?:data-old-hires|src)=["'](https:\/\/[^"']+)["']/i
  );
  push(landing?.[1]);

  const oldHires = html.match(/data-old-hires=["'](https:\/\/[^"']+)["']/i);
  push(oldHires?.[1]);

  push(metaContent(html, "og:image"));

  for (const m of html.matchAll(
    /https:\/\/(?:m\.media-amazon\.com|images-eu\.ssl-images-amazon\.com)\/images\/I\/[A-Za-z0-9+._%,-]+\.(?:jpg|png)/gi
  )) {
    push(m[0]);
  }

  const ranked =
    candidates.find((u) => /_AC_SL1[0-9]{3}_/i.test(u)) ||
    candidates.find((u) => /_AC_UF(?:8|9|1000)/i.test(u)) ||
    candidates.find((u) => /_AC_/i.test(u)) ||
    candidates[0];
  if (ranked) return ranked;

  if (asin) return amazonCdnImageUrl(asin);
  return null;
}

function isUntrustedPriceLabel(raw: string): boolean {
  return /with\s+\d+\s+percent\s+savings|subscribe(?:\s*&\s*save)?|per count|\/\s*count|\bfrom\b|was:|rrp/i.test(
    raw
  );
}

function parseMoneyToken(raw: string): { price: number; currency: string } | null {
  const s = collapseWs(decodeHtmlEntities(raw.replace(/&pound;/gi, "£")));
  if (!s) return null;
  if (isUntrustedPriceLabel(s) && !/one[-\s]?time price/i.test(s)) return null;

  // £12.99 / GBP 12.99 / 12.99 GBP
  const gbp = s.match(/(?:£|GBP\s*)([0-9]{1,5}(?:,[0-9]{3})*(?:\.[0-9]{2})?)/i);
  if (gbp?.[1]) {
    const n = Number(gbp[1].replace(/,/g, ""));
    if (Number.isFinite(n) && n >= 0) return { price: n, currency: "GBP" };
  }

  const usd = s.match(/(?:US\$|USD\s*|\$)\s*([0-9]{1,5}(?:,[0-9]{3})*(?:\.[0-9]{2})?)/i);
  if (usd?.[1]) {
    const n = Number(usd[1].replace(/,/g, ""));
    if (Number.isFinite(n) && n >= 0) return { price: n, currency: "USD" };
  }

  const eur = s.match(/(?:€|EUR\s*)([0-9]{1,5}(?:,[0-9]{3})*(?:\.[0-9]{2})?)/i);
  if (eur?.[1]) {
    const n = Number(eur[1].replace(/,/g, ""));
    if (Number.isFinite(n) && n >= 0) return { price: n, currency: "EUR" };
  }

  return null;
}

/**
 * Prefer GBP prices from buybox / core price widgets only.
 * Skips broad page-wide £ scans (those often hit related-product carousels).
 */
function roundGbp(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/**
 * Twister JSON can list a selected-ASIN offer. A multi-option “from £x”
 * amount is not the featured buybox price and must not be saved as one.
 * A selected ASIN with exactly “1 option from £x” is that product’s current offer.
 */
export function extractTwisterOfferPrice(
  html: string,
  asin: string | null | undefined
): { price: number; currency: "GBP" } | null {
  const clean = asin?.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (!clean || clean.length < 8) return null;
  const marker = new RegExp(
    `"defaultAsin"\\s*:\\s*"${clean}"([\\s\\S]{0,900}?)(?="defaultAsin"|$)`,
    "i"
  );
  const block = html.match(marker)?.[0];
  if (!block) return null;
  if (!/"dimensionValueState"\s*:\s*"SELECTED"/i.test(block)) return null;

  const olp = block.match(/"olpMessage"\s*:\s*"([^"]*)"/i)?.[1] ?? "";
  const singleOptionFrom = /^\s*1 option from\s*£/i.test(olp);
  if (
    !singleOptionFrom &&
    (/\bfrom\b/i.test(olp) || /\boptions?\b/i.test(olp))
  ) {
    return null;
  }

  const raw = block.match(
    /"priceWithoutCurrencySymbol"\s*:\s*"([0-9]+(?:\.[0-9]+)?)"/
  );
  if (raw?.[1]) {
    const n = roundGbp(Number(raw[1]));
    if (Number.isFinite(n) && n > 0 && n <= 50_000) {
      return { price: n, currency: "GBP" };
    }
  }

  const current = olp.match(/£\s*([0-9]{1,5}(?:\.[0-9]{2})?)/);
  if (current?.[1]) {
    const n = roundGbp(Number(current[1]));
    if (Number.isFinite(n) && n > 0 && n <= 50_000) {
      return { price: n, currency: "GBP" };
    }
  }
  return null;
}

function extractVisiblePriceForAsin(
  html: string,
  asin?: string | null
): { price: number; currency: string } | null {
  const clean = asin?.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const blocks = [
    ...html.matchAll(
      /customerVisiblePrice\]\[amount\]"\s+value="([0-9]+(?:\.[0-9]+)?)"[\s\S]{0,500}?customerVisiblePrice\]\[currencyCode\]"\s+value="([A-Z]{3})"[\s\S]{0,500}?customerVisiblePrice\]\[displayString\]"\s+value="([^"]+)"[\s\S]{0,240}?name="items\[0\.base\]\[asin\]"\s+value="([A-Z0-9]{8,})"/gi
    ),
  ];
  for (const block of blocks) {
    const blockAsin = block[4]?.toUpperCase();
    if (clean && blockAsin && blockAsin !== clean) continue;
    const display = parseMoneyToken(block[3] || "");
    if (display && display.price > 0) return display;
    const n = Number(block[1]);
    if (Number.isFinite(n) && n > 0 && n <= 50_000) {
      return { price: n, currency: block[2] || "GBP" };
    }
  }
  return null;
}

function extractJsonLdPrice(
  html: string
): { price: number; currency: string } | null {
  for (const m of html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  )) {
    const raw = m[1]?.trim();
    if (!raw) continue;
    try {
      const data = JSON.parse(raw) as unknown;
      const nodes = Array.isArray(data) ? data : [data];
      for (const node of nodes) {
        if (!node || typeof node !== "object") continue;
        const offers = (node as { offers?: unknown }).offers;
        const offerList = Array.isArray(offers) ? offers : offers ? [offers] : [];
        for (const offer of offerList) {
          if (!offer || typeof offer !== "object") continue;
          const rec = offer as {
            price?: string | number;
            priceCurrency?: string;
            availability?: string;
          };
          if (/OutOfStock|Discontinued|SoldOut/i.test(String(rec.availability || ""))) {
            continue;
          }
          const n = Number(rec.price);
          if (Number.isFinite(n) && n > 0 && n <= 50_000) {
            return {
              price: n,
              currency: rec.priceCurrency || "GBP",
            };
          }
        }
      }
    } catch {
      const price = raw.match(/"price"\s*:\s*"?([0-9]+(?:\.[0-9]+)?)"?/);
      const currency = raw.match(/"priceCurrency"\s*:\s*"([A-Z]{3})"/);
      if (price?.[1]) {
        const n = Number(price[1]);
        if (Number.isFinite(n) && n > 0 && n <= 50_000) {
          return { price: n, currency: currency?.[1] || "GBP" };
        }
      }
    }
  }
  return null;
}

export function extractPrice(
  html: string,
  asin?: string | null
): {
  price: number | null;
  currency: string | null;
} {
  const candidates: { price: number; currency: string; rank: number }[] = [];

  const push = (raw: string, rank: number) => {
    const parsed = parseMoneyToken(raw);
    if (!parsed) return;
    if (parsed.price <= 0 || parsed.price > 50_000) return;
    candidates.push({ ...parsed, rank });
  };

  // Availability is checked before any price extraction. Related-item or
  // leftover hidden amounts must not become a catalog price.
  if (amazonHtmlCurrentlyUnavailable(html)) {
    return { price: null, currency: null };
  }

  const asinVisible = extractVisiblePriceForAsin(html, asin);
  if (asinVisible) {
    candidates.push({ ...asinVisible, rank: 0 });
  }

  const visible = html.match(
    /customerVisiblePrice\]\[displayString\]"\s+value="([^"]+)"/i
  );
  if (visible?.[1]) push(visible[1], 0);

  const visibleAmount = html.match(
    /customerVisiblePrice\]\[amount\]"\s+value="([0-9]+(?:\.[0-9]+)?)"/i
  );
  const visibleCurrency = html.match(
    /customerVisiblePrice\]\[currencyCode\]"\s+value="([A-Z]{3})"/i
  );
  if (visibleAmount?.[1]) {
    const n = Number(visibleAmount[1]);
    if (Number.isFinite(n) && n > 0 && n <= 50_000) {
      candidates.push({
        price: n,
        currency: visibleCurrency?.[1] || "GBP",
        rank: 0,
      });
    }
  }

  const oneTime = html.match(
    /One[-\s]?Time Price:\s*((?:£|&pound;|GBP)\s*[0-9]{1,5}(?:\.[0-9]{2})?)/i
  );
  if (oneTime?.[1]) push(oneTime[1], 0);

  const jsonLd = extractJsonLdPrice(html);
  if (jsonLd) candidates.push({ ...jsonLd, rank: 1 });

  const payLabel = html.match(
    /id=["']apex-pricetopay-accessibility-label["'][^>]*>\s*([^<]+)/i
  );
  if (payLabel?.[1] && !isUntrustedPriceLabel(payLabel[1])) push(payLabel[1], 0);

  for (const id of [
    "price_inside_buybox",
    "priceblock_ourprice",
    "priceblock_dealprice",
    "priceblock_saleprice",
    "apexPriceToPay",
  ]) {
    const block = html.match(
      new RegExp(`id=["']${id}["'][^>]*>\\s*([^<]{0,40})`, "i")
    );
    if (block?.[1]) push(block[1], 0);
  }

  const payBlocks = [
    ...html.matchAll(
      /(?:apex-pricetopay-value|priceToPay)[\s\S]{0,500}/gi
    ),
  ].map((m) => m[0]);
  for (const block of payBlocks) {
    for (const m of block.matchAll(
      /<span class=["']a-offscreen["']>\s*([^<]+)/gi
    )) {
      if (m[1]?.trim()) push(m[1], 0);
    }
  }

  // High-confidence buybox / core price containers only
  const priceBlocks = [
    ...html.matchAll(
      /id=["'](?:corePriceDisplay_desktop_feature_div|corePrice_feature_div|corePrice_desktop|corePrice_mobile_feature_div|apex_desktop|apex_desktop_newAccordionRow|priceInsideBuyBox_feature_div|price_inside_buybox|priceblock_ourprice|priceblock_dealprice|priceblock_saleprice|tp_price_block_total_price_ww|newBuyBoxPrice|qualifiedBuybox|almBuyBox_feature_div)["'][\s\S]{0,6000}/gi
    ),
  ].map((m) => m[0]);

  for (const block of priceBlocks) {
    for (const m of block.matchAll(
      /<span class=["']a-offscreen["']>\s*([^<]+)/gi
    )) {
      if (m[1]?.trim()) push(m[1], 1);
    }
    const wholeFrac = block.match(
      /a-price-symbol["']>\s*£\s*<\/span>\s*<span class=["']a-price-whole["']>\s*([0-9,]+)(?:\s*<span class=["']a-price-decimal["']>[^<]*<\/span>)?\s*<\/span>\s*<span class=["']a-price-fraction["']>\s*([0-9]{2})/i
    );
    if (wholeFrac) {
      const n = Number(
        `${wholeFrac[1].replace(/,/g, "")}.${wholeFrac[2]}`
      );
      if (Number.isFinite(n)) {
        candidates.push({ price: n, currency: "GBP", rank: 1 });
      }
    }
  }

  for (const m of html.matchAll(/"priceAmount"\s*:\s*([0-9]+(?:\.[0-9]+)?)/g)) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n >= 0 && n <= 50_000) {
      const cur = html.match(/"priceCurrency"\s*:\s*"([A-Z]{3})"/);
      candidates.push({
        price: n,
        currency: cur?.[1] || "GBP",
        rank: 2,
      });
    }
  }

  // JSON displayPrice near buybox scripts
  for (const m of html.matchAll(
    /"displayPrice"\s*:\s*"((?:£|GBP|US\$|USD|\$|€|EUR)[^"]{1,20})"/gi
  )) {
    if (m[1]) push(m[1], 2);
  }

  if (candidates.length === 0) {
    // Only a confirmed selected-ASIN current offer, never a lower “from” price.
    const twister = extractTwisterOfferPrice(html, asin);
    if (twister) return twister;
    return { price: null, currency: null };
  }

  candidates.sort((a, b) => {
    const cur = (c: string) => (c === "GBP" ? 0 : c === "USD" ? 1 : 2);
    return cur(a.currency) - cur(b.currency) || a.rank - b.rank;
  });
  const best = candidates[0]!;
  return { price: best.price, currency: best.currency };
}

function extractDescription(html: string): string | null {
  const meta = metaContent(html, "description") || metaContent(html, "og:description");
  if (meta) {
    const t = collapseWs(meta);
    if (t.length >= 20) return t.slice(0, 500);
  }

  const bullets = html.match(
    /id=["']feature-bullets["'][\s\S]{0,6000}?<ul[\s\S]{0,6000}?<\/ul>/i
  );
  if (bullets?.[0]) {
    const items = [...bullets[0].matchAll(/<span[^>]*class=["'][^"']*a-list-item[^"']*["'][^>]*>\s*([\s\S]*?)<\/span>/gi)]
      .map((m) => collapseWs(decodeHtmlEntities(m[1].replace(/<[^>]+>/g, " "))))
      .filter((t) => t.length > 12 && !/about this item/i.test(t));
    if (items.length) {
      return items.slice(0, 3).join(" ").slice(0, 500);
    }
  }

  return null;
}

function pickReaderImage(text: string, asin: string | null): string | null {
  // Only trust images near the top of the reader output. Later matches are
  // often sponsored carousel ads for a different ASIN.
  const head = text.slice(0, 4_000);
  const urls = [
    ...head.matchAll(
      /https:\/\/(?:m\.media-amazon\.com|images-eu\.ssl-images-amazon\.com)\/images\/I\/[A-Za-z0-9+._%,-]+\.(?:jpg|png)/gi
    ),
  ].map((m) => m[0]);
  const ranked = urls
    .map((u) => normalizeAmazonImageCandidate(u))
    .filter((u): u is string => Boolean(u) && isUsableProductImage(u) && !/\/images\/G\//i.test(u!));
  const hi =
    ranked.find((u) => /_AC_SL1[0-9]{3}_/i.test(u)) ||
    ranked.find((u) => /_AC_SX6[0-9]{2}_/i.test(u)) ||
    ranked[0];
  if (hi) return hi;
  return asin ? amazonCdnImageUrl(asin) : null;
}

function extractReaderPrice(text: string): {
  price: number | null;
  currency: string | null;
} {
  const display = text.match(/"displayPrice"\s*:\s*"([^"]{1,28})"/i);
  if (display?.[1]) {
    const parsed = parseMoneyToken(display[1].replace(/\u00a0/g, " "));
    if (parsed) return parsed;
  }
  const amount = text.match(/"priceAmount"\s*:\s*([0-9]+(?:\.[0-9]+)?)/);
  if (amount?.[1]) {
    const n = Number(amount[1]);
    if (Number.isFinite(n) && n >= 0 && n <= 50_000) {
      const cur = text.match(/"priceCurrency"\s*:\s*"([A-Z]{3})"/);
      return { price: n, currency: cur?.[1] || "GBP" };
    }
  }

  // Buybox-adjacent amounts in reader markdown; skip per-count and delivery.
  const buybox = text.match(
    /(?:^|\n)#\s+[^\n]{8,200}[\s\S]{0,1200}/
  );
  const window = buybox?.[0] || text.slice(0, 8000);
  for (const m of window.matchAll(
    /(£|GBP|USD|US\$|EUR|€)\s*([0-9]{1,5}(?:\.[0-9]{2})?)/gi
  )) {
    const around = window.slice(Math.max(0, (m.index ?? 0) - 28), (m.index ?? 0) + 32);
    if (/per count|delivery|RRP|\/\s*count/i.test(around)) continue;
    const parsed = parseMoneyToken(`${m[1]}${m[2]}`);
    if (parsed && parsed.price > 0) return parsed;
  }
  return { price: null, currency: null };
}

/** Parse Jina/reader markdown (or mixed HTML) from a UK product page. */
export function parseAmazonReaderText(
  text: string,
  opts: { sourceUrl: string; asin?: string | null }
): AmazonProductDetails {
  const asin =
    opts.asin?.replace(/[^A-Za-z0-9]/g, "").toUpperCase() ||
    extractAsinFromAmazonUrl(opts.sourceUrl);

  const raw = unescapeReaderMarkdown(text);

  if (
    /503\s*-\s*Service Unavailable/i.test(raw.slice(0, 400)) ||
    looksLikeBlockedHtml(raw) ||
    looksLikeReaderInterstitial(raw) ||
    looksLikeNotFoundHtml(raw) ||
    /page not found/i.test(raw.slice(0, 400))
  ) {
    return emptyDetails(asin, opts.sourceUrl);
  }

  if (/<html[\s>]/i.test(raw) && /productTitle/i.test(raw)) {
    return parseAmazonProductHtml(raw, opts);
  }

  const titleLine = raw.match(/^Title:\s*(.+)$/m)?.[1] ?? null;
  let title = titleLine
    ? collapseWs(
        decodeHtmlEntities(titleLine)
          .replace(/\s*[|:]\s*Amazon\.co\.uk.*$/i, "")
          .replace(/\s*[|:]\s*Amazon\.com.*$/i, "")
      )
    : null;
  if (isWeakAmazonTitle(title)) {
    const heading = raw.match(/^#\s+(.+)$/m)?.[1] ?? null;
    title = heading ? clipTitle(collapseWs(decodeHtmlEntities(heading))) : null;
  }
  if (isWeakAmazonTitle(title)) {
    const front = raw.match(
      /!\[[^\]]*\]\(https:\/\/m\.media-amazon\.com\/images\/I\/[^)]+\)\s+([^\n]{12,200})/
    )?.[1];
    title = front ? clipTitle(collapseWs(decodeHtmlEntities(front))) : null;
  }
  if (isWeakAmazonTitle(title)) title = null;
  else if (title) title = clipTitle(title);

  const unavailable = amazonReaderCurrentlyUnavailable(raw);
  const imageUrl = pickReaderImage(raw, asin);
  const extracted = unavailable
    ? { price: null, currency: null }
    : extractReaderPrice(raw);
  const price = extracted.price;
  const currency = extracted.currency;
  const descMatch = raw.match(
    /(?:^|\n)(?:About this item|Product Description)\s*\n+([\s\S]{40,700}?)(?:\n#{1,3}\s|\n\* \* \*|$)/i
  );
  let description = descMatch?.[1]
    ? collapseWs(descMatch[1].replace(/[#*_`\[\]]/g, " ")).slice(0, 500)
    : null;
  if (
    description &&
    (/https?:\/\//i.test(description) || /feature div|buybox/i.test(description))
  ) {
    description = null;
  }

  const detected = detectAmazonCatalogCategory({
    title,
    readerText: raw,
  });

  return {
    asin,
    title,
    imageUrl,
    price,
    currency,
    description,
    category: detected.detected ? detected.category : null,
    categoryDetected: detected.detected,
    available: unavailable ? false : price != null ? true : null,
    detailsFetched: Boolean(title),
    sourceUrl: opts.sourceUrl,
  };
}

function emptyDetails(
  asin: string | null,
  sourceUrl: string,
  title?: string | null
): AmazonProductDetails {
  return {
    asin,
    title: title && !isWeakAmazonTitle(title) ? title : null,
    imageUrl: asin ? amazonCdnImageUrl(asin) : null,
    price: null,
    currency: null,
    description: null,
    category: null,
    categoryDetected: false,
    available: null,
    detailsFetched: Boolean(title && !isWeakAmazonTitle(title)),
    sourceUrl,
  };
}

function mergeDetails(
  primary: AmazonProductDetails,
  extra: AmazonProductDetails
): AmazonProductDetails {
  const title = primary.title || extra.title;
  const imageUrl =
    (isUsableProductImage(primary.imageUrl) && primary.imageUrl) ||
    (isUsableProductImage(extra.imageUrl) && extra.imageUrl) ||
    primary.imageUrl ||
    extra.imageUrl;
  const available =
    primary.available === true || extra.available === true
      ? true
      : primary.available === false || extra.available === false
        ? false
        : (primary.available ?? extra.available ?? null);
  const price =
    available === false ? null : (primary.price ?? extra.price);
  const currency =
    available === false
      ? null
      : primary.price != null
        ? primary.currency
        : extra.currency;
  const categoryDetected = Boolean(
    primary.categoryDetected || extra.categoryDetected
  );
  const category = primary.categoryDetected
    ? primary.category
    : extra.categoryDetected
      ? extra.category
      : primary.category || extra.category;
  return {
    asin: primary.asin || extra.asin,
    title,
    imageUrl,
    price,
    currency,
    description: primary.description || extra.description,
    category,
    categoryDetected,
    available,
    detailsFetched: Boolean(title),
    sourceUrl: primary.detailsFetched ? primary.sourceUrl : extra.sourceUrl,
  };
}

function hasFullDetails(details: AmazonProductDetails): boolean {
  return Boolean(
    details.title &&
      details.price != null &&
      details.imageUrl &&
      isUsableProductImage(details.imageUrl)
  );
}

/** Parse Amazon product HTML into catalog fields. Pure — used by tests + fetch. */
export function parseAmazonProductHtml(
  html: string,
  opts: { sourceUrl: string; asin?: string | null }
): AmazonProductDetails {
  const asin =
    opts.asin?.replace(/[^A-Za-z0-9]/g, "").toUpperCase() ||
    extractAsinFromAmazonUrl(opts.sourceUrl) ||
    extractAsinFromAmazonHtml(html);

  if (looksLikeNotFoundHtml(html) || /<title[^>]*>\s*Page Not Found/i.test(html)) {
    return {
      asin,
      title: null,
      imageUrl: null,
      price: null,
      currency: null,
      description: null,
      category: null,
      categoryDetected: false,
      available: null,
      detailsFetched: false,
      sourceUrl: opts.sourceUrl,
    };
  }

  if (/api-services-support@amazon\.com/i.test(html.slice(0, 4000))) {
    return {
      asin,
      title: null,
      imageUrl: asin ? amazonCdnImageUrl(asin) : null,
      price: null,
      currency: null,
      description: null,
      category: null,
      categoryDetected: false,
      available: null,
      detailsFetched: false,
      sourceUrl: opts.sourceUrl,
    };
  }

  // 1. Availability before title, image, or price.
  const availability = detectAmazonProductAvailability(html);
  const unavailable = availability.available === false;

  // 2. Title and main image, even when the listing is unavailable.
  const title = extractTitle(html);
  const imageUrl = extractImage(html, asin);

  // 3. GBP price only when the product is available.
  const { price, currency } = unavailable
    ? { price: null, currency: null }
    : extractPrice(html, asin);
  const description = extractDescription(html);

  const placeholder =
    asin != null ? `Amazon product ${asin}` : "Amazon product";
  const realTitle =
    title && title !== placeholder && !isWeakAmazonTitle(title) ? title : null;

  // 4. Category after the listing details.
  const detected = detectAmazonCatalogCategory({ html, title: realTitle });

  return {
    asin,
    title: realTitle,
    imageUrl,
    price,
    currency,
    description,
    category: detected.detected ? detected.category : null,
    categoryDetected: detected.detected,
    available: unavailable ? false : price != null ? true : availability.available,
    detailsFetched: Boolean(realTitle),
    sourceUrl: opts.sourceUrl,
  };
}

/** Parse a UK search page, keeping only the card for the requested ASIN. */
export function parseAmazonSearchHtml(
  html: string,
  opts: { sourceUrl: string; asin: string }
): AmazonProductDetails {
  const asin = opts.asin.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (
    !asin ||
    looksLikeNotFoundHtml(html) ||
    looksLikeBlockedHtml(html) ||
    html.length < 80
  ) {
    return emptyDetails(asin || null, opts.sourceUrl);
  }

  const marker = new RegExp(
    `(?:data-asin=["']${asin}["']|/dp/${asin}(?:[/?"]|$))`,
    "i"
  );
  const hit = marker.exec(html);
  if (!hit || hit.index == null) {
    return emptyDetails(asin, opts.sourceUrl);
  }

  const window = html.slice(hit.index, hit.index + 5_000);
  const unavailable = UNAVAILABLE_COPY_RE.test(window);
  const titleMatch =
    window.match(/<h2[^>]*>[\s\S]{0,400}?<span[^>]*>\s*([^<]{8,200})/i) ||
    window.match(/aria-label=["']([^"']{8,200})["']/i);
  const title = titleMatch?.[1]
    ? clipTitle(collapseWs(decodeHtmlEntities(titleMatch[1])))
    : null;
  const realTitle = title && !isWeakAmazonTitle(title) ? title : null;

  let imageUrl: string | null = null;
  for (const m of window.matchAll(
    /https:\/\/(?:m\.media-amazon\.com|images-eu\.ssl-images-amazon\.com)\/images\/I\/[A-Za-z0-9+._%,-]+\.(?:jpg|png)/gi
  )) {
    const candidate = normalizeAmazonImageCandidate(m[0]);
    if (candidate && isUsableProductImage(candidate)) {
      imageUrl = candidate;
      break;
    }
  }

  let price: number | null = null;
  let currency: string | null = null;
  if (!unavailable) {
    for (const m of window.matchAll(
      /<span class=["']a-offscreen["']>\s*([^<]+)/gi
    )) {
      const parsed = parseMoneyToken(m[1] || "");
      if (parsed && parsed.currency === "GBP" && parsed.price > 0) {
        price = parsed.price;
        currency = "GBP";
        break;
      }
    }
  }

  const detected = detectAmazonCatalogCategory({
    title: realTitle,
    html: window,
  });

  return {
    asin,
    title: realTitle,
    imageUrl: imageUrl || (asin ? amazonCdnImageUrl(asin) : null),
    price,
    currency,
    description: null,
    category: detected.detected ? detected.category : null,
    categoryDetected: detected.detected,
    available: unavailable ? false : price != null ? true : null,
    detailsFetched: Boolean(realTitle),
    sourceUrl: opts.sourceUrl,
  };
}

function decodeBody(buf: Buffer, encoding: string | undefined): Buffer {
  const enc = (encoding || "").toLowerCase();
  try {
    if (enc.includes("br")) return zlib.brotliDecompressSync(buf);
    if (enc.includes("gzip")) return zlib.gunzipSync(buf);
    if (enc.includes("deflate")) return zlib.inflateSync(buf);
  } catch {
    return buf;
  }
  return buf;
}

type AmazonSession = {
  cookies: string;
};

function mergeCookieHeader(
  existing: string,
  setCookie: string[] | string | undefined
): string {
  const map = new Map<string, string>();
  for (const part of existing.split(";").map((s) => s.trim()).filter(Boolean)) {
    const i = part.indexOf("=");
    if (i > 0) map.set(part.slice(0, i), part.slice(i + 1));
  }
  const incoming = Array.isArray(setCookie)
    ? setCookie
    : setCookie
      ? [setCookie]
      : [];
  for (const cookie of incoming) {
    const first = cookie.split(";")[0] ?? "";
    const i = first.indexOf("=");
    if (i > 0) map.set(first.slice(0, i).trim(), first.slice(i + 1));
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function headersWithSession(
  headers: Record<string, string>,
  session?: AmazonSession
): Record<string, string> {
  if (!session?.cookies) return headers;
  return { ...headers, Cookie: session.cookies };
}

function rememberSessionCookies(
  session: AmazonSession | undefined,
  setCookie: string[] | string | undefined
): void {
  if (!session) return;
  session.cookies = mergeCookieHeader(session.cookies, setCookie);
}

/** True when amazon.co.uk HTML is priced for a non-UK delivery location. */
export function amazonHtmlNeedsUkDelivery(html: string): boolean {
  if (!html) return false;
  if (/cannot be dispatched to your selected delivery location/i.test(html)) {
    return true;
  }
  const country = html.match(/"countryCode"\s*:\s*"([A-Z]{2})"/)?.[1];
  if (country && country !== "GB") return true;
  const deliverTo = html
    .match(/id=["']glow-ingress-line2["'][^>]*>\s*([^<]+)/i)?.[1]
    ?.replace(/\s+/g, " ")
    .trim();
  if (
    deliverTo &&
    !/united kingdom|england|scotland|wales|northern ireland|\buk\b|london/i.test(
      deliverTo
    )
  ) {
    return true;
  }
  return false;
}

function extractGlowToken(html: string): string | null {
  return (
    html.match(/id=["']glowValidationToken["'][^>]*value=["']([^"']+)["']/i)?.[1] ||
    html.match(
      /name=["']glow-validation-token["'][^>]*value=["']([^"']+)["']/i
    )?.[1] ||
    html.match(/CSRF_TOKEN\s*:\s*"([^"]+)"/)?.[1] ||
    html.match(
      /<meta[^>]+name=["']anti-csrftoken-a2z["'][^>]+content=["']([^"']+)["']/i
    )?.[1] ||
    null
  );
}

function extractModalCsrfToken(html: string): string | null {
  return (
    html.match(/CSRF_TOKEN\s*:\s*"([^"]+)"/)?.[1] ||
    html.match(/anti-csrftoken-a2z['"]\s*[:=]\s*['"]([^'"]+)/)?.[1] ||
    extractGlowToken(html)
  );
}

function httpsGet(
  url: string,
  opts?: {
    headers?: Record<string, string>;
    timeoutMs?: number;
    redirectLeft?: number;
    session?: AmazonSession;
    method?: "GET" | "POST";
    body?: string;
  }
): Promise<{ status: number; body: string; finalUrl: string }> {
  const headers = headersWithSession(
    opts?.headers ?? AMAZON_HTML_HEADERS,
    opts?.session
  );
  const timeoutMs = opts?.timeoutMs ?? FETCH_TIMEOUT_MS;
  const redirectLeft = opts?.redirectLeft ?? 4;
  const method = opts?.method ?? "GET";
  const body = opts?.body;

  return new Promise((resolve, reject) => {
    let settled = false;
    const u = new URL(url);
    const req = https.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || 443,
        path: `${u.pathname}${u.search}`,
        method,
        headers:
          body != null
            ? { ...headers, "Content-Length": String(Buffer.byteLength(body)) }
            : headers,
      },
      (res) => {
        rememberSessionCookies(opts?.session, res.headers["set-cookie"]);
        const status = res.statusCode ?? 0;
        const loc = res.headers.location;
        if (status >= 300 && status < 400 && loc && redirectLeft > 0) {
          res.resume();
          const next = new URL(loc, url).toString();
          httpsGet(next, {
            headers,
            timeoutMs,
            redirectLeft: redirectLeft - 1,
            session: opts?.session,
          }).then(resolve, reject);
          return;
        }

        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          if (settled) return;
          settled = true;
          const raw = decodeBody(
            Buffer.concat(chunks),
            typeof res.headers["content-encoding"] === "string"
              ? res.headers["content-encoding"]
              : undefined
          );
          resolve({
            status,
            body: raw.toString("utf8"),
            finalUrl: url,
          });
        });
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error("Amazon product fetch timed out"));
    });
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
    if (body != null) req.write(body);
    req.end();
  });
}

async function setUkDeliveryLocation(
  html: string,
  session: AmazonSession,
  timeoutMs: number,
  referer = "https://www.amazon.co.uk/"
): Promise<boolean> {
  const glowToken = extractGlowToken(html);
  const postChange = async (token: string | null): Promise<boolean> => {
    if (!token) return false;
    try {
      const res = await httpsGet(
        "https://www.amazon.co.uk/portal-migration/hz/glow/address-change?actionSource=glow",
        {
          method: "POST",
          timeoutMs,
          session,
          body: JSON.stringify({
            locationType: "LOCATION_INPUT",
            zipCode: "SW1A 1AA",
            deviceType: "web",
            storeContext: "generic",
            pageType: "Detail",
            actionSource: "glow",
          }),
          headers: {
            ...AMAZON_AJAX_HEADERS,
            Accept: "application/json, text/javascript, */*; q=0.01",
            "Content-Type": "application/json",
            "anti-csrftoken-a2z": token,
            Origin: "https://www.amazon.co.uk",
            Referer: referer,
            "X-Requested-With": "XMLHttpRequest",
          },
        }
      );
      const updated =
        res.status >= 200 &&
        res.status < 300 &&
        /"countryCode"\s*:\s*"GB"/i.test(res.body) &&
        /"isAddressUpdated"\s*:\s*1/.test(res.body);
      if (updated) rememberUkSession(session);
      return updated;
    } catch {
      return false;
    }
  };

  try {
    const modal = await httpsGet(
      "https://www.amazon.co.uk/portal-migration/hz/glow/get-rendered-address-selections?deviceType=desktop&pageType=Detail&storeContext=generic&actionSource=desktop-modal",
      {
        timeoutMs,
        session,
        headers: {
          ...AMAZON_AJAX_HEADERS,
          Accept: "text/html,*/*",
          Referer: referer,
          ...(glowToken ? { "anti-csrftoken-a2z": glowToken } : {}),
        },
      }
    );
    if (await postChange(extractModalCsrfToken(modal.body) || glowToken)) {
      return true;
    }
  } catch {
    // Fall through to a direct glow-token POST.
  }

  if (await postChange(glowToken)) return true;

  // Some glow responses accept the compact postcode with no space.
  const glowTokenRetry = extractGlowToken(html);
  if (!glowTokenRetry) return false;
  try {
    const res = await httpsGet(
      "https://www.amazon.co.uk/portal-migration/hz/glow/address-change?actionSource=glow",
      {
        method: "POST",
        timeoutMs,
        session,
        body: JSON.stringify({
          locationType: "LOCATION_INPUT",
          zipCode: "SW1A1AA",
          deviceType: "web",
          storeContext: "generic",
          pageType: "Detail",
          actionSource: "glow",
        }),
        headers: {
          ...AMAZON_AJAX_HEADERS,
          Accept: "application/json, text/javascript, */*; q=0.01",
          "Content-Type": "application/json",
          "anti-csrftoken-a2z": glowTokenRetry,
          Origin: "https://www.amazon.co.uk",
          Referer: referer,
          "X-Requested-With": "XMLHttpRequest",
        },
      }
    );
    const updated =
      res.status >= 200 &&
      res.status < 300 &&
      /"countryCode"\s*:\s*"GB"/i.test(res.body) &&
      /"isAddressUpdated"\s*:\s*1/.test(res.body);
    if (updated) rememberUkSession(session);
    return updated;
  } catch {
    return false;
  }
}

type AmazonHtmlResult = {
  html: string | null;
  notFound: boolean;
};

async function fetchAmazonHtml(
  url: string,
  headers: Record<string, string> = AMAZON_HTML_HEADERS,
  timeoutMs = FETCH_TIMEOUT_MS,
  session?: AmazonSession
): Promise<AmazonHtmlResult> {
  try {
    const res = await httpsGet(url, { headers, timeoutMs, session });
    if (res.status === 404 || looksLikeNotFoundHtml(res.body || "")) {
      return { html: null, notFound: true };
    }
    if (res.status === 429 || res.status === 503) {
      return { html: null, notFound: false };
    }
    if (res.status < 200 || res.status >= 300) {
      return { html: null, notFound: false };
    }
    if (!res.body || res.body.length < 500) {
      return { html: null, notFound: false };
    }
    if (looksLikeBlockedHtml(res.body)) {
      return { html: null, notFound: false };
    }
    if (!looksLikeProductHtml(res.body) && res.body.length < 20_000) {
      return { html: null, notFound: false };
    }
    return { html: res.body, notFound: false };
  } catch {
    return { html: null, notFound: false };
  }
}

function looksLikeUsefulReaderText(body: string): boolean {
  if (!body || body.length < 80) return false;
  if (looksLikeBlockedHtml(body)) return false;
  if (looksLikeReaderInterstitial(body)) return false;
  if (looksLikeNotFoundHtml(body) || /page not found/i.test(body.slice(0, 400))) {
    return false;
  }
  if (/AuthenticationRequiredError|Payment required/i.test(body.slice(0, 400))) {
    return false;
  }
  return /Title:|# |amazon|£|USD|EUR|media-amazon/i.test(body);
}

async function fetchReaderUrl(
  readerUrl: string,
  headers: Record<string, string>,
  timeoutMs = READER_TIMEOUT_MS
): Promise<string | null> {
  try {
    const res = await httpsGet(readerUrl, {
      timeoutMs,
      headers,
    });
    if (res.status < 200 || res.status >= 300) return null;
    if (!looksLikeUsefulReaderText(res.body)) return null;
    return res.body;
  } catch {
    return null;
  }
}

async function fetchReaderDetails(
  amazonUrl: string,
  asin: string | null,
  deadlineAt = Date.now() + FETCH_BUDGET_MS
): Promise<AmazonProductDetails> {
  const encoded = encodeURIComponent(amazonUrl);
  const readers: { url: string; headers: Record<string, string> }[] = [
    {
      url: `https://urltomarkdown.herokuapp.com/?url=${encoded}`,
      headers: {
        Accept: "text/markdown,text/plain;q=0.9,*/*;q=0.8",
        "User-Agent": BROWSER_UA,
      },
    },
    {
      url: `https://markdown.new/${amazonUrl}`,
      headers: {
        Accept: "text/markdown,text/plain;q=0.9,*/*;q=0.8",
        "User-Agent": BROWSER_UA,
      },
    },
    {
      url: `https://r.jina.ai/${amazonUrl}`,
      headers: {
        Accept: "text/plain",
        "User-Agent": BROWSER_UA,
        "X-Return-Format": "markdown",
        "X-Locale": "en-GB",
      },
    },
  ];

  let best = emptyDetails(asin, amazonUrl);
  for (const reader of readers) {
    const left = deadlineAt - Date.now();
    if (left < 2_500) break;
    const body = await fetchReaderUrl(
      reader.url,
      reader.headers,
      Math.min(READER_TIMEOUT_MS, left)
    );
    if (!body) continue;
    const parsed = parseAmazonReaderText(body, { sourceUrl: amazonUrl, asin });
    // UK catalog cards need a featured GBP amount. Reader EUR/USD is not that offer.
    const ukReader =
      /amazon\.co\.uk/i.test(amazonUrl) &&
      parsed.price != null &&
      (parsed.currency || "GBP") !== "GBP"
        ? { ...parsed, price: null, currency: null }
        : parsed;
    best = mergeDetails(best, ukReader);
    if (hasFullDetails(best)) break;
  }
  return best;
}

async function fetchOpenLibraryTitle(isbn: string): Promise<string | null> {
  try {
    const res = await httpsGet(
      `https://openlibrary.org/isbn/${encodeURIComponent(isbn)}.json`,
      {
        timeoutMs: 8000,
        headers: {
          Accept: "application/json",
          "User-Agent": "ForestBuddiesAdmin/1.0 (catalog import)",
        },
      }
    );
    if (res.status < 200 || res.status >= 300) return null;
    const data = JSON.parse(res.body) as { title?: string };
    const title = data.title?.trim();
    return title && !isWeakAmazonTitle(title) ? title.slice(0, 200) : null;
  } catch {
    return null;
  }
}

let gbpRateCache: { from: string; rate: number; at: number } | null = null;

async function convertAmountToGbp(
  price: number,
  currency: string | null
): Promise<{ price: number; currency: "GBP" } | null> {
  const from = (currency || "GBP").toUpperCase();
  if (from === "GBP") return { price, currency: "GBP" };

  const now = Date.now();
  if (
    gbpRateCache &&
    gbpRateCache.from === from &&
    now - gbpRateCache.at < 6 * 60 * 60 * 1000
  ) {
    return {
      price: Math.round(price * gbpRateCache.rate * 100) / 100,
      currency: "GBP",
    };
  }

  try {
    const res = await httpsGet(
      `https://api.frankfurter.dev/v1/latest?from=${encodeURIComponent(from)}&to=GBP`,
      {
        timeoutMs: 8000,
        headers: {
          Accept: "application/json",
          "User-Agent": "ForestBuddiesAdmin/1.0 (catalog import)",
        },
      }
    );
    if (res.status < 200 || res.status >= 300) return null;
    const data = JSON.parse(res.body) as { rates?: { GBP?: number } };
    const rate = data.rates?.GBP;
    if (!rate || !Number.isFinite(rate)) return null;
    gbpRateCache = { from, rate, at: now };
    return {
      price: Math.round(price * rate * 100) / 100,
      currency: "GBP",
    };
  } catch {
    return null;
  }
}

async function withGbpPrice(
  details: AmazonProductDetails
): Promise<AmazonProductDetails> {
  if (details.available === false || details.price == null) {
    return {
      ...details,
      price: details.available === false ? null : details.price,
      currency: details.available === false ? null : details.currency,
    };
  }
  const converted = await convertAmountToGbp(details.price, details.currency);
  if (!converted) {
    // Catalog cards always render £ — drop non-GBP amounts we could not convert.
    if ((details.currency || "GBP") !== "GBP") {
      return { ...details, price: null, currency: null };
    }
    return { ...details, currency: "GBP" };
  }
  return { ...details, price: converted.price, currency: "GBP" };
}

function ukProductUrls(asin: string): string[] {
  return [
    // Mobile pages stay reachable after desktop /dp starts returning 503.
    `https://www.amazon.co.uk/gp/aw/d/${asin}`,
    `https://www.amazon.co.uk/dp/${asin}?psc=1`,
    `https://www.amazon.co.uk/dp/${asin}`,
    `https://www.amazon.co.uk/gp/product/${asin}`,
  ];
}

let cachedUkSession: { cookies: string; at: number } | null = null;

function rememberUkSession(session: AmazonSession): void {
  if (!session.cookies) return;
  cachedUkSession = { cookies: session.cookies, at: Date.now() };
}

function restoreUkSession(session: AmazonSession): boolean {
  if (
    !cachedUkSession ||
    Date.now() - cachedUkSession.at > UK_SESSION_TTL_MS
  ) {
    return false;
  }
  session.cookies = cachedUkSession.cookies;
  return /session-id=/i.test(session.cookies);
}

/**
 * Fetch product details for an Amazon URL or bare ASIN.
 * Prefers amazon.co.uk HTML via node:https, then unpaid markdown readers when
 * Amazon blocks datacenter IPs. Falls back to CDN image + slug/ISBN title.
 */
export async function fetchAmazonProductDetails(input: {
  urlOrAsin: string;
  asin?: string | null;
}): Promise<AmazonProductDetails> {
  const raw = input.urlOrAsin.trim();
  let asin =
    input.asin?.replace(/[^A-Za-z0-9]/g, "").toUpperCase() || null;
  let sourceUrl: string;

  if (isBareAmazonAsin(raw)) {
    asin = raw.toUpperCase();
    sourceUrl = `https://www.amazon.co.uk/dp/${asin}`;
  } else {
    sourceUrl = amazonProductFetchUrl(raw, asin);
    asin = asin || extractAsinFromAmazonUrl(sourceUrl);
  }

  const startedAt = Date.now();
  let best = emptyDetails(asin, sourceUrl);
  const slugTitle = !isBareAmazonAsin(raw)
    ? titleFromAmazonProductUrl(raw, asin)
    : null;
  const session: AmazonSession = {
    cookies: AMAZON_HTML_HEADERS.Cookie || "i18n-prefs=GBP; lc-acbuk=en_GB",
  };
  restoreUkSession(session);
  let ukLocationReady = /session-id=/i.test(session.cookies);

  const htmlUrls = asin
    ? [
        ...ukProductUrls(asin),
        ...(sourceUrl.includes("amazon.co.uk") ? [] : [sourceUrl]),
      ]
    : [sourceUrl];

  const parseHtml = (html: string, url: string) =>
    parseAmazonProductHtml(html, { sourceUrl: url, asin });

  const mergeParsed = (
    parsed: AmazonProductDetails,
    preferIncomingPrice: boolean
  ) => {
    best = preferIncomingPrice
      ? mergeDetails(parsed, best)
      : mergeDetails(best, parsed);
  };

  const headersForUrl = (url: string) =>
    /\/gp\/aw\/d\//i.test(url) ? AMAZON_MOBILE_HEADERS : AMAZON_HTML_HEADERS;

  if (budgetLeft(startedAt) >= 8_000) {
    const home = await fetchAmazonHtml(
      "https://www.amazon.co.uk/",
      AMAZON_HTML_HEADERS,
      Math.min(FETCH_TIMEOUT_MS, Math.max(2_500, budgetLeft(startedAt))),
      session
    );
    if (home.html && budgetLeft(startedAt) >= 6_000) {
      ukLocationReady = await setUkDeliveryLocation(
        home.html,
        session,
        Math.min(FETCH_TIMEOUT_MS, Math.max(2_500, budgetLeft(startedAt))),
        "https://www.amazon.co.uk/"
      );
    }
  }

  let htmlBlocks = 0;
  let notFoundHits = 0;
  let confirmedUkUnavailable = false;
  for (let i = 0; i < htmlUrls.length; i += 1) {
    if (budgetLeft(startedAt) < 4_000) break;
    const url = htmlUrls[i]!;
    if (i > 0) await sleep(RETRY_DELAY_MS);
    const primaryHeaders = headersForUrl(url);
    let fetched = await fetchAmazonHtml(
      url,
      primaryHeaders,
      Math.min(FETCH_TIMEOUT_MS, Math.max(2_500, budgetLeft(startedAt))),
      session
    );
    if (!fetched.html && !fetched.notFound && budgetLeft(startedAt) >= 4_000) {
      await sleep(BLOCK_RETRY_DELAY_MS);
      fetched = await fetchAmazonHtml(
        url,
        primaryHeaders === AMAZON_MOBILE_HEADERS
          ? AMAZON_HTML_HEADERS
          : AMAZON_MOBILE_HEADERS,
        Math.min(FETCH_TIMEOUT_MS, Math.max(2_500, budgetLeft(startedAt))),
        session
      );
    }
    if (!fetched.html && !fetched.notFound && budgetLeft(startedAt) >= 4_000) {
      await sleep(BLOCK_RETRY_DELAY_MS);
      fetched = await fetchAmazonHtml(
        url,
        primaryHeaders,
        Math.min(FETCH_TIMEOUT_MS, Math.max(2_500, budgetLeft(startedAt))),
        session
      );
    }
    if (fetched.notFound) {
      notFoundHits += 1;
      if (notFoundHits >= 2) break;
      continue;
    }
    if (!fetched.html) {
      htmlBlocks += 1;
      // Keep trying remaining URL shapes — /gp/aw/d often works after /dp 503s.
      continue;
    }

    let html = fetched.html;
    const parsed = parseHtml(html, url);
    mergeParsed(parsed, false);
    const ukUrl = /amazon\.co\.uk/i.test(url);
    if (ukLocationReady && !amazonHtmlNeedsUkDelivery(html)) {
      confirmedUkUnavailable =
        parsed.available === false || amazonHtmlCurrentlyUnavailable(html);
    }
    const needsUkOffer =
      ukUrl &&
      (amazonHtmlNeedsUkDelivery(html) || parsed.price == null);

    if (needsUkOffer && budgetLeft(startedAt) >= 6_000) {
      if (!ukLocationReady) {
        ukLocationReady = await setUkDeliveryLocation(
          html,
          session,
          Math.min(FETCH_TIMEOUT_MS, Math.max(2_500, budgetLeft(startedAt))),
          url
        );
      }
      if (ukLocationReady && budgetLeft(startedAt) >= 4_000) {
        await sleep(RETRY_DELAY_MS);
        const relocated = await fetchAmazonHtml(
          url,
          primaryHeaders,
          Math.min(FETCH_TIMEOUT_MS, Math.max(2_500, budgetLeft(startedAt))),
          session
        );
        if (relocated.html) {
          html = relocated.html;
          const relocatedParsed = parseHtml(html, url);
          mergeParsed(
            relocatedParsed,
            relocatedParsed.price != null &&
              !amazonHtmlNeedsUkDelivery(html)
          );
          if (!amazonHtmlNeedsUkDelivery(html)) {
            confirmedUkUnavailable =
              relocatedParsed.available === false ||
              amazonHtmlCurrentlyUnavailable(html);
          }
        }
      }
    }

    if (hasFullDetails(best) && !amazonHtmlNeedsUkDelivery(html)) break;
    if (
      confirmedUkUnavailable &&
      best.detailsFetched &&
      isUsableProductImage(best.imageUrl)
    ) {
      // UK page has a title and photo but no current selling price.
      break;
    }
  }

  const ukNotFound = notFoundHits > 0 && !best.detailsFetched && !best.title;
  const ukUnavailableNoPrice = confirmedUkUnavailable && best.price == null;

  if (
    asin &&
    !ukNotFound &&
    !ukUnavailableNoPrice &&
    !hasFullDetails(best) &&
    budgetLeft(startedAt) >= 6_000
  ) {
    const readerTargets = [
      `https://www.amazon.co.uk/dp/${asin}`,
      `https://www.amazon.co.uk/gp/aw/d/${asin}`,
    ];
    for (const url of readerTargets) {
      if (budgetLeft(startedAt) < 6_000) break;
      await sleep(RETRY_DELAY_MS);
      best = mergeDetails(
        best,
        await fetchReaderDetails(url, asin, startedAt + FETCH_BUDGET_MS)
      );
      if (hasFullDetails(best) || (best.detailsFetched && best.price != null)) {
        break;
      }
    }
  }

  if (
    asin &&
    !ukNotFound &&
    !ukUnavailableNoPrice &&
    best.price == null &&
    budgetLeft(startedAt) >= 5_000
  ) {
    await sleep(RETRY_DELAY_MS);
    const searchUrl = `https://www.amazon.co.uk/s?k=${encodeURIComponent(asin)}`;
    const searched = await fetchAmazonHtml(
      searchUrl,
      AMAZON_HTML_HEADERS,
      Math.min(FETCH_TIMEOUT_MS, Math.max(2_500, budgetLeft(startedAt))),
      session
    );
    if (searched.html) {
      const searchParsed = parseAmazonSearchHtml(searched.html, {
        sourceUrl: searchUrl,
        asin,
      });
      mergeParsed(
        searchParsed,
        searchParsed.price != null && !amazonHtmlNeedsUkDelivery(searched.html)
      );
    }
  }

  if (!best.title && asin && isIsbnAsin(asin) && budgetLeft(startedAt) >= 3_000) {
    const bookTitle = await fetchOpenLibraryTitle(asin);
    if (bookTitle) {
      best = { ...best, title: bookTitle, detailsFetched: true };
    }
  }

  if (
    !best.title &&
    slugTitle &&
    !/^Amazon product /i.test(slugTitle) &&
    slugTitle !== "Amazon UK product" &&
    slugTitle !== "Amazon UK listing"
  ) {
    // Keep detailsFetched false so bulk UI still counts this as ASIN/slug fallback,
    // but surface the slug so callers can show a human title if they choose.
    best = { ...best, title: slugTitle };
  }

  if (!best.imageUrl && asin) {
    best = { ...best, imageUrl: amazonCdnImageUrl(asin) };
  }

  if (!best.categoryDetected) {
    const detected = detectAmazonCatalogCategory({ title: best.title });
    if (detected.detected) {
      best = {
        ...best,
        category: detected.category,
        categoryDetected: true,
      };
    }
  }

  if (confirmedUkUnavailable || best.available === false) {
    best = {
      ...best,
      available: false,
      price: null,
      currency: null,
    };
  } else if (best.price != null) {
    best = { ...best, available: true };
  }

  if (!best.asin) {
    best = {
      ...best,
      asin:
        extractAsinFromAmazonUrl(best.sourceUrl) ||
        extractAsinFromAmazonUrl(sourceUrl) ||
        null,
    };
  }

  return withGbpPrice(best);
}

/** Fallback display name when fetch fails (same as bulk parse). */
export function amazonFallbackName(
  affiliateUrl: string,
  asin: string | null
): string {
  return titleFromAmazonProductUrl(affiliateUrl, asin);
}
