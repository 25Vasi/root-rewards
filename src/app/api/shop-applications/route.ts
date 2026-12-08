import { NextResponse } from "next/server";

import { isAdminUser } from "@/lib/admin";
import { isEmailConfigured } from "@/lib/email/config";
import {
  SELLER_APPLICATION_TEMPLATE,
  SELLER_APPROVED_TEMPLATE,
} from "@/lib/email/kinds";
import {
  sendSellerApplicationReceivedEmail,
  sendSellerApprovedEmail,
} from "@/lib/email/messages";
import { verifyFirebaseIdToken } from "@/lib/firebase/admin";
import {
  approveStoredShopApplication,
  cancelStoredShopApplication,
  createStoredShopApplicationDetailed,
  findStoredShopApplication,
  listStoredShopApplicationsDetailed,
  markSellerApprovalEmailSent,
  markSellerReceivedEmailSent,
} from "@/lib/shop-applications-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

function logSellerApplication(
  event: "attempt" | "succeeded" | "failed" | "cancel attempt" | "cancel succeeded" | "cancel failed",
  meta: Record<string, unknown>
) {
  console.info(`[seller-application] ${event}`, meta);
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization")?.trim() || "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  return token || null;
}

export async function GET() {
  try {
    const result = await listStoredShopApplicationsDetailed();
    if (result.error && result.applications.length === 0) {
      return NextResponse.json(
        {
          applications: [],
          error: result.error.message,
          code: result.error.code,
          backend: result.backend,
        },
        { status: 503, headers: noStore }
      );
    }
    return NextResponse.json(
      {
        applications: result.applications,
        backend: result.backend,
        ...(result.error
          ? { error: result.error.message, code: result.error.code }
          : {}),
      },
      { headers: noStore }
    );
  } catch (err) {
    const detail = err instanceof Error ? err.message : "list_failed";
    console.error("[shop-applications] GET failed", detail);
    return NextResponse.json(
      {
        applications: [],
        error: "Could not load shop applications.",
        detail,
      },
      { status: 503, headers: noStore }
    );
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: noStore }
    );
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { error: "Missing application." },
      { status: 400, headers: noStore }
    );
  }
  const raw = body as Record<string, unknown>;
  const shopName = typeof raw.shopName === "string" ? raw.shopName.trim() : "";
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  const email = typeof raw.email === "string" ? raw.email.trim() : "";
  if (!shopName || !id) {
    logSellerApplication("failed", {
      uid: id || null,
      email: email || null,
      reason: "missing_application",
    });
    return NextResponse.json(
      { error: "Missing application." },
      { status: 400, headers: noStore }
    );
  }
  const sellerType =
    typeof raw.sellerType === "string" ? raw.sellerType : "business";
  const companyName =
    typeof raw.companyName === "string" ? raw.companyName : shopName;
  const servicesOffered =
    typeof raw.servicesOffered === "string" ? raw.servicesOffered : "";
  const slug = typeof raw.slug === "string" ? raw.slug : undefined;
  const name =
    typeof raw.name === "string" ? raw.name.trim().slice(0, 80) : "";

  logSellerApplication("attempt", {
    uid: id,
    email: email || null,
    shopName,
    slug: slug || null,
  });

  const save = await createStoredShopApplicationDetailed({
    id,
    shopName,
    sellerType,
    companyName,
    servicesOffered,
    email,
    slug,
    appliedAt: typeof raw.appliedAt === "string" ? raw.appliedAt : undefined,
  });
  if (!save.application) {
    logSellerApplication("failed", {
      uid: id,
      email: email || null,
      shopName,
      code: save.error?.code ?? "write_failed",
      detail: save.error?.detail ?? save.error?.message ?? null,
      backend: save.backend,
    });
    const status =
      save.error?.code === "not_configured"
        ? 503
        : save.error?.code === "permission_denied"
          ? 403
          : save.error?.code === "invalid_input"
            ? 400
            : 502;
    return NextResponse.json(
      {
        error: save.error?.message ?? "Could not save the shop application.",
        code: save.error?.code ?? "write_failed",
        backend: save.backend,
      },
      { status, headers: noStore }
    );
  }

  const saved = save.application;
  logSellerApplication("succeeded", {
    uid: saved.id,
    email: saved.email || email || null,
    shopName: saved.shopName,
    backend: save.backend,
    existed: Boolean(save.existed),
  });

  // Primary path for application-received email (awaited). Failures do not
  // fail submit. Client may also call /api/email/seller-application as backup.
  let receivedEmailSent = Boolean(saved.receivedEmailSentAt);
  let receivedEmailId: string | undefined;
  let receivedEmailMode: "live" | "demo" | "skipped" | undefined;
  if (saved.email && !saved.receivedEmailSentAt) {
    const to = saved.email.trim().toLowerCase();
    console.info("[email] seller-application attempt", {
      to,
      template: SELLER_APPLICATION_TEMPLATE,
      applicationId: saved.id,
      source: "shop-applications-post",
    });
    try {
      const mail = await sendSellerApplicationReceivedEmail({
        to: saved.email,
        name: name || saved.shopName,
        shopName: saved.shopName,
        sellerType: saved.sellerType,
        servicesOffered: saved.servicesOffered || null,
      });
      if (mail.ok) {
        receivedEmailSent = true;
        receivedEmailId = mail.id;
        receivedEmailMode = mail.mode;
        await markSellerReceivedEmailSent(saved.id).catch((err) => {
          console.warn("[email] seller-application mark-sent failed", err);
        });
        console.info("[email] seller-application succeeded", {
          to,
          template: SELLER_APPLICATION_TEMPLATE,
          mode: mail.mode,
          id: mail.id,
          applicationId: saved.id,
          source: "shop-applications-post",
        });
      } else {
        console.warn("[email] seller-application failed", {
          to,
          template: SELLER_APPLICATION_TEMPLATE,
          error: mail.error,
          applicationId: saved.id,
          source: "shop-applications-post",
        });
      }
    } catch (err) {
      console.warn("[email] seller-application failed", {
        to,
        template: SELLER_APPLICATION_TEMPLATE,
        error: err instanceof Error ? err.message : "send_failed",
        applicationId: saved.id,
        source: "shop-applications-post",
      });
    }
  } else if (saved.receivedEmailSentAt) {
    receivedEmailMode = "skipped";
    console.info("[email] seller-application succeeded", {
      to: saved.email.trim().toLowerCase() || null,
      template: SELLER_APPLICATION_TEMPLATE,
      skipped: true,
      reason: "already_sent",
      applicationId: saved.id,
      source: "shop-applications-post",
    });
  }

  return NextResponse.json(
    {
      application: saved,
      receivedEmailSent,
      receivedEmailId,
      receivedEmailMode,
      configured: isEmailConfigured(),
      backend: save.backend,
      existed: Boolean(save.existed),
    },
    { headers: noStore }
  );
}

