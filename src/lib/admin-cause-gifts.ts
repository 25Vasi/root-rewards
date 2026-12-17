/**
 * Cause gift totals from paid checkout orders and donation sessions.
 * Seeded shop impact (unitsSupported on demo shops) is not a gift.
 */

import {
  CAUSE_GIFT_MIN_GBP,
  CAUSES,
  emptyCauseGifts,
  emptyCauseSelection,
  giftTotal,
  illustrativeUnitsForGift,
  parseCauseGifts,
  type CauseGiftAmounts,
  type CauseId,
  type CauseSelection,
} from "@/lib/causes";
import {
  normalizeAdminCauseContribution,
  type AdminCauseContribution,
} from "@/lib/admin-causes-ledger";
import { parseCauseSelection } from "@/lib/stripe/validate";

const DEDUPE_WINDOW_MS = 12 * 60 * 60 * 1000;
const CAUSE_LINE_NAME =
  /^(?:impact|support)\s*:\s*(trees|ocean|animals|education|climate)\b/i;

export type CauseGiftLine = {
  name?: string | null;
  amountCents?: number | null;
};

/** Fulfilled order fields the admin total needs. */
export type CauseOrderRecord = {
  id?: string | null;
  sessionId?: string | null;
  kind?: string | null;
  currency?: string | null;
  fulfilledAt?: string | null;
  fulfilledBy?: string | null;
  customerEmail?: string | null;
  causeGifts?: unknown;
  causeSelection?: unknown;
  lineItems?: CauseGiftLine[] | null;
};

/** Paid Checkout Session fields. Metadata causeGifts are exact GBP. */
export type CauseCheckoutSession = {
  id?: string | null;
  mode?: string | null;
  currency?: string | null;
  created?: number | null;
  payment_status?: string | null;
  customer_email?: string | null;
  customer_details?: { email?: string | null } | null;
  metadata?: Record<string, string | undefined> | null;
};

