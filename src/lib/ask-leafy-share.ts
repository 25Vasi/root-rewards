/**
 * Build a shareable Ask Leafy URL. Never includes photo data or private fields.
 * Uses `q` for the typed question when present and not overly long.
 */
export function buildAskLeafyShareUrl(opts: {
  origin: string;
  pathname?: string;
  question?: string | null;
}): string {
  const path = opts.pathname?.startsWith("/") ? opts.pathname : "/recommend";
  const base = `${opts.origin.replace(/\/$/, "")}${path}`;
  const q = (opts.question ?? "").trim();
  if (!q) return base;
  // Cap query length so shared links stay usable
  const clipped = q.length > 180 ? `${q.slice(0, 177)}…` : q;
  const url = new URL(base);
  url.searchParams.set("q", clipped);
  return url.toString();
}

export function buildAskLeafyShareText(opts: {
  question?: string | null;
  matchCount?: number;
}): string {
  const q = (opts.question ?? "").trim();
  const count = opts.matchCount ?? 0;
  if (q) {
    return count > 0
      ? `Ask Leafy found ${count} eco match${count === 1 ? "" : "es"} for “${q.length > 80 ? `${q.slice(0, 77)}…` : q}” on Forest Buddies.`
      : `Ask Leafy on Forest Buddies — “${q.length > 80 ? `${q.slice(0, 77)}…` : q}”`;
  }
  return count > 0
    ? `Ask Leafy found ${count} eco match${count === 1 ? "" : "es"} on Forest Buddies.`
    : "Ask Leafy on Forest Buddies — eco swaps, local finds, and photo matches.";
}

export function parseAskLeafyQuestionParam(
  value: string | null | undefined
): string {
  if (!value) return "";
  try {
    return value.trim().slice(0, 500);
  } catch {
    return "";
  }
}
