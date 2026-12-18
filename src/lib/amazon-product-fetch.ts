/**
 * Best-effort Amazon product detail fetch (title, image, price, description).
 * Used by admin bulk import. Parses public product HTML — no PA-API keys.
 *
 * Uses node:https (not undici fetch) — Amazon often 503s TLS-fingerprinted
 * fetch() from datacenter IPs while https.request still returns product HTML.
 */

import https from "node:https";
import { URL } from "node:url";

import {
  amazonCdnImageUrl,
  extractAsinFromAmazonUrl,
  getAmazonHost,
  isBareAmazonAsin,
  normalizeAmazonProductUrl,
  titleFromAmazonProductUrl,
} from "@/lib/amazon-affiliate";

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
  /** True when we got a real product title (not ASIN placeholder). */
  detailsFetched: boolean;
  sourceUrl: string;
};

const FETCH_TIMEOUT_MS = 12_000;

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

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
    if (t) return t.slice(0, 200);
  }

  const mobileTitle = html.match(/id=["']title["'][^>]*>\s*([^<]+)/i);
  if (mobileTitle?.[1]) {
    const t = collapseWs(decodeHtmlEntities(mobileTitle[1]));
    if (t && !/^amazon\b/i.test(t)) return t.slice(0, 200);
  }

  const og = metaContent(html, "og:title");
  if (og) {
    const cleaned = collapseWs(
      og.replace(/\s*[|:]\s*Amazon\.co\.uk.*$/i, "").replace(/\s*[|:]\s*Amazon\.com.*$/i, "")
    );
    if (cleaned && !/^amazon\b/i.test(cleaned)) return cleaned.slice(0, 200);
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
      return t.slice(0, 200);
    }
  }

  return null;
}