type CauseGiftSource = {
  id: string;
  kind: string;
  currency: string | null;
  createdAt: string;
  customerEmail: string | null;
  causeGifts: unknown;
  causeSelection: unknown;
  lineItems: CauseGiftLine[];
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isGbp(currency: string | null | undefined): boolean {
  const code = text(currency).toLowerCase();
  return code === "" || code === "gbp";
}

function readGifts(raw: unknown): CauseGiftAmounts {
  if (typeof raw === "string") {
    if (!raw.trim()) return emptyCauseGifts();
    try {
      return parseCauseGifts(JSON.parse(raw));
    } catch {
      return emptyCauseGifts();
    }
  }
  return parseCauseGifts(raw);
}

function readSelection(raw: unknown): CauseSelection {
  if (typeof raw === "string") {
    if (!raw.trim()) return emptyCauseSelection();
    try {
      return parseCauseSelection(JSON.parse(raw));
    } catch {
      return emptyCauseSelection();
    }
  }
  return parseCauseSelection(raw);
}

function giftsFromLineItems(
  items: CauseGiftLine[],
  currency: string | null
): CauseGiftAmounts {
  const gifts = emptyCauseGifts();
  if (!isGbp(currency)) return gifts;
  for (const item of items) {
    const match = CAUSE_LINE_NAME.exec(text(item.name));
    if (!match) continue;
    const causeId = match[1].toLowerCase() as CauseId;
    const cents = Number(item.amountCents);
    if (!Number.isFinite(cents) || cents <= 0) continue;
    gifts[causeId] = Math.round((gifts[causeId] + cents / 100) * 100) / 100;
  }
  return gifts;
}

function causeLinesOnly(items: CauseGiftLine[]): boolean {
  return (
    items.length > 0 && items.every((item) => CAUSE_LINE_NAME.test(text(item.name)))
  );
}

function sourceKind(source: CauseGiftSource): "donate" | "checkout" {
  const kind = source.kind.toLowerCase();
  if (kind === "cause_donation" || kind === "donate") return "donate";
  if (causeLinesOnly(source.lineItems)) return "donate";
  return "checkout";
}

function createdAtFromStripe(created: number | null | undefined): string {
  const value = Number(created);
  if (!Number.isFinite(value) || value <= 0) return new Date(0).toISOString();
  const ms = value > 10_000_000_000 ? value : value * 1000;
  return new Date(ms).toISOString();
}

/** Paid checkout/donation session → source, or null when it cannot fund a cause. */
export function causeGiftSourceFromStripeSession(
  session: CauseCheckoutSession
): CauseGiftSource | null {
  const id = text(session.id);
  if (!id) return null;
  const paid =
    session.payment_status === "paid" ||
    session.payment_status === "no_payment_required";
  if (!paid) return null;
  if (session.mode === "subscription") return null;
  const kind = text(session.metadata?.kind);
  if (kind === "impact_member") return null;
  return {
    id,
    kind: kind || "marketplace_order",
    currency: session.currency ?? null,
    createdAt: createdAtFromStripe(session.created),
    customerEmail:
      text(session.customer_details?.email) || text(session.customer_email) || null,
    causeGifts: session.metadata?.causeGifts,
    causeSelection: session.metadata?.causeSelection,
    lineItems: [],
  };
}

/**
 * Confirmed order → source. Demo checkouts count.
 * Impact Member sessions do not. Seeded shop rows have no session id.
 */
export function causeGiftSourceFromOrder(
  order: CauseOrderRecord
): CauseGiftSource | null {
  if (text(order.kind) === "impact_member") return null;
  const id = text(order.sessionId) || text(order.id);
  if (!id) return null;
  return {
    id,
    kind: text(order.kind) || "marketplace_order",
    currency: order.currency ?? null,
    createdAt: text(order.fulfilledAt) || new Date(0).toISOString(),
    customerEmail: text(order.customerEmail) || null,
    causeGifts: order.causeGifts,
    causeSelection: order.causeSelection,
    lineItems: Array.isArray(order.lineItems) ? order.lineItems : [],
  };
}

function contributionsFromSource(
  source: CauseGiftSource
): AdminCauseContribution[] {
  let gifts = readGifts(source.causeGifts);
  const selection = readSelection(source.causeSelection);
  if (giftTotal(gifts) < CAUSE_GIFT_MIN_GBP) {
    const fromLines = giftsFromLineItems(source.lineItems, source.currency);
    if (giftTotal(fromLines) >= CAUSE_GIFT_MIN_GBP) gifts = fromLines;
  }
  const origin = sourceKind(source);
  const rows: AdminCauseContribution[] = [];
  for (const cause of CAUSES) {
    let amount = Number(gifts[cause.id]) || 0;
    let units = selection[cause.id] || 0;
    if (amount < CAUSE_GIFT_MIN_GBP && units > 0) {
      amount = Math.round(units * cause.unitPrice * 100) / 100;
    }
    if (units <= 0 && amount >= CAUSE_GIFT_MIN_GBP) {
      units = illustrativeUnitsForGift(cause, amount);
    }
    if (amount < CAUSE_GIFT_MIN_GBP && units <= 0) continue;
    rows.push({
      id: `${source.id}:${cause.id}`,
      causeId: cause.id,
      causeName: cause.name,
      units,
      amount: Math.round(amount * 100) / 100,
      createdAt: source.createdAt,
      source: origin,
      status: "recorded",
      batchId: source.id,
      userEmail: source.customerEmail,
    });
  }
  return rows;
}

/** Orders and sessions that are not cause gifts produce an empty list. */
export function contributionsFromCauseGiftSources(
  sources: CauseGiftSource[]
): AdminCauseContribution[] {
  const rows: AdminCauseContribution[] = [];
  for (const source of sources) {
    rows.push(...contributionsFromSource(source));
  }
  return rows;
}

/**
 * Local fulfilled orders first, then Stripe sessions not already saved.
 * cause_donation is included. impact_member is not.
 */
export function contributionsFromOrdersAndSessions(
  orders: CauseOrderRecord[] | null | undefined,
  sessions: CauseCheckoutSession[] | null | undefined
): AdminCauseContribution[] {
  const sources: CauseGiftSource[] = [];
  const seen = new Set<string>();
  for (const order of Array.isArray(orders) ? orders : []) {
    const source = causeGiftSourceFromOrder(order);
    if (!source || seen.has(source.id)) continue;
    seen.add(source.id);
    sources.push(source);
  }
  for (const session of Array.isArray(sessions) ? sessions : []) {
    const source = causeGiftSourceFromStripeSession(session);
    if (!source || seen.has(source.id)) continue;
    seen.add(source.id);
    sources.push(source);
  }
  return contributionsFromCauseGiftSources(sources);
}

function coerceList(raw: unknown): AdminCauseContribution[] {
  if (!Array.isArray(raw)) return [];
  const rows: AdminCauseContribution[] = [];
  for (const row of raw) {
    const normalized = normalizeAdminCauseContribution(row);
    if (normalized) rows.push(normalized);
  }
  return rows;
}

function emailsConflict(
  left: string | null | undefined,
  right: string | null | undefined
): boolean {
  const a = text(left).toLowerCase();
  const b = text(right).toLowerCase();
  if (!a || !b) return false;
  return a !== b;
}

function sameGift(
  server: AdminCauseContribution,
  local: AdminCauseContribution
): boolean {
  if (server.causeId !== local.causeId) return false;
  if (emailsConflict(server.userEmail, local.userEmail)) return false;
  const serverTime = Date.parse(server.createdAt);
  const localTime = Date.parse(local.createdAt);
  if (!Number.isFinite(serverTime) || !Number.isFinite(localTime)) return false;
  if (Math.abs(serverTime - localTime) > DEDUPE_WINDOW_MS) return false;
  const unitsClose = server.units > 0 && server.units === local.units;
  const amountClose =
    server.amount > 0 && Math.abs(server.amount - local.amount) < 0.02;
  return unitsClose || amountClose;
}

/**
 * Checkout/donation rows win. Device-ledger rows are added only when they
 * are not the same gift already counted from a paid session (demo checkout
 * never creates a session, so those rows stay).
 */
export function mergeAdminCauseContributions(
  ledger: unknown,
  checkout: unknown
): AdminCauseContribution[] {
  const remote = coerceList(checkout);
  const local = coerceList(ledger);
  const used = new Set<number>();
  const extras: AdminCauseContribution[] = [];
  for (const row of local) {
    const match = remote.findIndex(
      (server, index) => !used.has(index) && sameGift(server, row)
    );
    if (match >= 0) used.add(match);
    else extras.push(row);
  }
  return [...remote, ...extras];
}

export function parseAdminCauseContributionsPayload(
  data: unknown
): AdminCauseContribution[] {
  if (!data || typeof data !== "object") return [];
  return coerceList(
    (data as { contributions?: unknown }).contributions
  );
}
