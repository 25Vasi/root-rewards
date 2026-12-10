/**
 * Firestore rules tests for shopApplications — exact app create payload.
 *
 * Run via: npm run test:rules
 * (firebase emulators:exec --only firestore)
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const rules = readFileSync(join(root, "firestore.rules"), "utf8");

const PROJECT_ID = "forest-buddies-rules-test";
const OWNER_UID = "AbCdefGHIjklMNOpqrsTUVwx1234";
const OWNER_UID_DOC = OWNER_UID.toLowerCase();
const OTHER_UID = "otherUserUid000000000000001";
const ADMIN_EMAIL = "cvasi.crisan@gmail.com";

/**
 * Exact field set written by createStoredShopApplicationDetailed REST create
 * for uid-keyed docs. Intentionally omits `uid` and `slug` (doc id ===
 * lowercased auth uid) so older deployed allowlists still accept the write.
 */
function appCreatePayload(overrides = {}) {
  return {
    shopName: "Moss & Thread",
    sellerType: "individual",
    companyName: "Moss & Thread",
    servicesOffered: "Repair & Upcycling, Other: ceramic mending",
    email: "seller@example.com",
    status: "pending",
    autoApproved: false,
    appliedAt: "2026-12-08T15:54:00.000Z",
    ...overrides,
  };
}

let testEnv;

