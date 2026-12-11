/** Browser helpers for transactional email APIs. */

export type WelcomeSignupMethodClient = "email_password" | "google" | "debug";

export async function requestWelcomeEmail(opts: {
  email: string;
  name?: string | null;
  userId: string;
  signupMethod: WelcomeSignupMethodClient;
  /** Firebase ID token — required; server verifies uid + email match. */
  idToken: string;
}): Promise<{
  ok: boolean;
  mode?: "live" | "demo";
  id?: string;
  skipped?: boolean;
  reason?: string;
  error?: string;
}> {
  const signupMethod = opts.signupMethod;
  const to = opts.email.trim().toLowerCase();
  console.info(
    `[welcome-email] client-request ${JSON.stringify({
      userId: opts.userId,
      to,
      emailDomain: to.includes("@") ? to.split("@")[1] ?? null : null,
      signupMethod,
    })}`
  );
  try {
    // Awaited by register / first-time Google before router.replace.
    const res = await fetch("/api/email/welcome", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.idToken}`,
      },
      keepalive: true,
      body: JSON.stringify({
        email: to,
        name: opts.name ?? undefined,
        // Required — API soft-dedupes by uid only (recreated accounts share email).
        userId: opts.userId,
        signupMethod,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      mode?: "live" | "demo";
      id?: string;
      skipped?: boolean;
      reason?: string;
      error?: string;
    };
    if (!res.ok) {
      console.warn(
        `[welcome-email] client-failed ${JSON.stringify({
          userId: opts.userId,
          to,
          status: res.status,
          message: data.error ?? null,
          reason: data.reason ?? null,
        })}`
      );
      return {
        ok: false,
        skipped: data.skipped === true,
        reason: data.reason,
        error: data.error ?? "Welcome email failed.",
      };
    }
    console.info(
      `[welcome-email] client-complete ${JSON.stringify({
        userId: opts.userId,
        to,
        mode: data.mode ?? null,
        id: data.id ?? null,
        skipped: data.skipped === true,
        reason: data.reason ?? null,
      })}`
    );
    return {
      ok: true,
      mode: data.mode,
      id: data.id,
      skipped: data.skipped,
      reason: data.reason,
    };
  } catch (err) {
    console.warn(
      `[welcome-email] client-error ${JSON.stringify({
        userId: opts.userId,
        message: err instanceof Error ? err.message : "network",
      })}`
    );
    return { ok: false, error: "Welcome email failed." };
  }
}

export async function requestAbandonedCartEmail(opts: {
  email: string;
  previewNames: string[];
  itemCount: number;
  totalPrice: number;
}): Promise<{
  ok: boolean;
  mode?: "live" | "demo";
  error?: string;
}> {
  try {
    const res = await fetch("/api/email/abandoned-cart", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(opts),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      mode?: "live" | "demo";
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error ?? "Could not send reminder." };
    }
    return { ok: true, mode: data.mode };
  } catch {
    return { ok: false, error: "Could not send reminder." };
  }
}

export async function requestHireDecisionEmail(opts: {
  email: string;
  listingTitle: string;
  dates: string;
  decision: "Confirmed" | "Declined";
  requestId?: string;
  listingId?: string;
}): Promise<{ ok: boolean; mode?: "live" | "demo"; error?: string }> {
  try {
    const res = await fetch("/api/email/hire-request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(opts),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      mode?: "live" | "demo";
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error ?? "Could not send that email." };
    }
    return { ok: true, mode: data.mode };
  } catch {
    return { ok: false, error: "Could not send that email." };
  }
}

export async function requestSellerApplicationEmail(opts: {
  email: string;
  name?: string | null;
  shopName: string;
  sellerType: "individual" | "business";
  servicesOffered?: string | null;
  applicationId?: string | null;
  slug?: string | null;
  /** Firebase ID token — the server resolves recipient from the caller's application. */
  idToken: string;
}): Promise<{
  ok: boolean;
  mode?: "live" | "demo" | "skipped";
  id?: string;
  skipped?: boolean;
  error?: string;
}> {
  const to = opts.email.trim().toLowerCase();
  console.info(
    `[seller-application-email] client-request ${JSON.stringify({
      to,
      shopName: opts.shopName,
      sellerType: opts.sellerType,
      applicationId: opts.applicationId ?? null,
    })}`
  );
  try {
    const res = await fetch("/api/email/seller-application", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.idToken}`,
      },
      keepalive: true,
      body: JSON.stringify({
        email: to,
        name: opts.name ?? undefined,
        shopName: opts.shopName,
        sellerType: opts.sellerType,
        servicesOffered: opts.servicesOffered ?? undefined,
        applicationId: opts.applicationId ?? undefined,
        slug: opts.slug ?? undefined,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      mode?: "live" | "demo" | "skipped";
      id?: string;
      skipped?: boolean;
      error?: string;
    };
    if (!res.ok) {
      console.warn(
        `[seller-application-email] client-failed ${JSON.stringify({
          to,
          status: res.status,
          message: data.error ?? null,
        })}`
      );
      return {
        ok: false,
        error: data.error ?? "Seller application email failed.",
      };
    }
    console.info(
      `[seller-application-email] client-complete ${JSON.stringify({
        to,
        mode: data.mode ?? null,
        id: data.id ?? null,
        skipped: data.skipped === true,
      })}`
    );
    return {
      ok: true,
      mode: data.mode,
      id: data.id,
      skipped: data.skipped,
    };
  } catch (err) {
    console.warn(
      `[seller-application-email] client-error ${JSON.stringify({
        to,
        message: err instanceof Error ? err.message : "network",
      })}`
    );
    return { ok: false, error: "Seller application email failed." };
  }
}

