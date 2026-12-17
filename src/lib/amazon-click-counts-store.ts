import "server-only";

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";

import {
  isVisitorDayKey,
  recentVisitorDayKeys,
  summarizeVisitorCounts,
  visitorCountValue,
  visitorDayKey,
} from "@/lib/visitor-counts";

export type AmazonClickStorage = "firestore" | "file";

const COLLECTION = "amazonClickDaily";
const RETAIN_DAYS = 14;
const globalKey = "__forest_buddies_amazon_clicks__";

type DayMap = Record<string, number>;
type MemoryStore = { days: DayMap };

function memoryStore(): MemoryStore {
  const g = globalThis as typeof globalThis & {
    [globalKey]?: MemoryStore;
  };
  if (!g[globalKey]) g[globalKey] = { days: {} };
  return g[globalKey];
}

/** Test-only. Production counts live in Firestore or `.data/amazon-clicks.json`. */
export function resetAmazonClickMemoryForTests(): void {
  const g = globalThis as typeof globalThis & {
    [globalKey]?: MemoryStore;
  };
  delete g[globalKey];
}

function dataFilePath(): string {
  const override = process.env.AMAZON_CLICK_COUNTS_FILE?.trim();
  if (override) return override;
  return path.join(process.cwd(), ".data", "amazon-clicks.json");
}

async function firestoreDb() {
  if (process.env.AMAZON_CLICK_COUNTS_BACKEND === "file") return null;
  if (!process.env.FIREBASE_SERVICE_ACCOUNT?.trim()) return null;
  const { getAdminFirestore } = await import("@/lib/firebase/admin");
  return getAdminFirestore();
}

function loadDisk(): DayMap | null {
  try {
    const file = dataFilePath();
    if (!existsSync(file)) return null;
    const parsed = JSON.parse(readFileSync(file, "utf8")) as {
      days?: unknown;
    };
    if (!parsed?.days || typeof parsed.days !== "object") return null;
    const days: DayMap = {};
    for (const [day, value] of Object.entries(parsed.days)) {
      if (!isVisitorDayKey(day)) continue;
      const count = visitorCountValue(value);
      if (count > 0) days[day] = count;
    }
    return days;
  } catch {
    return null;
  }
}

function saveDisk(days: DayMap) {
  try {
    const file = dataFilePath();
    const dir = path.dirname(file);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(file, JSON.stringify({ days }, null, 2));
  } catch {
    // Serverless disks may be read-only. This process still has the totals.
  }
}

function loadMerged(): DayMap {
  const mem = memoryStore();
  const disk = loadDisk();
  if (disk) {
    for (const [day, count] of Object.entries(disk)) {
      if (count > (mem.days[day] ?? 0)) mem.days[day] = count;
    }
  }
  return mem.days;
}

function pruneDays(days: DayMap, anchor: string): DayMap {
  let latest = anchor;
  for (const day of Object.keys(days)) {
    if (isVisitorDayKey(day) && day > latest) latest = day;
  }
  const keep = new Set(recentVisitorDayKeys(latest, RETAIN_DAYS));
  const next: DayMap = {};
  for (const [day, count] of Object.entries(days)) {
    if (keep.has(day) && count > 0) next[day] = count;
  }
  return next;
}

let writeChain: Promise<void> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writeChain.then(task, task);
  writeChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function incrementFile(day: string): Promise<void> {
  await enqueue(async () => {
    const days = loadMerged();
    days[day] = visitorCountValue(days[day]) + 1;
    const pruned = pruneDays(days, day);
    memoryStore().days = pruned;
    saveDisk(pruned);
  });
}

async function incrementFirestore(
  day: string,
  db: NonNullable<Awaited<ReturnType<typeof firestoreDb>>>
): Promise<void> {
  const { FieldValue } = await import("firebase-admin/firestore");
  await db
    .collection(COLLECTION)
    .doc(day)
    .set(
      {
        clicks: FieldValue.increment(1),
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
}

async function readFirestore(
  days: string[],
  db: NonNullable<Awaited<ReturnType<typeof firestoreDb>>>
): Promise<DayMap> {
  const refs = days.map((day) => db.collection(COLLECTION).doc(day));
  const snaps = await db.getAll(...refs);
  const out: DayMap = {};
  for (const snap of snaps) {
    if (!snap.exists) continue;
    const count = visitorCountValue(snap.get("clicks"));
    if (count > 0) out[snap.id] = count;
  }
  return out;
}

/** One Amazon affiliate click-through. Every click counts; nothing else is stored. */
export async function recordAmazonClick(day: string): Promise<void> {
  if (!isVisitorDayKey(day)) throw new Error("Invalid Amazon click day");
  const db = await firestoreDb();
  if (db) {
    await incrementFirestore(day, db);
    return;
  }
  await incrementFile(day);
}

export async function readAmazonClickSummary(now = new Date()): Promise<{
  today: number;
  last7Days: number;
  storage: AmazonClickStorage;
}> {
  const today = visitorDayKey(now);
  const keys = recentVisitorDayKeys(today, 7);
  const db = await firestoreDb();
  if (db) {
    const byDay = await readFirestore(keys, db);
    return { ...summarizeVisitorCounts(byDay, today), storage: "firestore" };
  }
  const byDay = loadMerged();
  return { ...summarizeVisitorCounts(byDay, today), storage: "file" };
}
