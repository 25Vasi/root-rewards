import "server-only";

import { firebaseConfig } from "@/lib/firebase/config";

export type StoredShopListing = {
  id: string;
  name: string;
  price: number;
  category: string;
  listingType: "product" | "service" | "rental";
  status: "pending" | "approved" | "rejected";
  stock: number;
};

export type StoredShopApplication = {
  id: string;
  shopName: string;
  sellerType: "business" | "individual";
  companyName: string;
  servicesOffered: string;
  email: string;
  /** Shop slug when document id is the Firebase uid (or legacy slug id). */
  slug?: string;
  status: "pending" | "approved";
  autoApproved: false;
  appliedAt: string;
  reviewedAt?: string;
  approvalEmailSentAt?: string;
  receivedEmailSentAt?: string;
  listings: StoredShopListing[];
};

/**
 * Normalize document ids for stable matching.
 * Firebase Auth UIDs are [A-Za-z0-9_-] up to 128 chars — preserve `_`,
 * lowercase for case-insensitive admin/client lookups.
 */
function cleanApplicationId(id: string): string {
  return id
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 128);
}

function shopNameKey(name?: string): string {
  return (name ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const DEMO_SHOP_IDS = new Set([
  "demo-green-grove",
  "demo-tide-line",
  "demo-leaf-counsel",
  "demo-stitch-salvage",
  "demo-bloom-path",
  "demo-patch-garden",
  "demo-lea-valley-cycle-hire",
]);

type RestField = {
  stringValue?: string;
  booleanValue?: boolean;
  doubleValue?: number;
  integerValue?: string;
  arrayValue?: { values?: RestField[] };
  mapValue?: { fields?: Record<string, RestField> };
};

function firestoreBase(): string | null {
  const projectId = firebaseConfig.projectId?.trim();
  const apiKey = firebaseConfig.apiKey?.trim();
  if (!projectId || !apiKey) return null;
  return (
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
    `/databases/(default)/documents/shopApplications?key=${encodeURIComponent(apiKey)}`
  );
}

function restString(fields: Record<string, RestField> | undefined, key: string) {
  const value = fields?.[key]?.stringValue;
  return typeof value === "string" ? value : "";
}

function docId(name: string): string {
  const parts = name.split("/");
  return parts[parts.length - 1] ?? "";
}

function restNumber(field: RestField | undefined): number {
  if (!field) return 0;
  if (typeof field.doubleValue === "number") return field.doubleValue;
  if (field.integerValue != null) return Number(field.integerValue) || 0;
  return 0;
}

function restListings(fields: Record<string, RestField> | undefined): StoredShopListing[] {
  const values = fields?.listings?.arrayValue?.values ?? [];
  const rows: StoredShopListing[] = [];
  for (const value of values) {
    const map = value.mapValue?.fields;
    const id = map?.id?.stringValue?.trim() ?? "";
    const name = map?.name?.stringValue?.trim() ?? "";
    if (!id || !name || rows.some((row) => row.id === id)) continue;
    const listingType = map?.listingType?.stringValue;
    const status = map?.status?.stringValue;
    rows.push({
      id,
      name,
      price: restNumber(map?.price),
      category: map?.category?.stringValue?.trim() || "Apparel",
      listingType:
        listingType === "service" || listingType === "rental"
          ? listingType
          : "product",
      status:
        status === "approved" || status === "rejected" ? status : "pending",
      stock: Math.max(0, Math.round(restNumber(map?.stock))),
    });
  }
  return rows;
}

function toStored(
  id: string,
  fields: Record<string, RestField> | undefined
): StoredShopApplication | null {
  if (!id || DEMO_SHOP_IDS.has(id)) return null;
  const shopName = restString(fields, "shopName").trim();
  if (!shopName) return null;
  const rawStatus = restString(fields, "status").trim().toLowerCase();
  // Treat missing/unknown status as pending so older docs still list for Admin.
  const status: "pending" | "approved" =
    rawStatus === "approved" ? "approved" : "pending";
  if (rawStatus && rawStatus !== "pending" && rawStatus !== "approved") {
    return null;
  }
  const sellerType = restString(fields, "sellerType");
  const reviewedAt = restString(fields, "reviewedAt") || undefined;
  const approvalEmailSentAt =
    restString(fields, "approvalEmailSentAt") || undefined;
  const receivedEmailSentAt =
    restString(fields, "receivedEmailSentAt") || undefined;
  const slug = restString(fields, "slug") || undefined;
  return {
    id,
    shopName,
    sellerType: sellerType === "individual" ? "individual" : "business",
    companyName: restString(fields, "companyName"),
    servicesOffered: restString(fields, "servicesOffered"),
    email: restString(fields, "email"),
    slug,
    status,
    autoApproved: false,
    appliedAt: restString(fields, "appliedAt") || new Date().toISOString(),
    reviewedAt,
    approvalEmailSentAt,
    receivedEmailSentAt,
    listings: restListings(fields),
  };
}

/** Shop applications only. Does not read the marketplace. */
export async function listStoredShopApplications(): Promise<StoredShopApplication[]> {
  const base = firestoreBase();
  if (!base) return [];
  const rows: StoredShopApplication[] = [];
  let pageToken: string | undefined;
  // Firestore REST pages results; follow tokens so Admin sees every pending app.
  for (let page = 0; page < 20; page += 1) {
    let url = `${base}&pageSize=300`;
    if (pageToken) {
      url += `&pageToken=${encodeURIComponent(pageToken)}`;
    }
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 300);
      console.error("[shop-applications] list failed", res.status, detail);
      break;
    }
    const body = (await res.json()) as {
      documents?: { name?: string; fields?: Record<string, RestField> }[];
      nextPageToken?: string;
    };
    for (const doc of body.documents ?? []) {
      const row = toStored(docId(doc.name ?? ""), doc.fields);
      if (row) rows.push(row);
    }
    pageToken = body.nextPageToken || undefined;
    if (!pageToken) break;
  }
  return rows;
}