export async function PATCH(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: noStore }
    );
  }
  const payload =
    body && typeof body === "object"
      ? (body as Record<string, unknown>)
      : {};
  const adminEmail =
    request.headers.get("x-admin-email")?.trim() ||
    (typeof payload.adminEmail === "string" ? payload.adminEmail.trim() : "") ||
    "";
  if (!isAdminUser(adminEmail)) {
    return NextResponse.json(
      { error: "Forbidden." },
      { status: 403, headers: noStore }
    );
  }
  const id = typeof payload.id === "string" ? payload.id.trim() : "";
  const slug = typeof payload.slug === "string" ? payload.slug.trim() : "";
  const emailHint =
    typeof payload.email === "string" ? payload.email.trim() : "";
  const shopNameHint =
    typeof payload.shopName === "string" ? payload.shopName.trim() : "";
  if (!id && !slug && !emailHint && !shopNameHint) {
    return NextResponse.json(
      { error: "Missing application." },
      { status: 400, headers: noStore }
    );
  }

  // Resolve Firebase uid / legacy slug / email so approve + email always find
  // the Firestore doc (PR #14 stored slug ids while admin passed uid).
  const resolved = await findStoredShopApplication({
    id: id || null,
    slug: slug || null,
    email: emailHint || null,
    shopName: shopNameHint || null,
  });
  if (!resolved) {
    return NextResponse.json(
      { error: "Could not approve the shop." },
      { status: 502, headers: noStore }
    );
  }

  const result = await approveStoredShopApplication(resolved.id);
  if (!result?.ok) {
    return NextResponse.json(
      { error: "Could not approve the shop." },
      { status: 502, headers: noStore }
    );
  }

  // Primary approval email path — awaited; failures do not roll back approval.
  let approvalEmailSent = result.approvalEmailSent;
  let approvalEmailId: string | undefined;
  let approvalEmailMode: "live" | "demo" | "skipped" | undefined;
  const to = (result.email || emailHint).trim().toLowerCase();
  if (to && !result.approvalEmailSent) {
    console.info("[email] seller-approved attempt", {
      to,
      template: SELLER_APPROVED_TEMPLATE,
      applicationId: result.id,
      source: "shop-applications-patch",
    });
    try {
      const mail = await sendSellerApprovedEmail({
        to,
        name: result.shopName,
        shopName: result.shopName,
      });
      if (mail.ok) {
        approvalEmailSent = true;
        approvalEmailId = mail.id;
        approvalEmailMode = mail.mode;
        await markSellerApprovalEmailSent(result.id).catch((err) => {
          console.warn("[email] seller-approved mark-sent failed", err);
        });
        console.info("[email] seller-approved succeeded", {
          to,
          template: SELLER_APPROVED_TEMPLATE,
          mode: mail.mode,
          id: mail.id,
          applicationId: result.id,
          source: "shop-applications-patch",
        });
      } else {
        console.warn("[email] seller-approved failed", {
          to,
          template: SELLER_APPROVED_TEMPLATE,
          error: mail.error,
          applicationId: result.id,
          source: "shop-applications-patch",
        });
      }
    } catch (err) {
      console.warn("[email] seller-approved failed", {
        to,
        template: SELLER_APPROVED_TEMPLATE,
        error: err instanceof Error ? err.message : "send_failed",
        applicationId: result.id,
        source: "shop-applications-patch",
      });
    }
  } else if (result.approvalEmailSent) {
    approvalEmailMode = "skipped";
    console.info("[email] seller-approved succeeded", {
      to: to || null,
      template: SELLER_APPROVED_TEMPLATE,
      skipped: true,
      reason: "already_sent",
      applicationId: result.id,
      source: "shop-applications-patch",
    });
  }

  return NextResponse.json(
    {
      id: result.id,
      status: "approved",
      alreadyApproved: result.alreadyApproved,
      approvalEmailSent,
      approvalEmailId,
      approvalEmailMode,
      email: result.email || emailHint,
      shopName: result.shopName || shopNameHint,
      sellerType: result.sellerType,
      configured: isEmailConfigured(),
    },
    { headers: noStore }
  );
}

