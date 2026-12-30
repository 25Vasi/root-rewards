import type { FlagHit, SellerTrustTier } from "@/types/moderation";

export type { SellerTrustTier } from "@/types/moderation";

export type MembershipTierId = "free" | "impact";

export type AccountStatus = "active" | "deactivated";

export interface UserProfile {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  role: "customer" | "affiliate" | "admin" | "seller";
  affiliateCode?: string;
  membershipTier?: MembershipTierId;
  /** Stripe Customer id — linked when Impact Member is reconciled / purchased */
  stripeCustomerId?: string | null;
  /** Stripe Subscription id for Impact Member */
  stripeSubscriptionId?: string | null;
  /** Soft-delete flag — data retained for legal / compliance */
  accountStatus?: AccountStatus;
  /** When the account was soft-deactivated (ISO) */
  deactivatedAt?: string;
  createdAt?: string;
  /** Resend (or demo) id from welcome email — required for durable “already sent” */
  welcomeEmailId?: string | null;
  /** live/demo = sent (with id); skipped = failed/missing config (retryable) */
  welcomeEmailMode?: "live" | "demo" | "skipped" | null;
  /** ISO timestamp when welcome was successfully sent (dedupe / audit) */
  welcomeEmailSentAt?: string | null;
}

export type SellerStatus =
  | "none"
  | "pending"
  | "approved"
  | "paused"
  | "rejected";

export type ProductApprovalStatus = "pending" | "approved" | "rejected";

export type PayoutStatus = "scheduled" | "processing" | "paid" | "failed";

/** Brand / solo operator on Forest Buddies */
export type SellerType = "individual" | "business";

/** Payload for the Become a Seller application */
export interface SellerApplicationInput {
  sellerType: SellerType;
  /** Public shop / practice name */
  shopName: string;
  bio: string;
  story?: string;
  location?: string;
  /** Self-employed trading name (may match shopName) */
  tradingName?: string;
  /** Comma-separated or free-text services / offerings */
  servicesOffered?: string;
  /** Background for solo professionals */
  professionalBackground?: string;
  /** Registered company / brand legal name */
  companyName?: string;
}

/** Goods vs bookable services vs rentals */
export type ListingType = "product" | "service" | "rental";

/** How the shopper buys: Stripe/stock cart vs outbound Amazon Associates */
export type CommerceType = "first_party" | "affiliate";

/** Company or solo provider for services / rentals */
export type ProviderType = "company" | "self_employed";

export type ServiceDeliveryMode = "in_person" | "remote" | "hybrid";

/** Hire price period for rental listings */
export type HirePeriodUnit = "hour" | "day" | "week";

/** Pickup / delivery option for hire listings */
export type PickupDeliveryOption = "pickup" | "delivery" | "both";

/** One-off bookable date/time (services). */
export interface BookableSlot {
  date?: string;
  time?: string;
  capacity?: number;
}

/** Weekly availability pattern (services). */
export interface WeeklyAvailability {
  days: string[];
  startTime?: string;
  endTime?: string;
  capacity?: number;
}

/**
 * Simple bookable structure — either explicit slots or a weekly pattern.
 * Not a live calendar; partner still confirms.
 */
export type BookableSlots =
  | { mode: "slots"; slots: BookableSlot[] }
  | { mode: "weekly"; weekly: WeeklyAvailability };

/**
 * Admin form listing kind — maps to listingType + commerceType on save.
 * Kept separate so the UI can show four clear options.
 */
export type AdminListingKind =
  | "product_first_party"
  | "product_affiliate_amazon"
  | "service"
  | "rental";

/** Regional size row for apparel / soft goods (aligned EU · UK · US). */
export interface SizeChartRow {
  eu: string;
  uk: string;
  us: string;
  /** Optional body measurement hints (cm) */
  chestCm?: string;
  waistCm?: string;
}

export interface SizeChart {
  rows: SizeChartRow[];
  /** e.g. "True to size — size up for a relaxed fit" */
  note?: string;
}

