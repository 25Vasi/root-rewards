# Forest Buddies

A sustainable marketplace and affiliate platform built with **Next.js 15**, **Tailwind CSS**, **shadcn/ui**, and **Firebase** (Auth + Firestore).

## Features

- Eco-friendly marketing site with hero, marketplace, affiliates, and about pages
- Firebase Auth context (email/password) with Firestore user profiles
- Affiliate dashboard with demo stats and referral link placeholder
- Responsive navigation with mobile sheet menu
- Design tokens: forest green, sage, cream, gold rewards accent

## Prerequisites

- Node.js 20+
- npm
- A [Firebase](https://console.firebase.google.com/) project (for auth and database)

## Quick start

```bash
cd C:\Users\cvasi\Projects\root-rewards
npm install
cp .env.local.example .env.local   # Windows: copy .env.local.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Firebase setup

1. Create a project in the [Firebase Console](https://console.firebase.google.com/).
2. **Build → Authentication → Sign-in method**: enable **Email/Password**.
3. **Build → Firestore Database**: create a database (start in test mode for local dev, then add security rules before production).
4. **Project settings → General → Your apps**: register a **Web** app and copy the config object.
5. Paste values into `.env.local`:

   | Variable | Firebase config field |
   |----------|------------------------|
   | `NEXT_PUBLIC_FIREBASE_API_KEY` | apiKey |
   | `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | authDomain |
   | `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | projectId |
   | `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | storageBucket |
   | `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | messagingSenderId |
   | `NEXT_PUBLIC_FIREBASE_APP_ID` | appId |

6. Restart `npm run dev` after changing env vars.

### Ask Leafy photo matching (Grok Vision)

Snap & Match on `/recommend` calls `POST /api/vision/analyze`. Server code reads:

| Variable | Required | Purpose |
|----------|----------|---------|
| `XAI_API_KEY` | For live vision | xAI API bearer token (same name as on Vercel). Never expose to the client. |
| `XAI_VISION_MODEL` | Optional | Vision-capable model id. Defaults to `grok-4.7`. Resolved only by `resolveXaiVisionModel()` — deprecated `grok-2-vision*` values are ignored with a server warning. |

Without `XAI_API_KEY`, the API returns an explicitly labelled **demo** mock (local/dev). When the key is set but the upstream model call fails, the API returns a clear error (no silent demo swap). Prefer unsetting `XAI_VISION_MODEL` on Vercel so production uses the code default; if it is still set to a retired id (`grok-2-vision-1212`), the server ignores it and falls back to `grok-4.7`.

### Ask Leafy nearest stores (Google Places)

“Nearest store for your photo” on `/recommend` (and Buy Local nearby) calls `POST /api/places/nearby`. Server code reads:

| Variable | Required | Purpose |
|----------|----------|---------|
| `GOOGLE_MAPS_API_KEY` | For live Places | Google Cloud API key with **Places API (New)** enabled. Server-only — never use `NEXT_PUBLIC_`. |

**Google Cloud setup**

1. Create (or open) a project in [Google Cloud Console](https://console.cloud.google.com/).
2. Enable **Places API (New)** (API Library → search “Places API (New)”).
3. Create an API key (APIs & Services → Credentials). Prefer restricting the key to Places API (New) and to your server / Vercel egress where possible.
4. Put the key in `.env.local` as `GOOGLE_MAPS_API_KEY=…` for local dev.

Without the key, Ask Leafy shows a clear **not configured** message (and may list labelled demo catalog makers). When the key is set but Places returns an error, the UI shows a **request failed** message — it does not silently pretend demo pins are live Maps results.

**Exactly what to set on Vercel**

1. Vercel project → **Settings → Environment Variables**.
2. Add name: `GOOGLE_MAPS_API_KEY` (exact spelling).
3. Value: your Google Cloud API key string (Production + Preview as needed).
4. Do **not** prefix with `NEXT_PUBLIC_`.
5. Redeploy so serverless routes pick up the variable.
6. Confirm: open `/recommend`, Snap & Match a photo, then **Find nearest store** — you should see Google Maps–sourced cards (name, address, distance, rating/open-now, hours/phone/website when available, Open in Maps). `GET /api/places/nearby` should report `"configured": true`.

**Field mask / billing note**

`src/lib/google-places.ts` requests only the Places (New) fields the UI needs (`displayName`, address, location, rating, opening hours, types, Maps URI, `websiteUri`, `nationalPhoneNumber`). Hours, rating, website, and phone are Enterprise SKU fields; the key stays server-side (`GOOGLE_MAPS_API_KEY`, never `NEXT_PUBLIC_`). Do not use a `*` field mask.

**Nearest-store filter heuristic (Ask Leafy)**

Chips: **All / Zero-waste / Markets / Other**. Classification uses Places `types` plus name/blurb keywords (`deriveStoreFilterBucket` in `src/lib/local-commerce.ts`):

- Zero-waste — zero-waste, refill, bulk, package-free, eco shop/store, etc.
- Markets — `farmers_market` / `*market*` types, or “market” / flea / bazaar in the name
- Other — everything else (grocery, pharmacy, general retail, makers)

**Eco ranking (Ask Leafy photo matches)**

When the photo looks eco / zero-waste (`src/lib/ask-leafy-local-bridge.ts`), nearest stores are re-ranked before the filter chips: zero-waste/refill (+100), Forest Buddies makers (+80), markets (+40), large supermarket chains (−50), then distance. Zero-waste picks get a badge; All / Zero-waste / Markets / Other chips still apply.

**Ask Leafy → Buy Local deep-link**

After a photo match, **Buy Local** opens `/local?from=ask-leafy&city=…&radius=…&categories=zero-waste,refill,…` (categories from vision labels/keywords). Buy Local shows removable filter chips and biases Places search. Hearts on Ask Leafy nearest-store cards save into the same Buy Local favourites (`localStorage`). When no local products are in range, Buy Local also suggests the closest zero-waste shops (Places + catalog makers) alongside expand-radius.

**Buy Local (`/local`)**

With a city or geolocation set, Buy Local calls the same `POST /api/places/nearby` module and shared store card fields. Catalog/chain pins are a labelled fallback only when Places is missing, failed, or empty — stock is never claimed as live.

### Transactional email (Resend)

Welcome, seller-application, and approval mail are sent server-side with Resend. Each message has one recipient: the person who signed up, the applicant, or (for the separate admin review note) the admin inbox.

| Variable | Required | Purpose |
|----------|----------|---------|
| `RESEND_API_KEY` | For live send | Resend API key (`re_…`). Server-only — never `NEXT_PUBLIC_`. |
| `EMAIL_FROM` | For live send | From address on a domain verified in Resend, e.g. `Forest Buddies <noreply@forestbuddies.com>`. |
| `RESEND_FROM_EMAIL` | Optional | Used only when `EMAIL_FROM` is empty. Same verified-domain rule. |
| `ADMIN_NOTIFICATION_EMAIL` | Optional | Inbox for the distinct admin review note. Not the welcome or applicant recipient. |

In production, a personal Gmail or `onboarding@resend.dev` From is refused. Resend only delivers those test senders to the account owner, so a correct `to` would still land in the wrong inbox. Do not set `WELCOME_EMAIL_TO`, `EMAIL_TO`, or `RESEND_TO` — production refuses those so welcome mail cannot be redirected.

`GET /api/email/status` reports whether the key and From are set (`fromIsTestOrPersonal`) and never returns the key or the From address.

### Suggested Firestore collections

- `users/{uid}` — profile: `email`, `displayName`, `role`, `affiliateCode`, `updatedAt`
- `products/{id}` — marketplace catalog (optional; UI includes placeholders until populated)

### Example security rules (starter)

Rules live in `firestore.rules` (deploy via `firebase.json`):

- `users/{uid}` — owner read; create only as `role: "customer"`; updates cannot change `role`; field length limits
- `products/{id}` — public read, no client writes
- Default deny for all other paths

```bash
firebase login
firebase use rootrewards-76775
npm run deploy:rules
# equivalent: firebase deploy --only firestore:rules --project rootrewards-76775
```

After deploy, confirm the ruleset time in Firebase Console → Firestore → **Rules** (published timestamp), or:

```bash
firebase firestore:rules get --project rootrewards-76775
```

Project id is set in `.firebaserc` (`rootrewards-76775`). Collection name + doc id helpers live in `src/lib/shop-applications-constants.ts` (`shopApplications`). CI can deploy rules via `.github/workflows/deploy-firestore-rules.yml` when `FIREBASE_TOKEN` or `FIREBASE_SERVICE_ACCOUNT` is configured as a repo secret (do not commit secrets). Manual deploy remains:

```bash
firebase login
firebase use rootrewards-76775
npm run deploy:rules
```

### Recommended: Firebase Admin service account (Vercel)

Seller application **and listing** writes prefer the Admin SDK (bypasses security rules). Set this on Vercel for reliability — especially if production Firestore rules may still be a pre-#24 ruleset without the owner/admin `listings` update clause:

1. Firebase Console → Project settings → Service accounts → **Generate new private key** (downloads a JSON file).
2. Open the JSON and minify to **one line** (or paste as-is; Vercel accepts multiline if you use the UI env editor carefully).
3. Vercel project → Settings → Environment Variables → add `FIREBASE_SERVICE_ACCOUNT` = the full JSON string (Production + Preview as needed).
4. Ensure `private_key` newlines survive: if the value uses literal `\n` escapes, the app rewrites them; if you paste real newlines inside JSON, keep valid JSON. Grant the account **Cloud Datastore User** on `rootrewards-76775`.
5. Redeploy the Vercel project so the env var is available to serverless functions.
6. Confirm with a signed-in `GET /api/shop-applications/diagnostics`:
   - `adminSdk.initOk: true` (preferred)
   - and/or `listingsDryRun.allowed: true`
   - `opsAlert.show: false` when healthy
   - If `listingsDryRun.rulesLikelyStale: true`, deploy rules (command above) — REST listing upserts update field `listings` only and are denied by older rulesets.

Without a service account, the API falls back to Firestore REST with the caller’s Firebase ID token (and omits the browser API key from the URL so HTTP-referrer restrictions cannot block the request). Uid-keyed creates omit the `uid` field so older rules allowlists still accept the write. **Listing upserts cannot be made compatible with pre-#24 rules** (those rulesets have no `listings` update allow clause) — use Admin SDK or deploy current `firestore.rules`. Admin Dashboard shows a banner when diagnostics detect a missing service account or stale rules.

Client helpers: `src/lib/validation.ts` (form checks) and `src/lib/rate-limit.ts` (browser cooldown simulation). Legal pages: `/privacy`, `/terms`.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start development server |
| `npm run build` | Production build |
| `npm run start` | Run production server |
| `npm run lint` | ESLint |
| `npm run test:rules` | Firestore rules unit tests (emulator) |
| `npm run deploy:rules` | Deploy `firestore.rules` only |

## Project structure

```text
src/
  app/                    # App Router pages
  components/
    layout/               # Header, footer, nav
    ui/                   # shadcn components
  contexts/               # AuthProvider
  lib/firebase/           # Firebase client modules
  types/                  # Shared TypeScript types
```

## License

Private — all rights reserved.