/** One new application, status pending. Does not write the existing shops. */
export async function createStoredShopApplication(input: {
  id: string;
  shopName: string;
  sellerType?: string;
  companyName?: string;
  servicesOffered?: string;
  email?: string;
  slug?: string;
  appliedAt?: string;
}): Promise<StoredShopApplication | null> {
  const shopName = input.shopName.trim();
  if (!shopName) return null;
  const id = cleanApplicationId(input.id);
  if (!id || DEMO_SHOP_IDS.has(id)) return null;
  const base = firestoreBase();
  if (!base) return null;
  const sellerType = input.sellerType === "individual" ? "individual" : "business";
  const slug = input.slug ? cleanApplicationId(input.slug) : undefined;
  const created: StoredShopApplication = {
    id,
    shopName: shopName.slice(0, 120),
    sellerType,
    companyName: (input.companyName ?? shopName).trim().slice(0, 120),
    servicesOffered: (input.servicesOffered ?? "").trim().slice(0, 200),
    email: (input.email ?? "").trim().slice(0, 320),
    slug: slug || undefined,
    status: "pending",
    autoApproved: false,
    appliedAt: input.appliedAt || new Date().toISOString(),
    listings: [],
  };
  const fields: Record<string, RestField> = {
    shopName: { stringValue: created.shopName },
    sellerType: { stringValue: created.sellerType },
    companyName: { stringValue: created.companyName },
    servicesOffered: { stringValue: created.servicesOffered },
    email: { stringValue: created.email },
    status: { stringValue: "pending" },
    autoApproved: { booleanValue: false },
    appliedAt: { stringValue: created.appliedAt },
  };
  if (created.slug) {
    fields.slug = { stringValue: created.slug };
  }
  const res = await fetch(`${base}&documentId=${encodeURIComponent(id)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (res.status === 409) {
    const existing = await readStoredShopApplication(id);
    if (!existing) return null;
    if (id.startsWith("studio-product-") && existing.status === "pending") {
      await replaceStudioProductDetails(id, created.servicesOffered);
      return {
        ...existing,
        servicesOffered: created.servicesOffered,
        status: "pending",
      };
    }
    // Re-apply / duplicate create — return existing so email dedupe can run.
    return existing;
  }
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error("[shop-applications] create failed", res.status, detail);
    return null;
  }
  return created;
}

export async function readStoredShopApplication(
  id: string
): Promise<StoredShopApplication | null> {
  const clean = cleanApplicationId(id);
  if (!clean || DEMO_SHOP_IDS.has(clean)) return null;
  const base = firestoreBase();
  if (!base) return null;
  const url = base.replace(
    "/shopApplications?key=",
    `/shopApplications/${encodeURIComponent(clean)}?key=`
  );
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return null;
  const body = (await res.json()) as { fields?: Record<string, RestField> };
  return toStored(clean, body.fields);
}

const STUDIO_TEE_ID = "studio-product-forest-buddies-organic-tee";

async function patchStudioTee(
  field: "servicesOffered",
  value: string
): Promise<boolean> {
  const base = firestoreBase();
  if (!base) return false;
  const url = base.replace(
    "/shopApplications?key=",
    `/shopApplications/${encodeURIComponent(STUDIO_TEE_ID)}?updateMask.fieldPaths=${field}&key=`
  );
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: { [field]: { stringValue: value } },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error("[shop-applications] studio product update failed", res.status, detail);
    return false;
  }
  return true;
}

async function replaceStudioProductDetails(
  id: string,
  servicesOffered: string
): Promise<void> {
  if (id !== STUDIO_TEE_ID || !servicesOffered) return;
  await patchStudioTee("servicesOffered", servicesOffered);
}

export type ApproveShopApplicationResult = {
  ok: boolean;
  id: string;
  alreadyApproved: boolean;
  approvalEmailSent: boolean;
  email: string;
  shopName: string;
  sellerType: "business" | "individual";
};

/** Set one application to approved. Does not touch the existing shops. */
/**
 * Resolve an application by Firebase uid, legacy slug id, email, or shop name.
 * PRs #13/#14 stored id=slug while admin approve used Firebase uid — that
 * mismatch skipped the approval email for typical sellers.
 */
export async function findStoredShopApplication(opts: {
  id?: string | null;
  slug?: string | null;
  email?: string | null;
  shopName?: string | null;
}): Promise<StoredShopApplication | null> {
  const candidates = [opts.id, opts.slug]
    .map((value) => (value ? cleanApplicationId(value) : ""))
    .filter(Boolean);
  for (const candidate of [...new Set(candidates)]) {
    const row = await readStoredShopApplication(candidate);
    if (row) return row;
  }

  const email = opts.email?.trim().toLowerCase() || "";
  const nameKey = shopNameKey(opts.shopName ?? undefined);
  if (!email && !nameKey) return null;

  const rows = await listStoredShopApplications();
  if (email) {
    const byEmail = rows.find(
      (row) => row.email.trim().toLowerCase() === email
    );
    if (byEmail) return byEmail;
  }
  if (nameKey) {
    const byName = rows.find((row) => shopNameKey(row.shopName) === nameKey);
    if (byName) return byName;
  }
  return null;
}

export async function approveStoredShopApplication(
  id: string
): Promise<ApproveShopApplicationResult | null> {
  const clean = cleanApplicationId(id);
  if (!clean || DEMO_SHOP_IDS.has(clean)) return null;
  const existing =
    (await readStoredShopApplication(clean)) ??
    (await findStoredShopApplication({ id: clean }));
  if (!existing) return null;
  const docId = existing.id;
  const basePayload = {
    id: docId,
    email: existing.email,
    shopName: existing.shopName,
    sellerType: existing.sellerType,
    approvalEmailSent: Boolean(existing.approvalEmailSentAt),
  };
  if (existing.status === "approved") {
    return { ...basePayload, ok: true, alreadyApproved: true };
  }
  if (existing.status !== "pending") return null;
  const base = firestoreBase();
  if (!base) return null;
  const url = base.replace(
    "/shopApplications?key=",
    `/shopApplications/${encodeURIComponent(docId)}?updateMask.fieldPaths=status&updateMask.fieldPaths=reviewedAt&key=`
  );
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: {
        status: { stringValue: "approved" },
        reviewedAt: { stringValue: new Date().toISOString() },
      },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error("[shop-applications] approve failed", res.status, detail);
    return null;
  }
  return { ...basePayload, ok: true, alreadyApproved: false };
}

/** Durable dedupe flag after the approval email succeeds. */
export async function markSellerApprovalEmailSent(
  id: string
): Promise<boolean> {
  const existing = await findStoredShopApplication({ id });
  if (!existing || existing.status !== "approved") return false;
  if (existing.approvalEmailSentAt) return true;
  const base = firestoreBase();
  if (!base) return false;
  const url = base.replace(
    "/shopApplications?key=",
    `/shopApplications/${encodeURIComponent(existing.id)}?updateMask.fieldPaths=approvalEmailSentAt&key=`
  );
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: {
        approvalEmailSentAt: { stringValue: new Date().toISOString() },
      },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error(
      "[shop-applications] mark approval email failed",
      res.status,
      detail
    );
    return false;
  }
  return true;
}

/** Durable dedupe after application-received email succeeds. */
export async function markSellerReceivedEmailSent(
  id: string
): Promise<boolean> {
  const existing = await findStoredShopApplication({ id });
  if (!existing) return false;
  if (existing.receivedEmailSentAt) return true;
  const base = firestoreBase();
  if (!base) return false;
  const url = base.replace(
    "/shopApplications?key=",
    `/shopApplications/${encodeURIComponent(existing.id)}?updateMask.fieldPaths=receivedEmailSentAt&key=`
  );
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: {
        receivedEmailSentAt: { stringValue: new Date().toISOString() },
      },
    }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    console.error(
      "[shop-applications] mark received email failed",
      res.status,
      detail
    );
    return false;
  }
  return true;
}