/** Admin-only: approval email after shop application is approved. */
export async function requestSellerApprovedEmail(opts: {
  email: string;
  name?: string | null;
  shopName: string;
  applicationId?: string | null;
  slug?: string | null;
  adminEmail: string;
  /** Admin Firebase ID token — required; the server ignores claimed admin emails. */
  idToken: string;
}): Promise<{
  ok: boolean;
  mode?: "live" | "demo" | "skipped";
  id?: string;
  skipped?: boolean;
  error?: string;
}> {
  const to = opts.email.trim().toLowerCase();
  const adminEmail = opts.adminEmail.trim().toLowerCase();
  console.info(
    `[seller-approved-email] client-request ${JSON.stringify({
      to,
      shopName: opts.shopName,
      applicationId: opts.applicationId ?? null,
    })}`
  );
  try {
    const res = await fetch("/api/email/seller-approved", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.idToken}`,
      },
      keepalive: true,
      body: JSON.stringify({
        email: to,
        name: opts.name ?? undefined,
        shopName: opts.shopName,
        applicationId: opts.applicationId ?? undefined,
        slug: opts.slug ?? undefined,
        adminEmail,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      mode?: "live" | "demo" | "skipped";
      id?: string;
      skipped?: boolean;
      error?: string;
    };
    if (!res.ok) {
      console.warn(
        `[seller-approved-email] client-failed ${JSON.stringify({
          to,
          status: res.status,
          message: data.error ?? null,
        })}`
      );
      return {
        ok: false,
        error: data.error ?? "Seller approval email failed.",
      };
    }
    console.info(
      `[seller-approved-email] client-complete ${JSON.stringify({
        to,
        mode: data.mode ?? null,
        id: data.id ?? null,
        skipped: data.skipped === true,
      })}`
    );
    return {
      ok: true,
      mode: data.mode,
      id: data.id,
      skipped: data.skipped,
    };
  } catch (err) {
    console.warn(
      `[seller-approved-email] client-error ${JSON.stringify({
        to,
        message: err instanceof Error ? err.message : "network",
      })}`
    );
    return { ok: false, error: "Seller approval email failed." };
  }
}