function extractImage(html: string, asin: string | null): string | null {
  const hiRes = html.match(
    /"hiRes"\s*:\s*"(https:\/\/m\.media-amazon\.com\/images\/[^"]+)"/i
  );
  if (hiRes?.[1]) return hiRes[1].replace(/\\u002F/g, "/");

  const landing = html.match(
    /id=["']landingImage["'][^>]+(?:data-old-hires|src)=["'](https:\/\/[^"']+)["']/i
  );
  if (landing?.[1]) return landing[1];

  const og = metaContent(html, "og:image");
  if (og?.startsWith("https://")) return og;

  const imgI = html.match(
    /(https:\/\/m\.media-amazon\.com\/images\/I\/[A-Za-z0-9._%-]+\.jpg)/i
  );
  if (imgI?.[1]) return imgI[1];

  if (asin) return amazonCdnImageUrl(asin);
  return null;
}

function parseMoneyToken(raw: string): { price: number; currency: string } | null {
  const s = collapseWs(decodeHtmlEntities(raw));
  if (!s) return null;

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
export function extractPrice(html: string): {
  price: number | null;
  currency: string | null;
} {
  const candidates: { price: number; currency: string; rank: number }[] = [];

  const push = (raw: string, rank: number) => {
    const parsed = parseMoneyToken(raw);
    if (!parsed) return;
    if (parsed.price > 50_000) return;
    candidates.push({ ...parsed, rank });
  };

  // High-confidence buybox / core price containers only
  const priceBlocks = [
    ...html.matchAll(
      /id=["'](?:corePriceDisplay_desktop_feature_div|corePrice_feature_div|corePrice_desktop|apex_desktop|priceInsideBuyBox_feature_div|tp_price_block_total_price_ww|newBuyBoxPrice)["'][\s\S]{0,6000}/gi
    ),
  ].map((m) => m[0]);

  for (const block of priceBlocks) {
    for (const m of block.matchAll(
      /<span class=["']a-offscreen["']>\s*([^<]+)/gi
    )) {
      if (m[1]) push(m[1], 1);
    }
    const wholeFrac = block.match(
      /a-price-symbol["']>\s*£\s*<\/span>\s*<span class=["']a-price-whole["']>\s*([0-9,]+)(?:<span class=["']a-price-decimal["']>[^<]*<\/span>)?\s*<\/span>\s*<span class=["']a-price-fraction["']>\s*([0-9]{2})/i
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

  if (candidates.length === 0) return { price: null, currency: null };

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

/** Parse Amazon product HTML into catalog fields. Pure — used by tests + fetch. */
export function parseAmazonProductHtml(
  html: string,
  opts: { sourceUrl: string; asin?: string | null }
): AmazonProductDetails {
  const asin =
    opts.asin?.replace(/[^A-Za-z0-9]/g, "").toUpperCase() ||
    extractAsinFromAmazonUrl(opts.sourceUrl);

  if (/api-services-support@amazon\.com/i.test(html.slice(0, 4000))) {
    return {
      asin,
      title: null,
      imageUrl: asin ? amazonCdnImageUrl(asin) : null,
      price: null,
      currency: null,
      description: null,
      detailsFetched: false,
      sourceUrl: opts.sourceUrl,
    };
  }

  if (/<title[^>]*>\s*Page Not Found/i.test(html)) {
    return {
      asin,
      title: null,
      imageUrl: null,
      price: null,
      currency: null,
      description: null,
      detailsFetched: false,
      sourceUrl: opts.sourceUrl,
    };
  }

  const title = extractTitle(html);
  const imageUrl = extractImage(html, asin);
  const { price, currency } = extractPrice(html);
  const description = extractDescription(html);

  const placeholder =
    asin != null ? `Amazon product ${asin}` : "Amazon product";
  const realTitle =
    title &&
    title !== placeholder &&
    !/^Amazon product [A-Z0-9]{8,10}$/i.test(title)
      ? title
      : null;

  return {
    asin,
    title: realTitle,
    imageUrl,
    price,
    currency,
    description,
    detailsFetched: Boolean(realTitle),
    sourceUrl: opts.sourceUrl,
  };
}

function httpsGet(
  url: string,
  redirectLeft = 4
): Promise<{ status: number; body: string; finalUrl: string }> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const u = new URL(url);
    const req = https.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || 443,
        path: `${u.pathname}${u.search}`,
        method: "GET",
        headers: {
          "User-Agent": BROWSER_UA,
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-GB,en;q=0.9",
          "Cache-Control": "no-cache",
          Cookie: "i18n-prefs=GBP; lc-acbuk=en_GB",
          Connection: "close",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const loc = res.headers.location;
        if (
          status >= 300 &&
          status < 400 &&
          loc &&
          redirectLeft > 0
        ) {
          res.resume();
          const next = new URL(loc, url).toString();
          httpsGet(next, redirectLeft - 1).then(resolve, reject);
          return;
        }

        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          if (settled) return;
          settled = true;
          resolve({
            status,
            body: Buffer.concat(chunks).toString("utf8"),
            finalUrl: url,
          });
        });
      }
    );

    req.setTimeout(FETCH_TIMEOUT_MS, () => {
      req.destroy(new Error("Amazon product fetch timed out"));
    });
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
    req.end();
  });
}

async function fetchAmazonHtml(url: string): Promise<string | null> {
  try {
    const res = await httpsGet(url);
    if (res.status < 200 || res.status >= 300) return null;
    if (!res.body || res.body.length < 500) return null;
    return res.body;
  } catch {
    return null;
  }
}

/**
 * Fetch product details for an Amazon URL or bare ASIN.
 * Falls back gracefully (detailsFetched: false) when Amazon blocks or 404s.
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
    sourceUrl = `https://${getAmazonHost()}/dp/${asin}`;
  } else {
    sourceUrl = amazonProductFetchUrl(raw, asin);
    asin = asin || extractAsinFromAmazonUrl(sourceUrl);
  }

  // Prefer .co.uk for UK Associates when host is ambiguous / default US but
  // the pasted link was already .co.uk (amazonProductFetchUrl preserves host).
  const html = await fetchAmazonHtml(sourceUrl);

  if (!html) {
    // Retry once on amazon.co.uk when the first host failed (common for bare ASINs).
    if (asin && !sourceUrl.includes("amazon.co.uk")) {
      const ukUrl = `https://www.amazon.co.uk/dp/${asin}`;
      const ukHtml = await fetchAmazonHtml(ukUrl);
      if (ukHtml) {
        return parseAmazonProductHtml(ukHtml, { sourceUrl: ukUrl, asin });
      }
    }
    return {
      asin,
      title: null,
      imageUrl: asin ? amazonCdnImageUrl(asin) : null,
      price: null,
      currency: null,
      description: null,
      detailsFetched: false,
      sourceUrl,
    };
  }

  const parsed = parseAmazonProductHtml(html, { sourceUrl, asin });

  // If .com/other host returned no title, try .co.uk once.
  if (!parsed.detailsFetched && asin && !sourceUrl.includes("amazon.co.uk")) {
    const ukUrl = `https://www.amazon.co.uk/dp/${asin}`;
    const ukHtml = await fetchAmazonHtml(ukUrl);
    if (ukHtml) {
      const ukParsed = parseAmazonProductHtml(ukHtml, {
        sourceUrl: ukUrl,
        asin,
      });
      if (ukParsed.detailsFetched) return ukParsed;
    }
  }

  return parsed;
}

/** Fallback display name when fetch fails (same as bulk parse). */
export function amazonFallbackName(
  affiliateUrl: string,
  asin: string | null
): string {
  return titleFromAmazonProductUrl(affiliateUrl, asin);
}
