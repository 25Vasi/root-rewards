/**
 * Legacy Stripe Dashboard path alias.
 *
 * Prefer: POST /api/webhooks/stripe
 *   https://www.forestbuddies.com/api/webhooks/stripe
 *
 * Some Stripe endpoints were configured as /api/stripe/webhook (404).
 * This thin re-export keeps those configs working without duplicating logic.
 *
 * `runtime` / `dynamic` are declared here (not re-exported) so Next can
 * statically detect the Node.js webhook handler config.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export { POST } from "@/app/api/webhooks/stripe/route";
