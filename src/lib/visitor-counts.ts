/**
 * Daily unique-browser counts for public pages.
 * Stored events are day totals only — no ids, emails, IPs, or paths.
 * "Today" follows Europe/London so the admin day matches the UK shop.
 */

export const VISITOR_TIME_ZONE = "Europe/London";

export const VISITOR_COOKIE_NAME = "rr_vd";

/** Long enough to cover the rest of the London day after an evening visit. */
export const VISITOR_COOKIE_MAX_AGE = 60 * 60 * 36;

export const VISITOR_COUNTS_NOTE =
  "Basic counts of one browser per day on public pages, aggregated by day. Not full analytics.";

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

const AUTOMATED_UA =
  /bots?(?:[^a-z]|$)|crawler|spider|slurp|headlesschrome|lighthouse|pagespeed|facebookexternalhit|embedly|slackbot|discordbot|applebot|petalbot|ahrefs|semrush|dotbot|bingpreview|google-inspectiontool/i;

const londonDayFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: VISITOR_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function isVisitorDayKey(value: string | null | undefined): value is string {
  if (!value) return false;
  const match = DAY_KEY.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

export function visitorDayKey(
  now: Date,
  timeZone: string = VISITOR_TIME_ZONE
): string {
  const parts = (
    timeZone === VISITOR_TIME_ZONE
      ? londonDayFormat
      : new Intl.DateTimeFormat("en-GB", {
          timeZone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        })
  ).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day || !isVisitorDayKey(`${year}-${month}-${day}`)) {
    throw new Error("Could not format visitor day");
  }
  return `${year}-${month}-${day}`;
}

/** Calendar-day shift. ISO dates compare and add without DST drift. */
export function shiftVisitorDay(day: string, deltaDays: number): string {
  if (!isVisitorDayKey(day)) throw new Error("Invalid visitor day");
  const [year, month, date] = day.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, date));
  utc.setUTCDate(utc.getUTCDate() + deltaDays);
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function recentVisitorDayKeys(today: string, days: number): string[] {
  const count = Math.max(0, Math.floor(days));
  const keys: string[] = [];
  for (let i = 0; i < count; i += 1) {
    keys.push(shiftVisitorDay(today, -i));
  }
  return keys;
}

export function visitorCountValue(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.floor(value);
}

export function summarizeVisitorCounts(
  byDay: Record<string, unknown>,
  today: string
): { today: number; last7Days: number } {
  const keys = recentVisitorDayKeys(today, 7);
  let last7Days = 0;
  for (const key of keys) {
    last7Days += visitorCountValue(byDay[key]);
  }
  return {
    today: visitorCountValue(byDay[today]),
    last7Days,
  };
}

export function formatVisitorCount(value: number): string {
  return visitorCountValue(value).toLocaleString("en-GB");
}

export function isLikelyAutomatedVisit(
  userAgent: string | null | undefined
): boolean {
  const ua = userAgent?.trim() ?? "";
  if (!ua) return false;
  return AUTOMATED_UA.test(ua);
}

export function readVisitorCookieValue(
  cookieHeader: string | null | undefined
): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName !== VISITOR_COOKIE_NAME) continue;
    let value = rest.join("=");
    try {
      value = decodeURIComponent(value);
    } catch {
      return null;
    }
    value = value.trim();
    return isVisitorDayKey(value) ? value : null;
  }
  return null;
}

/**
 * One count per browser per London day. Prefetch must not count or set the
 * cookie. Automated clients get the cookie so they are not retried all day,
 * and they are not added to the total.
 */
export function visitorVisitPlan(input: {
  cookieDay: string | null | undefined;
  today: string;
  userAgent: string | null | undefined;
  prefetch: boolean;
}): { count: boolean; setCookie: boolean } {
  if (input.prefetch || !isVisitorDayKey(input.today)) {
    return { count: false, setCookie: false };
  }
  if (isLikelyAutomatedVisit(input.userAgent)) {
    return { count: false, setCookie: true };
  }
  const cookie = input.cookieDay?.trim() ?? "";
  if (cookie === input.today && isVisitorDayKey(cookie)) {
    return { count: false, setCookie: false };
  }
  return { count: true, setCookie: true };
}

export function visitorCookieSecure(input: {
  forwardedProto: string | null;
  requestProtocol: string | null;
  nodeEnv: string | undefined;
}): boolean {
  if (input.nodeEnv !== "production") return false;
  const forwarded = input.forwardedProto?.split(",")[0]?.trim().toLowerCase();
  if (forwarded) return forwarded === "https";
  return input.requestProtocol?.replace(":", "").toLowerCase() === "https";
}
