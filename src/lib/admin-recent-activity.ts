/**
 * Latest admin overview events: account sign-ups, seller applications,
 * and products. Day totals and emails stay out of this list.
 */

export type AdminSignupRow = {
  id: string;
  label: string;
  at: string;
};

export type AdminActivityKind = "signup" | "application" | "product";

export type AdminActivityEvent = {
  id: string;
  kind: AdminActivityKind;
  label: string;
  at: string;
  shopUid: string | null;
};

export type AdminActivityShop = {
  uid: string;
  shopName?: string;
  appliedAt?: string;
  products?: { id: string; name?: string; createdAt?: string }[];
};

const DEFAULT_LIMIT = 5;

function eventTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function isDemoShop(uid: string): boolean {
  return uid.trim().toLowerCase().startsWith("demo-");
}

export function signupLabel(input: {
  displayName?: unknown;
  email?: unknown;
}): string {
  const name =
    typeof input.displayName === "string" ? input.displayName.trim() : "";
  if (name) return name.slice(0, 80);
  const email = typeof input.email === "string" ? input.email.trim() : "";
  const local = email.split("@")[0]?.trim() ?? "";
  if (local) return local.slice(0, 80);
  return "New account";
}

export function signupsFromUserRecords(
  records: {
    id: string;
    createdAt?: string | null;
    displayName?: unknown;
    email?: unknown;
  }[],
  limit = 12
): AdminSignupRow[] {
  const cap = Math.max(0, Math.floor(limit));
  const rows: { row: AdminSignupRow; time: number }[] = [];
  for (const record of records) {
    const time = eventTime(record.createdAt);
    const id = record.id?.trim();
    if (!id || time == null) continue;
    rows.push({
      time,
      row: {
        id,
        label: signupLabel(record),
        at: new Date(time).toISOString(),
      },
    });
  }
  rows.sort((a, b) => b.time - a.time || a.row.id.localeCompare(b.row.id));
  return rows.slice(0, cap).map((row) => row.row);
}

export function parseSignupResponse(value: unknown): AdminSignupRow[] {
  if (!value || typeof value !== "object") return [];
  const raw = (value as { signups?: unknown }).signups;
  if (!Array.isArray(raw)) return [];
  return signupsFromUserRecords(
    raw.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const row = item as { id?: unknown; label?: unknown; at?: unknown };
      if (typeof row.id !== "string" || typeof row.at !== "string") return [];
      return [
        {
          id: row.id,
          createdAt: row.at,
          displayName: typeof row.label === "string" ? row.label : undefined,
        },
      ];
    })
  );
}

export function buildAdminRecentActivity(
  input: {
    signups?: AdminSignupRow[];
    shops?: AdminActivityShop[];
  },
  limit = DEFAULT_LIMIT
): AdminActivityEvent[] {
  const cap = Math.max(0, Math.floor(limit));
  const events: { event: AdminActivityEvent; time: number }[] = [];
  const seenProducts = new Set<string>();

  for (const signup of input.signups ?? []) {
    const time = eventTime(signup.at);
    const id = signup.id?.trim();
    if (!id || time == null) continue;
    const label = signup.label?.trim() || "New account";
    events.push({
      time,
      event: {
        id: `signup:${id}`,
        kind: "signup",
        label: `New sign-up · ${label}`,
        at: new Date(time).toISOString(),
        shopUid: null,
      },
    });
  }

  for (const shop of input.shops ?? []) {
    const uid = shop.uid?.trim();
    if (!uid || isDemoShop(uid)) continue;
    const applied = eventTime(shop.appliedAt);
    if (applied != null) {
      const name = shop.shopName?.trim() || "Seller";
      events.push({
        time: applied,
        event: {
          id: `application:${uid}`,
          kind: "application",
          label: `Seller application · ${name}`,
          at: new Date(applied).toISOString(),
          shopUid: uid,
        },
      });
    }
    for (const product of shop.products ?? []) {
      const productId = product.id?.trim();
      const created = eventTime(product.createdAt);
      if (!productId || created == null || seenProducts.has(productId)) continue;
      if (applied != null && created === applied) continue;
      seenProducts.add(productId);
      const name = product.name?.trim() || "Product";
      events.push({
        time: created,
        event: {
          id: `product:${uid}:${productId}`,
          kind: "product",
          label: `New product · ${name}`,
          at: new Date(created).toISOString(),
          shopUid: uid,
        },
      });
    }
  }

  events.sort(
    (a, b) => b.time - a.time || a.event.id.localeCompare(b.event.id)
  );
  return events.slice(0, cap).map((row) => row.event);
}