describe("shopApplications rules", function () {
  this.timeout(60_000);

  before(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: { rules, host: "127.0.0.1", port: 8080 },
    });
  });

  after(async () => {
    await testEnv?.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  function ownerDb() {
    return testEnv
      .authenticatedContext(OWNER_UID, { email: "seller@example.com" })
      .firestore();
  }

  function otherDb() {
    return testEnv
      .authenticatedContext(OTHER_UID, { email: "other@example.com" })
      .firestore();
  }

  function adminDb() {
    return testEnv
      .authenticatedContext("adminUid000000000000000001", {
        email: ADMIN_EMAIL,
      })
      .firestore();
  }

  function unauthDb() {
    return testEnv.unauthenticatedContext().firestore();
  }

  async function seedPending(extra = {}) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx
        .firestore()
        .collection("shopApplications")
        .doc(OWNER_UID_DOC)
        .set(appCreatePayload(extra));
    });
  }

  describe("create (app payload)", () => {
    it("owner create with exact app fields is allowed", async () => {
      await assertSucceeds(
        ownerDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .set(appCreatePayload())
      );
    });

    it("owner create with uid field is allowed", async () => {
      await assertSucceeds(
        ownerDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .set(appCreatePayload({ uid: OWNER_UID_DOC }))
      );
    });

    it("owner create with optional slug is still allowed by current rules", async () => {
      await assertSucceeds(
        ownerDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .set(appCreatePayload({ slug: "moss-thread" }))
      );
    });

    it("owner create with older minimal allowlist fields only is allowed", async () => {
      // Maximal production-compat shape (no uid/slug/bio extras).
      await assertSucceeds(
        ownerDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .set({
            shopName: "Moss & Thread",
            sellerType: "individual",
            companyName: "Moss & Thread",
            servicesOffered: "Legal, Other: contract clinics",
            email: "seller@example.com",
            status: "pending",
            autoApproved: false,
            appliedAt: "2026-12-08T15:54:00.000Z",
          })
      );
    });

    it("other uid cannot create under owner doc id", async () => {
      await assertFails(
        otherDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .set(appCreatePayload({ email: "other@example.com" }))
      );
    });

    it("unauthenticated create denied", async () => {
      await assertFails(
        unauthDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .set(appCreatePayload())
      );
    });

    it("self-approve on create denied", async () => {
      await assertFails(
        ownerDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .set(appCreatePayload({ status: "approved" }))
      );
    });

    it("autoApproved true on create denied", async () => {
      await assertFails(
        ownerDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .set(appCreatePayload({ autoApproved: true }))
      );
    });

    it("unknown extra field on create denied", async () => {
      await assertFails(
        ownerDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .set(appCreatePayload({ hackerField: "nope" }))
      );
    });

    it("slug-keyed owner create with matching uid field is allowed", async () => {
      await assertSucceeds(
        ownerDb()
          .collection("shopApplications")
          .doc("moss-thread")
          .set(
            appCreatePayload({
              uid: OWNER_UID_DOC,
              slug: "moss-thread",
            })
          )
      );
    });

    it("slug-keyed create with forged uid denied", async () => {
      await assertFails(
        ownerDb()
          .collection("shopApplications")
          .doc("moss-thread")
          .set(
            appCreatePayload({
              uid: OTHER_UID.toLowerCase(),
              slug: "moss-thread",
            })
          )
      );
    });
  });

  describe("diagnostics subpath", () => {
    it("owner can write and delete diagnostics/ping", async () => {
      const ref = ownerDb()
        .collection("shopApplications")
        .doc(OWNER_UID_DOC)
        .collection("diagnostics")
        .doc("ping");
      await assertSucceeds(
        ref.set({ ok: true, at: "2026-12-09T00:00:00.000Z" })
      );
      await assertSucceeds(ref.delete());
    });

    it("other user cannot write owner diagnostics/ping", async () => {
      await assertFails(
        otherDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .collection("diagnostics")
          .doc("ping")
          .set({ ok: true })
      );
    });
  });

  describe("admin / cancel / reopen", () => {
    it("admin can read/list", async () => {
      await seedPending();
      const db = adminDb();
      await assertSucceeds(
        db.collection("shopApplications").doc(OWNER_UID_DOC).get()
      );
      await assertSucceeds(db.collection("shopApplications").get());
    });

    it("public can read (soft-launch)", async () => {
      await seedPending();
      await assertSucceeds(
        unauthDb().collection("shopApplications").doc(OWNER_UID_DOC).get()
      );
    });

    it("admin can approve pending", async () => {
      await seedPending();
      await assertSucceeds(
        adminDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .update({
            status: "approved",
            reviewedAt: "2026-12-08T16:00:00.000Z",
          })
      );
    });

    it("owner cannot self-approve", async () => {
      await seedPending();
      await assertFails(
        ownerDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .update({
            status: "approved",
            reviewedAt: "2026-12-08T16:00:00.000Z",
          })
      );
    });

    it("owner can cancel pending", async () => {
      await seedPending();
      await assertSucceeds(
        ownerDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .update({
            status: "cancelled",
            cancelledAt: "2026-12-08T16:05:00.000Z",
            receivedEmailSentAt: null,
            approvalEmailSentAt: null,
          })
      );
    });

    it("owner can reopen cancelled with REST reset fields", async () => {
      await seedPending({
        status: "cancelled",
        cancelledAt: "2026-12-08T16:05:00.000Z",
        receivedEmailSentAt: "2026-12-08T15:55:00.000Z",
      });

      // Matches resetCancelledShopApplicationRest (no uid stamp on uid-keyed docs).
      await assertSucceeds(
        ownerDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .update({
            shopName: "Moss & Thread Co",
            sellerType: "business",
            companyName: "Moss & Thread Co",
            servicesOffered: "Workshops",
            email: "seller@example.com",
            slug: "moss-thread",
            status: "pending",
            autoApproved: false,
            appliedAt: "2026-12-08T17:00:00.000Z",
            cancelledAt: null,
            reviewedAt: null,
            receivedEmailSentAt: null,
            approvalEmailSentAt: null,
          })
      );
    });

    it("admin can stamp approval email flag", async () => {
      await seedPending({
        status: "approved",
        reviewedAt: "2026-12-08T16:00:00.000Z",
      });
      await assertSucceeds(
        adminDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .update({ approvalEmailSentAt: "2026-12-08T16:01:00.000Z" })
      );
    });

    it("owner can stamp received email flag", async () => {
      await seedPending();
      await assertSucceeds(
        ownerDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .update({ receivedEmailSentAt: "2026-12-08T15:56:00.000Z" })
      );
    });

    it("owner can upsert listings on approved shop", async () => {
      await seedPending({
        status: "approved",
        reviewedAt: "2026-12-08T16:00:00.000Z",
        listings: [],
      });
      await assertSucceeds(
        ownerDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .update({
            listings: [
              {
                id: "sp-1",
                name: "Hemp tote",
                price: 24,
                category: "Apparel",
                listingType: "product",
                status: "pending",
                stock: 10,
              },
            ],
          })
      );
    });

    it("owner cannot upsert listings while still pending", async () => {
      await seedPending({ listings: [] });
      await assertFails(
        ownerDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .update({
            listings: [
              {
                id: "sp-1",
                name: "Hemp tote",
                price: 24,
                category: "Apparel",
                listingType: "product",
                status: "pending",
                stock: 10,
              },
            ],
          })
      );
    });

    it("admin can update listing status", async () => {
      await seedPending({
        status: "approved",
        reviewedAt: "2026-12-08T16:00:00.000Z",
        listings: [
          {
            id: "sp-1",
            name: "Hemp tote",
            price: 24,
            category: "Apparel",
            listingType: "product",
            status: "pending",
            stock: 10,
          },
        ],
      });
      await assertSucceeds(
        adminDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .update({
            listings: [
              {
                id: "sp-1",
                name: "Hemp tote",
                price: 24,
                category: "Apparel",
                listingType: "product",
                status: "approved",
                stock: 10,
              },
            ],
          })
      );
    });

    it("other user cannot upsert listings on owner shop", async () => {
      await seedPending({
        status: "approved",
        reviewedAt: "2026-12-08T16:00:00.000Z",
        listings: [],
      });
      await assertFails(
        otherDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .update({
            listings: [
              {
                id: "sp-hack",
                name: "Forged listing",
                price: 1,
                category: "Apparel",
                listingType: "product",
                status: "pending",
                stock: 1,
              },
            ],
          })
      );
    });

    it("unauthenticated cannot upsert listings", async () => {
      await seedPending({
        status: "approved",
        reviewedAt: "2026-12-08T16:00:00.000Z",
        listings: [],
      });
      await assertFails(
        unauthDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .update({
            listings: [
              {
                id: "sp-1",
                name: "Hemp tote",
                price: 24,
                category: "Apparel",
                listingType: "product",
                status: "pending",
                stock: 10,
              },
            ],
          })
      );
    });

    it("non-admin cannot approve listing status (admin only)", async () => {
      await seedPending({
        status: "approved",
        reviewedAt: "2026-12-08T16:00:00.000Z",
        listings: [
          {
            id: "sp-1",
            name: "Hemp tote",
            price: 24,
            category: "Apparel",
            listingType: "product",
            status: "pending",
            stock: 10,
          },
        ],
      });
      // Owner may touch listings (API forces Pending for new rows / keeps prior
      // Admin decisions). A different signed-in user must not approve.
      await assertFails(
        otherDb()
          .collection("shopApplications")
          .doc(OWNER_UID_DOC)
          .update({
            listings: [
              {
                id: "sp-1",
                name: "Hemp tote",
                price: 24,
                category: "Apparel",
                listingType: "product",
                status: "approved",
                stock: 10,
              },
            ],
          })
      );
    });

    it("slug-keyed owner can upsert listings via email ownership", async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await ctx
          .firestore()
          .collection("shopApplications")
          .doc("moss-thread")
          .set(
            appCreatePayload({
              uid: OWNER_UID_DOC,
              slug: "moss-thread",
              status: "approved",
              reviewedAt: "2026-12-08T16:00:00.000Z",
              listings: [],
            })
          );
      });
      await assertSucceeds(
        ownerDb()
          .collection("shopApplications")
          .doc("moss-thread")
          .update({
            listings: [
              {
                id: "sp-slug-1",
                name: "Slug tote",
                price: 18,
                category: "Apparel",
                listingType: "product",
                status: "pending",
                stock: 3,
              },
            ],
          })
      );
    });
  });

  describe("sanity", () => {
    it("loads rules with shopApplications match", () => {
      assert.match(rules, /match \/shopApplications\/\{applicationId\}/);
    });
  });
});
