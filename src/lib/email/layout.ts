import { getAppUrlForEmail } from "@/lib/email/config";
import { SUPPORT_EMAIL } from "@/lib/email/kinds";

/** Forest Buddies palette shared by every transactional email. */
export const EMAIL_BRAND = {
  forest: "#1b4332",
  moss: "#2d6a4f",
  leaf: "#40916c",
  mint: "#95d5b2",
  cream: "#f8f9f6",
  border: "#d8e8dc",
  divider: "#e8f0ea",
  muted: "#5c7366",
  fine: "#7a9084",
  font: "'DM Sans',Helvetica,Arial,sans-serif",
  display: "Fraunces,Georgia,serif",
} as const;

const B = EMAIL_BRAND;

/** Shared eco-themed HTML shell for transactional emails. */
export function emailLayout(opts: {
  preheader: string;
  title: string;
  bodyHtml: string;
  /** Inner footer line under the body (defaults to shop-oriented copy). */
  footerBlurb?: string;
  /** Fine-print under the card (defaults to account/order wording). */
  receivingReason?: string;
}): string {
  const appUrl = getAppUrlForEmail();
  const footerBlurb =
    opts.footerBlurb ??
    "Grown with care · Every purchase can fund trees, oceans, and climate education.";
  const receivingReason =
    opts.receivingReason ??
    "You’re receiving this because you have an account or order with Forest Buddies.";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <title>${escapeHtml(opts.title)}</title>
  <!--[if !mso]><!-->
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;600&family=Fraunces:wght@600&display=swap" rel="stylesheet" />
  <!--<![endif]-->
</head>
<body style="margin:0;padding:0;background:${B.cream};color:${B.forest};-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">
    ${escapeHtml(opts.preheader)}
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${B.cream};padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid ${B.border};">
          <tr>
            <td style="background:${B.forest};background-image:linear-gradient(135deg,${B.forest} 0%,${B.moss} 55%,${B.leaf} 100%);padding:28px 28px 24px;">
              <p style="margin:0;font-family:${B.font};font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:${B.mint};">
                Forest Buddies
              </p>
              <h1 style="margin:8px 0 0;font-family:${B.display};font-size:28px;line-height:1.2;font-weight:600;color:${B.cream};">
                ${escapeHtml(opts.title)}
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;font-family:${B.font};font-size:16px;line-height:1.6;color:${B.forest};">
              ${opts.bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 28px;font-family:${B.font};font-size:13px;line-height:1.5;color:${B.muted};">
              <p style="margin:0 0 8px;">${escapeHtml(footerBlurb)}</p>
              <p style="margin:0;">
                <a href="${escapeHtml(appUrl)}" style="color:${B.forest};font-weight:600;">Visit Forest Buddies</a>
                &nbsp;·&nbsp;
                <a href="${escapeHtml(appUrl)}/marketplace" style="color:${B.forest};">Marketplace</a>
                &nbsp;·&nbsp;
                <a href="${escapeHtml(appUrl)}/dashboard" style="color:${B.forest};">Dashboard</a>
              </p>
            </td>
          </tr>
        </table>
        <p style="margin:16px 0 0;font-family:${B.font};font-size:12px;color:${B.fine};">
          ${escapeHtml(receivingReason)}
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Strip CR/LF so user input can never break out of an email header. */
export function headerSafe(value: string, max = 120): string {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, max);
}

export function ctaButton(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;margin-top:8px;padding:14px 22px;background:${B.forest};color:${B.cream};text-decoration:none;border-radius:12px;font-family:${B.font};font-size:15px;font-weight:600;">${escapeHtml(label)}</a>`;
}

export function textLink(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}" style="color:${B.forest};font-weight:600;">${escapeHtml(label)}</a>`;
}

/** Paragraph with pre-escaped inner HTML. */
export function paragraph(innerHtml: string, opts?: { muted?: boolean }): string {
  const style = opts?.muted
    ? `margin:0 0 14px;font-size:14px;color:${B.muted};`
    : "margin:0 0 14px;";
  return `<p style="${style}">${innerHtml}</p>`;
}

export function sectionHeading(label: string): string {
  return `<p style="margin:18px 0 6px;font-size:13px;font-weight:600;color:${B.forest};text-transform:uppercase;letter-spacing:0.06em;">${escapeHtml(label)}</p>`;
}

/** Numbered or bulleted list; items are pre-escaped HTML. */
export function listHtml(itemsHtml: string[], opts?: { ordered?: boolean }): string {
  const tag = opts?.ordered ? "ol" : "ul";
  const items = itemsHtml
    .map((item) => `<li style="margin:0 0 6px;">${item}</li>`)
    .join("");
  return `<${tag} style="margin:0 0 18px;padding-left:20px;color:${B.moss};">${items}</${tag}>`;
}

export type EmailDetailRow = { label: string; value: string | null | undefined };

/** Two-column summary table; empty values are skipped. Values are escaped. */
export function detailsTable(rows: EmailDetailRow[]): string {
  const visible = rows.filter((row) => String(row.value ?? "").trim());
  if (visible.length === 0) return "";
  const body = visible
    .map(
      (row) => `
      <tr>
        <td style="padding:8px 12px 8px 0;border-bottom:1px solid ${B.divider};font-size:13px;color:${B.muted};white-space:nowrap;vertical-align:top;">${escapeHtml(row.label)}</td>
        <td style="padding:8px 0;border-bottom:1px solid ${B.divider};font-size:14px;color:${B.forest};font-weight:600;word-break:break-word;">${escapeHtml(String(row.value).trim())}</td>
      </tr>`
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;">${body}</table>`;
}

export function detailsText(rows: EmailDetailRow[]): string {
  return rows
    .filter((row) => String(row.value ?? "").trim())
    .map((row) => `${row.label}: ${String(row.value).trim()}`)
    .join("\n");
}

export function supportLineHtml(appUrl: string): string {
  return paragraph(
    `Questions? Reply to this email, write to ${textLink(`mailto:${SUPPORT_EMAIL}`, SUPPORT_EMAIL)} or visit ${textLink(`${appUrl}/support`, "Support")}.`,
    { muted: true }
  );
}

export function supportLineText(appUrl: string): string {
  return `Questions? Reply to this email, write to ${SUPPORT_EMAIL} or visit ${appUrl}/support.`;
}

export function textSignature(appUrl: string): string {
  return `— The Forest Buddies team\n${appUrl}`;
}