export interface SellerProduct {
  id: string;
  /** Goods or service offering */
  listingType?: ListingType;
  /** Primary product title */
  name: string;
  /** Short marketing subtitle */
  subtitle: string;
  description: string;
  category: string;
  /** Search keywords / tags */
  tags: string[];
  price: number;
  ecoScore: number;
  /** Units in stock (products) or bookable slots (services) */
  stock: number;
  /** Hero / listing photo (SVG or URL) */
  imageUrl?: string;
  /** Extra gallery frames for Etsy-style detail */
  gallery?: string[];
  /** Materials & origin storytelling (products) */
  materials?: string;
  madeIn?: string;
  careNotes?: string;
  /** How it fits / who it suits — reduces wrong-size returns */
  fitGuide?: string;
  /** Physical measurements when size chart does not apply */
  dimensions?: string;
  /** Apparel / soft-goods size chart (EU / UK / US) */
  sizeChart?: SizeChart;
  /** Service duration e.g. "60 min", "half day" */
  duration?: string;
  /** Rental hire window e.g. "per day", "per weekend" */
  hirePeriod?: string;
  /** Hire price period unit (hour / day / week) */
  hirePeriodUnit?: HirePeriodUnit;
  /** Minimum hire length in period units */
  minHirePeriods?: number;
  /** Maximum hire length in period units */
  maxHirePeriods?: number;
  /** Seller-written hire terms. Empty keeps the Lea Valley lines on Pay. */
  hireTerms?: string;
  /** Price unit note e.g. "per day" — shown with £ amount */
  priceNote?: string;
  /** Booking / hire guidance (no live calendar) */
  bookingNote?: string;
  /** How the service is delivered */
  deliveryMode?: ServiceDeliveryMode;
  /** Location or meeting-link note for the delivery mode */
  deliveryNote?: string;
  /** Booking / availability note */
  availabilityNote?: string;
  /** What’s included (services / hire) */
  whatsIncluded?: string;
  /** Requirements / what to bring (services) */
  requirements?: string;
  /** Group size hint e.g. "1–6" */
  groupSize?: string;
  /** Simple bookable slots or weekly pattern (services) */
  bookableSlots?: BookableSlots;
  /** Optional hire deposit (£) */
  depositAmount?: number;
  /** Pickup / delivery for hire */
  pickupDelivery?: PickupDeliveryOption;
  /** Hire item condition */
  condition?: string;
  /** Optional vehicle fitment (parts / accessories) */
  vehicleMake?: string;
  vehicleModel?: string;
  vehicleYear?: string;
  /** OEM / part-number note */
  oemNote?: string;
  /** Short maker story on the card */
  storySnippet?: string;
  /** How buying this funds impact */
  impactNote?: string;
  /** Admin moderation status */
  status: ProductApprovalStatus;
  reviewedAt?: string;
  reviewNote?: string;
  /** True when auto-approved via trusted seller path */
  autoApproved?: boolean;
  /** Snapshot of rule hits at last submit */
  flagHits?: FlagHit[];
  /** Demo analytics */
  views: number;
  sales: number;
  createdAt: string;
}

export interface SellerAnalytics {
  views: number;
  viewsThisMonth: number;
  sales: number;
  salesThisMonth: number;
  /** Percent, e.g. 1.2 */
  conversionRate: number;
}

export interface SellerPayout {
  id: string;
  amount: number;
  status: PayoutStatus;
  method: string;
  scheduledFor: string;
  paidAt?: string;
}

export interface SellerCauseImpact {
  causeId: string;
  unitsSupported: number;
  label?: string;
}

export interface SellerEarningsBreakdown {
  /** Gross product sales this period */
  productSales: number;
  /** Platform fee (15%) */
  platformFee: number;
  /** Seller net after fee */
  sellerShare: number;
  /** Optional share allocated to causes (demo) */
  causeContribution: number;
  /** Category split for motivational chart */
  byCategory: { category: string; amount: number }[];
}

export interface SellerProfile {
  uid: string;
  email: string;
  shopName: string;
  /** Public URL segment: /shop/[slug] */
  slug: string;
  /** Solo / self-employed vs registered brand */
  sellerType?: SellerType;
  /** Short one-liner about the brand */
  bio: string;
  /** Longer founder / brand story */
  story?: string;
  /** Self-employed trading name shown on the public shop */
  tradingName?: string;
  /** What they offer — services and/or goods (application + profile) */
  servicesOffered?: string;
  /** Solo professional background / credentials */
  professionalBackground?: string;
  /** Registered company or legal brand name */
  companyName?: string;
  /** Optional shop banner photo */
  coverImageUrl?: string;
  /** City / region shown on the public shop */
  location?: string;
  /** One-line founder note under the hero */
  founderNote?: string;
  /** Narrative tying products to causes */
  impactStory?: string;
  /** Causes the shop supports */
  impact?: SellerCauseImpact[];
  status: SellerStatus;
  appliedAt?: string;
  approvedAt?: string;
  /** Seller paused their shop — listings hidden, data kept */
  pausedAt?: string;
  /** Seller left the program — can re-apply; data kept */
  canceledAt?: string;
  /**
   * Admin override for trust tier.
   * When set, used instead of computed metrics.
   */
  trustOverride?: SellerTrustTier | null;
  /** Last computed tier (cached for UI) */
  trustTier?: SellerTrustTier;
  products: SellerProduct[];
  earnings: {
    total: number;
    /** In escrow / awaiting next cycle */
    pending: number;
    /** Ready to request payout */
    available: number;
    thisMonth: number;
    orders: number;
    breakdown?: SellerEarningsBreakdown;
  };
  analytics: SellerAnalytics;
  payouts: SellerPayout[];
  payoutMethod?: string;
  /** Lea Valley hire enquiries — persisted with this shop, not the shopper’s browser only */
  hireRequests?: Array<{
    id: string;
    listingId: string;
    listingTitle: string;
    name: string;
    email: string;
    dates: string;
    shopUid: string;
    shopName: string;
    createdAt: string;
    status: "new" | "Confirmed" | "Declined" | "Paid";
    paidTotal?: number;
    sellerShare?: number;
    partnerPot?: number;
  }>;
}

