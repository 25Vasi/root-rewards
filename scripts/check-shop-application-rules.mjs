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

// Collection + id conventions from server code
mustInclude(server, 'collection("shopApplications")', "server Admin path");
mustInclude(server, "/documents/shopApplications", "server REST path");
mustInclude(server, "cleanApplicationId", "server id cleaner");
mustInclude(server, ".toLowerCase()", "server lowercases doc ids");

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
