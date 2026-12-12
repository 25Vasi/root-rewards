/** Default destination after sign-in when no safe return URL is present. */
export const DEFAULT_AUTH_REDIRECT = "/marketplace";

/** Account hub for sellers / admins when no safe return URL is present. */
export const DEFAULT_STAFF_AUTH_REDIRECT = "/dashboard";

const AUTH_LOOP_PATHS = new Set(["/login", "/register"]);

/**
 * Never treat membership as an implicit post-auth home.
 * Explicit `?next=/membership` (e.g. from the membership page CTA) is still allowed.
 */
const IMPLICIT_AUTH_FALLBACKS = new Set(["/membership", "/membership/"]);

function pathOnly(value: string): string {
  return value.split(/[?#]/, 1)[0] ?? value;
}

/**
 * True for same-origin relative paths only (blocks open redirects).
 */
export function isSafeInternalPath(raw: string | null | undefined): boolean {
  if (!raw) return false;

  let value = raw.trim();
  if (!value) return false;

  try {
    value = decodeURIComponent(value);
  } catch {
    return false;
  }

  if (!value.startsWith("/") || value.startsWith("//")) return false;
  if (value.includes("://") || value.includes("\\")) return false;
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;

  const path = pathOnly(value);
  if (!path.startsWith("/") || path.startsWith("//")) return false;
  if (AUTH_LOOP_PATHS.has(path)) return false;

  return true;
}

export type AuthRedirectRole = "customer" | "affiliate" | "admin" | "seller";

/** Pick marketplace for shoppers; dashboard for sellers/admins. */
export function defaultAuthRedirectForRole(
  role?: AuthRedirectRole | null,
  isAdminEmail?: boolean
): string {
  if (isAdminEmail || role === "admin" || role === "seller") {
    return DEFAULT_STAFF_AUTH_REDIRECT;
  }
  return DEFAULT_AUTH_REDIRECT;
}

/**
 * Resolve a post-login redirect from `next` / `return` (or any candidate).
 * Accepts any same-origin relative path (checkout, cart, seller, etc.).
 * Does not invent `/membership` as a fallback.
 */
export function getSafeAuthRedirect(
  raw: string | null | undefined,
  fallback: string = DEFAULT_AUTH_REDIRECT
): string {
  const safeFallback = IMPLICIT_AUTH_FALLBACKS.has(pathOnly(fallback))
    ? DEFAULT_AUTH_REDIRECT
    : fallback;

  if (!isSafeInternalPath(raw)) return safeFallback;

  const trimmed = raw!.trim();
  return trimmed;
}

/** Prefer `next`, then `return`. */
export function readAuthReturnParam(
  searchParams: {
    get: (key: string) => string | null;
  },
  fallback: string = DEFAULT_AUTH_REDIRECT
): string {
  return getSafeAuthRedirect(
    searchParams.get("next") ?? searchParams.get("return"),
    fallback
  );
}

/**
 * Build `/login` or `/register` with a safe `next` query when returnPath is valid.
 * The post-auth resolver still sanitizes the final destination.
 */
export function buildAuthHref(
  authPath: "/login" | "/register",
  returnPath?: string | null
): string {
  if (!isSafeInternalPath(returnPath)) return authPath;
  const path = pathOnly(returnPath!.trim());
  // Don't bake membership into auth links unless the caller is already there
  // or explicitly needs it — callers on /membership may pass it intentionally.
  if (AUTH_LOOP_PATHS.has(path)) return authPath;
  return `${authPath}?next=${encodeURIComponent(returnPath!.trim())}`;
}

export function buildLoginHref(returnPath?: string | null): string {
  return buildAuthHref("/login", returnPath);
}

export function buildRegisterHref(returnPath?: string | null): string {
  return buildAuthHref("/register", returnPath);
}

/** Login link that carries a short banner for “email already registered”. */
export function buildLoginHrefEmailExists(returnPath?: string | null): string {
  const base = buildLoginHref(returnPath);
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}notice=email-exists`;
}