export interface CompetitorPrice {
  store: string;
  price: number;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  imageUrl: string;
  category: string;
  sustainabilityScore: number;
  affiliateCommissionPercent: number;
  /** When set, checkout credits this seller's earnings */
  sellerUid?: string;
  /**
   * Alias persisted on Firestore products (`sellerId`).
   * Prefer `sellerUid` in app code; both are kept in sync when loading.
   */
  sellerId?: string;
  /** Goods (default) or service offering */
  listingType?: ListingType;
  /** Optional vehicle fitment (car parts / accessories) */
  vehicleMake?: string;
  vehicleModel?: string;
  vehicleYear?: string;
  /** OEM / cross-reference note */
  oemNote?: string;
  /**
   * first_party = Stripe/cart; affiliate = Shop Amazon with saved Associates URL.
   * Default first_party when omitted.
   */
  commerceType?: CommerceType;
  /**
   * Full Amazon Associates product URL (required when commerceType is affiliate).
   * Opened by Shop Amazon CTA; tag should already be present.
   */
  amazonAffiliateUrl?: string;
  /** Units in stock — N/A / omitted for pure affiliate listings */
  stock?: number | null;
  rentalDuration?: number; // days, only for rental items
  /** Optional external price comparisons (Amazon, etc.) */
  competitorPrices?: CompetitorPrice[];
  /** Amazon ASIN for deep affiliate links (falls back to tagged search) */
  amazonAsin?: string;
  /**
   * Last known amazon.co.uk stock. `false` means currently unavailable —
   * cards should not show a stored GBP amount. Omitted on first-party rows.
   */
  amazonAvailable?: boolean | null;
  /** Rich listing details — shown in product detail to reduce returns */
  materials?: string;
  /** Search keywords from seller listings (optional on affiliate rows) */
  tags?: string[];
  /** Public shop name for first-party / seller rows */
  shopName?: string;
  /** Public shop slug — /shop/[slug]?listing=… */
  shopSlug?: string;
  madeIn?: string;
  careNotes?: string;
  fitGuide?: string;
  dimensions?: string;
  sizeChart?: SizeChart;
  duration?: string;
  deliveryMode?: ServiceDeliveryMode;
  /** Location or meeting-link note for the delivery mode */
  deliveryNote?: string;
  availabilityNote?: string;
  /** Service / rental provider */
  providerType?: ProviderType;
  providerName?: string;
  /** e.g. "Ilford / Redbridge" or "UK-wide online" */
  areaServed?: string;
  /** Rental hire window e.g. "weekend" / "per day" */
  hirePeriod?: string;
  /** Hire price period unit (hour / day / week) */
  hirePeriodUnit?: HirePeriodUnit;
  /** Minimum hire length in period units */
  minHirePeriods?: number;
  /** Maximum hire length in period units */
  maxHirePeriods?: number;
  /** Seller-written hire terms shown on the listing and on Pay. */
  hireTerms?: string;
  /** Unit label shown after price e.g. "per visit" */
  priceNote?: string;
  /** External booking link (Calendly / Google Calendar) */
  bookingUrl?: string;
  /** Default: email to confirm — not a live calendar */
  bookingNote?: string;
  contactEmail?: string;
  /** Optional rental deposit (£) */
  depositAmount?: number;
  whatsIncluded?: string;
  whatsNotIncluded?: string;
  /** Requirements / what to bring (services) */
  requirements?: string;
  /** Group size hint e.g. "1–6" */
  groupSize?: string;
  /** Simple bookable slots or weekly pattern (services) */
  bookableSlots?: BookableSlots;
  /** Pickup / delivery for hire */
  pickupDelivery?: PickupDeliveryOption;
  /** Hire item condition */
  condition?: string;
}

export interface AffiliateStats {
  clicks: number;
  conversions: number;
  earnings: number;
  pendingPayout: number;
  /** Confirmed payouts only (external partners may hold more in pending) */
  pendingPartnerReports?: number;
}

export type AffiliatePlatformId =
  | "forest-buddies"
  | "amazon"
  | "target"
  | "rei"
  | "etsy"
  | "walmart"
  | "clickbank";

export type AffiliateEventType = "click" | "conversion" | "outbound";

export type AffiliateConversionStatus =
  | "confirmed"
  | "pending"
  | "reversed";

export interface AffiliateEvent {
  id: string;
  type: AffiliateEventType;
  code: string;
  platformId?: AffiliatePlatformId;
  productId?: string;
  productName?: string;
  orderTotal?: number;
  commission?: number;
  /** External partners often post pending first */
  status?: AffiliateConversionStatus;
  /** Destination host for outbound partner clicks */
  destination?: string;
  createdAt: string;
}

export interface AffiliateAttribution {
  code: string;
  capturedAt: string;
  expiresAt: string;
  platformId?: AffiliatePlatformId;
  productId?: string;
  productName?: string;
  landingPath?: string;
}

export interface CartItem extends Product {
  quantity: number;
  rentalDuration?: number;
}