/** Applicant cancels their own pending application (auth required). */
export async function DELETE(request: Request) {
  const token = bearerToken(request);
  if (!token) {
    logSellerApplication("cancel failed", {
      uid: null,
      email: null,
      reason: "missing_bearer_token",
    });
    return NextResponse.json(
      { error: "Sign in required to cancel a seller application." },
      { status: 401, headers: noStore }
    );
  }

  const verified = await verifyFirebaseIdToken(token);
  if (!verified) {
    logSellerApplication("cancel failed", {
      uid: null,
      email: null,
      reason: "invalid_token",
    });
    return NextResponse.json(
      { error: "Sign in required to cancel a seller application." },
      { status: 401, headers: noStore }
    );
  }

  let slug: string | undefined;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body?.slug === "string" && body.slug.trim()) {
      slug = body.slug.trim();
    }
  } catch {
    // Body is optional for DELETE.
  }

  logSellerApplication("cancel attempt", {
    uid: verified.uid,
    email: verified.email,
    slug: slug || null,
  });

  const result = await cancelStoredShopApplication({
    applicantUid: verified.uid,
    email: verified.email,
    slug,
  });

  if (!result.ok) {
    const conflict = Boolean(result.conflictStatus);
    logSellerApplication("cancel failed", {
      uid: verified.uid,
      email: verified.email || result.email || null,
      applicationId: result.id,
      conflictStatus: result.conflictStatus ?? null,
      code: result.error?.code ?? "write_failed",
      detail: result.error?.detail ?? result.error?.message ?? null,
      backend: result.backend,
    });
    const status =
      result.error?.code === "permission_denied"
        ? 403
        : result.error?.code === "not_configured"
          ? 503
          : result.error?.code === "invalid_input"
            ? 400
            : conflict
              ? 409
              : 502;
    return NextResponse.json(
      {
        error:
          result.error?.message ?? "Could not cancel the shop application.",
        code: result.error?.code ?? "write_failed",
        conflictStatus: result.conflictStatus,
        backend: result.backend,
      },
      { status, headers: noStore }
    );
  }

  logSellerApplication("cancel succeeded", {
    uid: verified.uid,
    email: verified.email || result.email || null,
    applicationId: result.id,
    alreadyCancelled: result.alreadyCancelled,
    backend: result.backend,
  });

  return NextResponse.json(
    {
      id: result.id,
      status: "cancelled",
      alreadyCancelled: result.alreadyCancelled,
      email: result.email || verified.email,
      shopName: result.shopName,
      backend: result.backend,
    },
    { headers: noStore }
  );
}
