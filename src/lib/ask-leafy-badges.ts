/** Consistent eco / match badge labels for Ask Leafy result cards. */

export function formatEcoBadge(score: number | null | undefined): string {
  if (typeof score === "number" && Number.isFinite(score)) {
    return `Eco ${Math.round(score)}`;
  }
  return "Eco —";
}

export function formatMatchBadge(score: number | null | undefined): string {
  if (typeof score === "number" && Number.isFinite(score)) {
    return `${Math.round(score)}% match`;
  }
  return "—% match";
}
