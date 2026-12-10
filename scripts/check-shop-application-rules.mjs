/**
 * Emulator-free consistency check: firestore.rules for shopApplications must
 * match the fields / doc-id conventions used by shop-applications-server.ts.
 *
 * Run: node scripts/check-shop-application-rules.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const rules = readFileSync(join(root, "firestore.rules"), "utf8");
const server = readFileSync(
  join(root, "src/lib/shop-applications-server.ts"),
  "utf8"
);
const constants = readFileSync(
  join(root, "src/lib/shop-applications-constants.ts"),
  "utf8"
);

const matchStart = rules.indexOf("match /shopApplications/{applicationId}");
assert.ok(matchStart >= 0, "shopApplications match block missing");
const after = rules.slice(matchStart);
const nextMatch = after.indexOf("\n    match /", 1);
const block = nextMatch >= 0 ? after.slice(0, nextMatch) : after;

function mustInclude(haystack, needle, label) {
  assert.ok(
    haystack.includes(needle),
    `Expected ${label} to include ${JSON.stringify(needle)}`
  );
}

// Single source of truth for collection + id
mustInclude(
  constants,
  'SHOP_APPLICATIONS_COLLECTION = "shopApplications"',
  "constants collection"
);
mustInclude(
  constants,
  'SHOP_APPLICATIONS_PROJECT_ID = "rootrewards-76775"',
  "constants project"
);
mustInclude(constants, "cleanShopApplicationId", "constants id cleaner");
mustInclude(server, "SHOP_APPLICATIONS_COLLECTION", "server uses shared collection");
mustInclude(server, "cleanShopApplicationId", "server uses shared id cleaner");
mustInclude(
  server,
  "`/${SHOP_APPLICATIONS_COLLECTION}",
  "server REST path uses constant"
);
// Uid-keyed creates must NOT stamp uid/slug (older allowlists reject → rules_denied).
assert.ok(
  /Intentionally omits `uid` on uid-keyed docs/.test(server) ||
    /omit `uid` on uid-keyed/.test(server) ||
    /omits `uid`/.test(server) ||
    /Intentionally omits `uid` and `slug`/.test(server),
  "server documents omitting uid on uid-keyed creates"
);
assert.ok(
  /Uid-keyed creates omit it|omit slug|omits `uid` and `slug`/i.test(server),
  "server documents omitting slug on uid-keyed creates"
);
assert.ok(
  !/payload\.uid = id/.test(server),
  "server must not assign payload.uid = id (breaks older rules)"
);
assert.ok(
  /slugKeyedCreate/.test(server),
  "server gates slug writes behind slug-keyed creates only"
);

// Auth gates — no public write
mustInclude(block, "isSignedIn()", "rules require sign-in for writes");
mustInclude(block, "isApplicationOwner()", "rules owner helper");
mustInclude(block, "isCatalogAdmin()", "rules admin helper");
mustInclude(
  block,
  "request.auth.uid.lower() == applicationId",
  "rules uid-keyed owner check"
);
mustInclude(
  block,
  "cvasi.crisan@gmail.com",
  "rules admin email (same as products / lib/admin)"
);
mustInclude(block, "allow create: if !isExistingShopId()", "create rule present");
mustInclude(
  block,
  "&& isSignedIn()",
  "create requires isSignedIn (not public write)"
);
assert.ok(
  /allow create:[\s\S]*?isSignedIn\(\)/.test(block),
  "create clause must require isSignedIn"
);

// Create fields written by createStoredShopApplicationDetailed
for (const field of [
  "uid",
  "shopName",
  "sellerType",
  "companyName",
  "servicesOffered",
  "email",
  "slug",
  "status",
  "autoApproved",
  "appliedAt",
]) {
  mustInclude(block, `'${field}'`, `create keys allow ${field}`);
}
mustInclude(block, "status == 'pending'", "create requires pending");
mustInclude(block, "autoApproved == false", "create requires autoApproved false");
mustInclude(block, "createUidFieldOk", "create validates optional uid field");
mustInclude(server, "usedApiKey", "REST omits browser API key when Bearer present");
mustInclude(
  server,
  "summarizeShopApplicationWriteFields",
  "denial diagnostics for rules-relevant fields"
);

// Cancel / reopen / approve / email flags
mustInclude(block, "status == 'cancelled'", "cancel status");
mustInclude(block, "cancelledAt", "cancel stamp");
mustInclude(block, "approvalEmailSentAt", "approval email flag");
mustInclude(block, "receivedEmailSentAt", "received email flag");
mustInclude(block, "reviewedAt", "approve stamp");
mustInclude(block, "studio-product-", "studio product id pattern");

// Listing upsert / admin review (REST fallback) — missing on pre-#24 rulesets
mustInclude(block, "'listings'", "listings in known keys / update clauses");
mustInclude(
  block,
  "hasOnly(['listings'])",
  "owner/admin listings-only update mask"
);
mustInclude(
  block,
  "Owner upserts catalog listings on an approved shop",
  "owner listings update comment"
);
mustInclude(
  block,
  "Admin approve/reject (and live-email stamp) on listing rows",
  "admin listings update comment"
);
mustInclude(server, "probeListingsWriteAccess", "listings dry-run probe");
mustInclude(server, "LISTING_RULES_REMEDIATION", "listing remediation copy");
mustInclude(server, 'operation: "listing"', "listing REST classifier op");

// REST auth forwarding helpers in server
mustInclude(server, "Authorization", "REST forwards Authorization");
mustInclude(server, "Bearer", "REST uses Bearer token");
mustInclude(server, "classifyFirestoreRestError", "REST error classifier");
mustInclude(server, "api_key_restricted", "API key restriction reason");
mustInclude(server, "missing_auth", "missing auth reason");
mustInclude(server, "rules_denied", "rules denial reason");
mustInclude(
  server,
  "API_KEY_HTTP_REFERRER_BLOCKED",
  "detects referrer-blocked API keys"
);

console.log("check-shop-application-rules: ok");
