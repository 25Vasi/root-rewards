/**
 * Mobile Safari and some CDNs keep GET responses even when the Fetch API
 * is called with `cache: "no-store"`. A cache-busting query plus explicit
 * request headers is what actually reaches the network on those browsers.
 */

export const PRIVATE_NO_STORE_HEADERS: Record<string, string> = {
  "Cache-Control":
    "private, no-store, no-cache, max-age=0, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
};

/** Append `_=` so a cached GET for the same path cannot be reused. */
export function cacheBustedUrl(path: string, now = Date.now()): string {
  const hashIndex = path.indexOf("#");
  const hash = hashIndex >= 0 ? path.slice(hashIndex) : "";
  const withoutHash = hashIndex >= 0 ? path.slice(0, hashIndex) : path;
  const joiner = withoutHash.includes("?") ? "&" : "?";
  return `${withoutHash}${joiner}_=${now}${hash}`;
}

export function freshFetch(
  path: string,
  init?: RequestInit
): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", "no-cache");
  if (!headers.has("Pragma")) headers.set("Pragma", "no-cache");
  return fetch(cacheBustedUrl(path), {
    ...init,
    cache: "no-store",
    headers,
  });
}
