import type { ThemeV1 } from './theme';

/*
 * Response and request shapes of the Storefront API (`/v1`). Money is always
 * an integer number of minor units (kuruş for `TRY`). Dates are ISO 8601
 * strings. Fields the API may add later are not described here.
 */

// ---------------------------------------------------------------- store

/** Shipping price rules of the store (minor units). */
export interface ShippingRules {
  /** Price when no other rule applies; `0` = free shipping. */
  flatMinor?: number;
  /** A subtotal of at least this ships free. */
  freeAboveMinor?: number;
  /**
   * Weight bands, ascending by `maxGrams`: the parcel pays the first band
   * it fits; heavier than every band, it pays `flatMinor`.
   */
  weightBands?: { maxGrams: number; priceMinor: number }[];
}

/** Store contact details. */
export interface StoreContact {
  /** Contact e-mail address. */
  email: string | null;
  /** Contact phone number. */
  phone: string | null;
}

/**
 * The seller's company details, as entered in the store settings. Use them
 * in an imprint or footer. Each field is null when not set.
 */
export interface StoreCompany {
  /** Legal title of the company. */
  title: string | null;
  /** Registered address. */
  address: string | null;
  /** Tax office (vergi dairesi). */
  taxOffice: string | null;
  /** Tax number (10 or 11 digits). */
  taxNumber: string | null;
  /** MERSIS number (16 digits). */
  mersisNumber: string | null;
  /** KEP (registered e-mail) address. */
  kepAddress: string | null;
}

/** What a cookie is for: necessary ones need no consent. */
export type CookieCategory = 'necessary' | 'analytics' | 'marketing';

/** A cookie the store uses, for the consent banner and the cookie policy. */
export interface CookieInfo {
  /** Cookie name. */
  name: string;
  category: CookieCategory;
  /** What it is for, in the store's language. */
  purpose: string;
  /** How long it is kept, in days. */
  durationDays: number;
  /**
   * True for a cookie its library writes to the registrable domain with no
   * host-only option (Meta, TikTok): on a host under
   * {@link Store.defaultDomainSuffix} that pixel does not run, so leave
   * the cookie out of the list there. (Absent otherwise.)
   */
  customDomainOnly?: boolean;
}

/**
 * The bot challenge checkout requires: render a Cloudflare Turnstile widget
 * with `siteKey` and pass its token to `carts.checkout`.
 */
export interface CheckoutChallenge {
  /** Challenge provider. */
  provider: 'turnstile';
  /** The public Turnstile site key of the store. */
  siteKey: string;
}

/** A node of a Markdoc render tree: a string, or a tag with attributes and children. */
export type ContentNode =
  | string
  | {
      $$mdtype: 'Tag';
      name: string;
      attributes: Record<string, unknown>;
      children: ContentNode[];
    };

/** `GET /v1/content/:key`: store content (Markdoc) as a renderable tree. */
export interface StoreContent {
  key: string;
  title: string;
  /** `Markdoc.transform` output (plain objects). Render with `<Content>`. */
  tree: ContentNode;
}

/** A blog post as listed (no body). */
export interface BlogPostSummary {
  /** URL slug; the argument of `blog.get`. */
  slug: string;
  title: string;
  /** Short teaser text. */
  summary: string;
  /** Storage key of the cover image, or null. */
  coverImage: string | null;
  /**
   * Media URL of `coverImage`, **relative** (`/v1/media/<key>?pk=<key>`):
   * prefix the API origin, or use `client.media.url(post.coverImage)`.
   */
  coverImageUrl: string | null;
  /** When the post went live (ISO 8601). */
  publishedAt: string;
  /** When the post last changed (ISO 8601). */
  updatedAt: string;
}

/** A blog post with its body. */
export interface BlogPost extends BlogPostSummary {
  /** Description for search engines. The summary when none was written. */
  metaDescription: string;
  /** `Markdoc.transform` output (plain objects). Render with `<Content>`. */
  tree: ContentNode;
}

/** `GET /v1/blog`: a page of posts, newest first. */
export interface BlogPostList {
  items: BlogPostSummary[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

/** A legal text kept with a cart or an order: the text the buyer was shown. */
export interface LegalDocument {
  /** Content key, one of {@link LEGAL_KEYS}. */
  key: string;
  title: string;
  /** `Markdoc.transform` output. Render with `<Content>`. */
  tree: ContentNode;
}

/**
 * `POST /v1/carts/:id/agreements`: the order documents filled in for this
 * cart. Show them, then pass `agreementsHash` to `carts.checkout`.
 */
export interface CartAgreements {
  /** The order number the order will get. Already printed in the documents. */
  orderNumber: string;
  /** The order documents (`legal.preliminary-information`, `legal.distance-sales`). */
  documents: LegalDocument[];
  /** Hash of the shown texts (64 hex characters). Checkout refuses a stale one. */
  agreementsHash: string;
  /**
   * The totals the documents were filled with, for this buyer: conditions
   * that need the buyer (first order, per-customer limit) are evaluated, so
   * a first-order discount shows its amount or its `codeReason`, and
   * `pendingCampaigns` is empty. Show these at the review step instead of the
   * cart's buyer-free totals. Null on APIs older than 0.10.0's server side
   * (show the cart's totals then).
   */
  quote: AgreementsQuote | null;
}

/** {@link CartAgreements.quote}: the same shapes as on {@link Cart}. */
export interface AgreementsQuote {
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  shippingDiscountMinor: number;
  /** KDV added on net prices, minor units. Absent on older APIs: 0. */
  taxMinor: number;
  /** Whether the prices include KDV. Absent on older APIs: true. */
  pricesIncludeTax: boolean;
  totalMinor: number;
  appliedCampaigns: AppliedCampaign[];
  pendingCampaigns: PendingCampaign[];
  codeReason: CouponReason | null;
  /** What the gift cards pay of the total together, minor units (0 without a card). */
  giftCardMinor: number;
  /** What the buyer pays by card: `totalMinor - giftCardMinor`. */
  amountDueMinor: number;
  /** Last four characters of the first gift card's code, or null. */
  giftCardLast4: string | null;
  /** Every gift card on the cart in the order applied, with its share. Absent on older APIs: derived from the single card, or `[]`. */
  giftCards: GiftCardShare[];
  /**
   * Why the cart's gift card pays nothing now (as in `cart_changed`), or
   * null when it pays or there is none. Absent on older APIs: null.
   */
  giftCardReason: GiftCardReason | null;
}

/** The ad pixels a store configured (ids are validated by the API). */
export interface AdPixels {
  /** Meta Pixel. */
  meta?: { pixelId: string };
  /** TikTok Pixel. */
  tiktok?: { pixelId: string };
  /** Google tag: GA4 and/or Google Ads. */
  google?: { ga4Id?: string; adsId?: string; adsConversionLabel?: string };
}

/** `GET /v1/store`. */
export interface Store {
  /** Store name. */
  name: string;
  /** Default language (`tr`, `en`, …), or null when not set. */
  defaultLanguage: string | null;
  /** ISO 4217 currency of every price in this store. */
  currency: string;
  /** Storage key of the logo. */
  logo: string | null;
  /**
   * Media URL of the logo, **relative** (`/v1/media/<key>?pk=<key>`): prefix
   * the API origin, or use `client.media.url(store.logo)`.
   */
  logoUrl: string | null;
  /** The theme as stored (not validated); null when the store has none. */
  theme: ThemeV1 | null;
  /**
   * The business's own theme, a `@konfiqo/theme` document (not validated), for
   * a store whose `theme` has no main colour; null when none was chosen.
   * (Absent from older API versions: use your defaults.)
   */
  businessTheme?: Readonly<Record<string, unknown>> | null;
  /** Contact details. */
  contact: StoreContact;
  /** Company details of the seller. */
  company: StoreCompany;
  /** Shipping rules, or null when the store has no shipping configured. */
  shipping: ShippingRules | null;
  /**
   * The challenge checkout requires, or null when none. (Absent from API
   * versions before the challenge existed: treat as null.)
   */
  checkoutChallenge?: CheckoutChallenge | null;
  /**
   * The cookies the store uses; empty when it uses no optional cookie (then
   * nothing needs consent). (Absent from older API versions: treat as [].)
   */
  cookies?: CookieInfo[];
  /**
   * Version of the optional cookie set: a stored consent for another
   * version is void. '' when the store uses no optional cookie.
   */
  consentVersion?: string;
  /**
   * The store's ad pixels; load them only after the shopper granted
   * `marketing`. (Absent from older API versions: treat as none.)
   */
  adPixels?: AdPixels;
  /**
   * The suffix of the stores' default domains (`<slug>.<suffix>`). On a
   * host under it Meta and TikTok are not loaded and the
   * `customDomainOnly` cookies are not listed. (Absent from older API
   * versions: treat every host as a custom domain.)
   */
  defaultDomainSuffix?: string;
  /**
   * The marketing consent text the checkout shows next to an unticked box,
   * with its version (`v1-tr`, `v1-en`). Send `version` as
   * `consentTextVersion` when the buyer ticks the box. Absent on older
   * API versions. Treat absent or null as "show no checkbox".
   */
  marketingConsent?: MarketingConsentText | null;
  /**
   * Whether the store has an active campaign triggered by a code. Offer the
   * code field only when true. Absent on older API versions: read as `true`,
   * so a storefront keeps offering the field there.
   */
  hasCodeCampaigns: boolean;
  /**
   * Whether the store takes company (Kurumsal) invoices. Offer the
   * Bireysel/Kurumsal choice only when true; otherwise send no company
   * `invoice` (the service refuses it at `invoice`). Absent on older API
   * versions: read as `false`.
   */
  companyInvoice: boolean;
  /**
   * Whether catalog prices include KDV. `false` on a net-price store: show
   * "+ KDV" next to prices (the cart adds KDV on top). Absent on older API
   * versions: read as `true`.
   */
  pricesIncludeTax: boolean;
  /**
   * Whether the store has an active, issued gift card. Offer the gift card
   * field only when true. Absent on older API versions: read as `false`.
   */
  hasGiftCards: boolean;
  /**
   * The store's customer identity service, or null when buyers cannot sign
   * in. In a browser, sign in through `@konfiqo/web`'s
   * `createBrowserIdentity({ clientId })` (the store proxies `/auth` to
   * `issuer`); in an app, through `@konfiqo/client/identity` with your
   * own native client id. Absent on older API versions: read as null.
   */
  identity: StoreIdentity | null;
}

/** `Store.identity`: where the store's buyers sign in. */
export interface StoreIdentity {
  /** The identity issuer origin (`https://id.acme.example`). */
  issuer: string;
  /** The store's web client id (browser sign-in). */
  clientId: string;
}

/** The marketing consent text served in `Store.marketingConsent`. */
export interface MarketingConsentText {
  /** Version of the text; send it with a tick as `consentTextVersion`. */
  version: string;
  /** The text to show next to the box, in the store's language. */
  text: string;
}

// ---------------------------------------------------------------- catalog

/** A node of the active category tree. */
export interface Category {
  /** Category id. */
  id: string;
  /** URL slug; the `category` filter of `products.list`. */
  slug: string;
  /** Display name. */
  name: string;
  /** Sort key within its parent (already applied to `children`). */
  sortOrder: number;
  /** Active child categories, sorted. */
  children: Category[];
}

/** `GET /v1/categories`. */
export interface CategoryList {
  /** Root categories, sorted. */
  items: Category[];
}

/** A sellable product variant. */
export interface ProductVariant {
  /** Variant id: what a cart line references. */
  id: string;
  /** Stock-keeping unit. */
  sku: string;
  /** Variant title (`S`, `Red / M`, …), or null for a single-variant product. */
  title: string | null;
  /**
   * The variant's option values as stored (a JSON field; typically an
   * object such as `{ "size": "M" }`), or null.
   */
  optionValues: unknown;
  /** Price, minor units. */
  priceMinor: number;
  /** "Was" price for display, minor units, or null. */
  compareAtPriceMinor: number | null;
  /** ISO 4217 currency of the prices. */
  currency: string;
  /** Units available now (stock minus reservations); never negative. */
  available: number;
}

/** The text a product asks the buyer for, once per cart line. */
export interface ProductPersonalization {
  /** What to ask for (e.g. the label of the input). */
  label: string;
  /** True when the product cannot be bought without the text. */
  required: boolean;
  /** Shortest accepted text, in characters (Unicode code points). */
  minLength: number;
  /** Longest accepted text, in characters (Unicode code points). */
  maxLength: number;
}

/** A product. Only products with at least one sellable variant are listed. */
export interface Product {
  /** Product id. */
  id: string;
  /** URL slug; the argument of `products.get`. */
  slug: string;
  /** Display name. */
  name: string;
  /** Description as the seller wrote it, or null. */
  description: string | null;
  /** Storage key of the product image, or null. */
  image: string | null;
  /**
   * Media URL of `image`, **relative** (`/v1/media/<key>?pk=<key>`): prefix
   * the API origin, or use `client.media.url(product.image)`.
   */
  imageUrl: string | null;
  /** SEO title override, or null (use `name`). */
  seoTitle: string | null;
  /** SEO description, or null. */
  seoDescription: string | null;
  /** The product's (live) category, or null. */
  category: { slug: string; name: string } | null;
  /** Sellable variants. */
  variants: ProductVariant[];
  /** The text the product asks for per cart line; present only when it asks for one. */
  personalization?: ProductPersonalization;
}

/** Paging information of a list. */
export interface Pagination {
  /** 1-based page number. */
  page: number;
  /** Items per page. */
  pageSize: number;
  /** Items matching the query. */
  totalItems: number;
  /** Pages for the query (`0` when nothing matches). */
  totalPages: number;
}

/** `GET /v1/products`. */
export interface ProductPage {
  /** The page's products, sorted by name. */
  items: Product[];
  /** Paging information. */
  pagination: Pagination;
}

/** Filters and paging of `products.list`. All optional. */
export interface ProductListQuery {
  /** Category slug; includes the category's descendants. */
  category?: string;
  /** Search text (name, description, SKU), at most 200 characters. */
  q?: string;
  /** 1-based page (default 1, at most 10 000). */
  page?: number;
  /** Items per page (default 20, 1–100). */
  pageSize?: number;
}

// ---------------------------------------------------------------- carts

/**
 * Why a gift card does not pay (or was refused):
 * - `unknown`: no issued card has this code;
 * - `expired`: past its expiry date;
 * - `empty`: its balance is 0;
 * - `inactive`: the seller switched it off;
 * - `too_many`: the cart already holds the most cards one order takes (5).
 */
export type GiftCardReason =
  'unknown' | 'expired' | 'empty' | 'inactive' | 'too_many';

/** A gift card on a cart (or quote) and the share of the total it pays. */
export interface GiftCardShare {
  /**
   * The card's id, to remove it with `carts.removeGiftCard(cartId, id)`.
   * Empty from an API that carries one card only (remove then takes the
   * cart's cards off).
   */
  id: string;
  /** Last four characters of the card's code. */
  last4: string;
  /** What this card pays of the total, minor units (0 once the cards before it cover it). */
  amountMinor: number;
}

/**
 * Why an entered coupon code (or a campaign) did not apply:
 * - `unknown`: no active campaign has this code;
 * - `used_up`: a single-use code already taken, or a usage limit reached;
 * - `expired` / `not_started`: outside the campaign's dates;
 * - `min_subtotal`: the goods subtotal is below the campaign's minimum;
 * - `first_order_only`: the campaign is for a buyer's first order;
 * - `min_quantity`: too few eligible units for a quantity campaign;
 * - `not_combinable_better`: a better campaign that cannot combine applies.
 */
export type CouponReason =
  | 'expired'
  | 'not_started'
  | 'min_subtotal'
  | 'first_order_only'
  | 'min_quantity'
  | 'used_up'
  | 'not_combinable_better'
  | 'unknown';

/** A campaign that discounted a cart or an order, as the buyer sees it. */
export interface AppliedCampaign {
  /** The campaign id. Present on a cart; absent on an order. */
  campaignId?: string;
  /** The label to show the buyer (e.g. "10% off your first order"). */
  buyerLabel: string;
  /** Goods discount this campaign gave, minor units. */
  discountMinor: number;
  /** Shipping discount this campaign gave, minor units. */
  shippingDiscountMinor: number;
}

/** A campaign that waits for the buyer's details (checkout); not applied yet. */
export interface PendingCampaign {
  /** The campaign id. */
  campaignId?: string;
  /** The label to show the buyer. */
  buyerLabel: string;
}

/** Cart status. Only an `open` cart can change. */
export type CartStatus = 'open' | 'ordered' | 'expired';

/** A priced cart line. Prices are always computed server-side. */
export interface CartLine {
  /**
   * Line id: the argument of `carts.updateLine` / `carts.removeLine`. The
   * variant id for a line without text, `<variantId>~<12 hex>` for a line
   * with text. Required: needs a commerce API that returns it (older servers
   * omit it; there, use `variantId`).
   */
  id: string;
  /** The variant this line holds. */
  variantId: string;
  /** Units, 1–99. */
  quantity: number;
  /**
   * The campaign discount on this line's goods, minor units. Absent on
   * older APIs: the SDK reads it as 0.
   */
  discountMinor: number;
  /**
   * KDV added on this line on net prices, minor units; 0 when the prices
   * include tax. Absent on older APIs: the SDK reads it as 0.
   */
  taxMinor: number;
  /**
   * The buyer's text for this line, or null. Required: older servers omit
   * it (treat it as null there).
   */
  personalization: string | null;
  /**
   * False when the stored text no longer satisfies the product's current
   * rule; checkout then answers `invalid_personalization`. Required: older
   * servers omit it (treat it as true there).
   */
  personalizationValid: boolean;
  /** False when the variant is no longer sold. Checkout refuses the cart. */
  purchasable: boolean;
  /** False when fewer units are available than the line asks for. Checkout refuses the cart. */
  inStock: boolean;
  /** Product id; null when not purchasable. */
  productId: string | null;
  /** Product slug; null when not purchasable. */
  productSlug: string | null;
  /** Product name; null when not purchasable. */
  productName: string | null;
  /** Variant title; null when not purchasable or untitled. */
  variantTitle: string | null;
  /** SKU; null when not purchasable. */
  sku: string | null;
  /** Unit price, minor units; null when not purchasable. */
  unitPriceMinor: number | null;
  /** Line total, minor units (`0` when not purchasable). */
  lineTotalMinor: number;
}

/**
 * The module address shape. Either `address` or `line1` is required;
 * `name` / `phone` / `email` fall back to the customer's. Only `TR` in 0.1.0.
 */
export interface Address {
  /** Recipient name. */
  name?: string;
  /** Recipient phone. */
  phone?: string;
  /** Recipient e-mail. */
  email?: string;
  /** Full street address (alternative to `line1` + `line2`). */
  address?: string;
  /** Street address, first line. */
  line1?: string;
  /** Street address, second line. */
  line2?: string;
  /** District (ilçe). */
  district: string;
  /** City (il). */
  city: string;
  /** Neighbourhood (mahalle or köy). Ask for it; a store accepts an address without one. */
  neighborhood?: string;
  /** Code of the city in the store's address lists (`client.addresses`). */
  provinceCode?: string;
  /** Code of the district in the lists. */
  districtCode?: string;
  /** Code of the neighbourhood in the lists; none for a typed one. */
  neighborhoodCode?: string;
  /** Postal code (or `postalCode`). */
  zipCode?: string;
  /** Postal code (or `zipCode`). */
  postalCode?: string;
  /** Country; `TR` only. */
  country: 'TR';
}

/**
 * The invoice choice as the cart stores it. The tax number is never
 * returned in full: only its last four digits.
 */
export type CartInvoice =
  | { kind: 'person' }
  | {
      kind: 'company';
      title: string;
      taxNumberLast4: string;
      taxOffice: string;
    };

/** The invoice choice of `carts.setCustomer`. */
export type InvoiceInput =
  | { kind: 'person' }
  | {
      kind: 'company';
      /** Company title, at most 200 characters. */
      title: string;
      /**
       * VKN (10 digits), or the owner's TC kimlik no (11 digits) for a sole
       * trader, with a valid checksum. Sealed, never returned. May be left
       * out when the cart already has a company invoice with a tax number
       * (`CartInvoice.taxNumberLast4` not empty): the stored one is kept.
       * Required otherwise (400 at `invoice.taxNumber`).
       */
      taxNumber?: string;
      /** Tax office, at most 100 characters. */
      taxOffice: string;
    };

/** The buyer as stored on a cart. The identity number is never returned. */
export interface CartCustomer {
  /** E-mail address. */
  email: string;
  /** First name. */
  name: string;
  /** Surname. */
  surname: string;
  /** Turkish mobile number, normalised to `90XXXXXXXXXX`. */
  phone: string;
  /** Whether an identity number (TC kimlik no) is on file. */
  identityNumberProvided: boolean;
  /**
   * The invoice choice. Absent on older APIs: the SDK reads it as
   * `{ kind: 'person' }`.
   */
  invoice: CartInvoice;
}

/** The cart view every cart route answers. */
export interface Cart {
  /** Cart id: a bearer capability, keep it private to the buyer. */
  id: string;
  /** Cart status. */
  status: CartStatus;
  /** ISO 4217 currency. */
  currency: string;
  /** Priced lines. */
  lines: CartLine[];
  /** Sum of line totals, minor units. */
  subtotalMinor: number;
  /**
   * Campaign discount on the goods (the sum of the line discounts), minor
   * units. Absent on older APIs: the SDK reads it as 0.
   */
  discountMinor: number;
  /** Shipping price before any shipping discount, minor units. */
  shippingMinor: number;
  /**
   * Campaign discount on the shipping price, minor units. Absent on older
   * APIs: the SDK reads it as 0.
   */
  shippingDiscountMinor: number;
  /**
   * Total to pay, minor units: subtotal - discount + shipping - shipping
   * discount + tax.
   */
  totalMinor: number;
  /**
   * KDV added on top of net prices, minor units; 0 when the prices already
   * include it. Absent on older APIs: the SDK reads it as 0.
   */
  taxMinor: number;
  /**
   * Whether the catalog prices include KDV. When false, `taxMinor` is added
   * to the total. Absent on older APIs: the SDK reads it as true.
   */
  pricesIncludeTax: boolean;
  /**
   * The campaigns that discount this cart. Absent on older APIs: the SDK
   * reads it as `[]`.
   */
  appliedCampaigns: AppliedCampaign[];
  /**
   * Campaigns that wait for the buyer's details at checkout (first order,
   * per-customer limit, customer tier); not applied yet. Absent on older
   * APIs: the SDK reads it as `[]`.
   */
  pendingCampaigns: PendingCampaign[];
  /**
   * The coupon code entered on the cart, or null. Absent on older APIs:
   * the SDK reads it as null.
   */
  couponCode: string | null;
  /**
   * Why the entered code does not discount this cart now, or null (it
   * applies, or no code is entered). Absent on older APIs: the SDK reads it
   * as null.
   */
  codeReason: CouponReason | null;
  /**
   * What the gift cards pay of `totalMinor` together, minor units: each card,
   * in the order applied, pays `min(balance, what is left of the total)`.
   * Absent on older APIs: the SDK reads it as 0.
   */
  giftCardMinor: number;
  /**
   * What the buyer still pays at checkout, minor units:
   * `totalMinor - giftCardMinor`. Absent on older APIs: the SDK reads it as
   * `totalMinor`.
   */
  amountDueMinor: number;
  /**
   * Last four characters of the first gift card entered on the cart, or
   * null. Absent on older APIs: the SDK reads it as null. The full code is
   * never returned.
   */
  giftCardLast4: string | null;
  /**
   * Every gift card on the cart in the order applied, each with the share
   * it pays (`[]` without one). Absent on older APIs: the SDK reads the
   * single card from `giftCardLast4`/`giftCardMinor`, with an empty `id`.
   */
  giftCards: GiftCardShare[];
  /** The selected shipping option id, or null when none (or no longer offered). */
  shippingOption: string | null;
  /** The buyer, or null before `setCustomer`. */
  customer: CartCustomer | null;
  /** Shipping address, or null. */
  shippingAddress: Address | null;
  /** Billing address, or null (= the shipping address). */
  billingAddress: Address | null;
  /** When the cart expires (ISO date). */
  expiresAt: string;
}

/** Body of `carts.addLine`. */
export interface AddLineInput {
  /** Variant id from the catalog. */
  variantId: string;
  /** Units to add, 1–99 (added to an existing line of the same variant and text). */
  quantity: number;
  /**
   * The buyer's text, for a product that asks for one (see
   * `Product.personalization`). Refused with `invalid_personalization` (400)
   * when it breaks the product's rule, or when the product asks for none.
   */
  personalization?: string;
}

/** Body of `carts.updateLine`. */
export interface UpdateLineInput {
  /** New quantity, 1–99. */
  quantity: number;
}

/** Body of `carts.setCustomer`. */
export interface CustomerInput {
  /** E-mail address. */
  email: string;
  /** First name. */
  name: string;
  /** Surname. */
  surname: string;
  /**
   * A **Turkish mobile number**: `05XX…`, `5XX…`, `+90…`, `0090…` (spaces,
   * dashes and parentheses allowed). Anything else is `invalid_request`
   * with `path: "phone"`.
   */
  phone: string;
  /**
   * TC kimlik no, 11 digits with a valid checksum. Required for a person
   * invoice (omitted, the one already on the cart is kept); leave it out
   * for a company invoice. Sealed, never returned.
   */
  identityNumber?: string;
  /**
   * Personal or company invoice. Omitted means a person invoice. Switching
   * back from a company to a person clears the company fields.
   */
  invoice?: InvoiceInput;
  /**
   * Whether the buyer ticked the marketing consent box. Never pre-tick it:
   * the box starts unticked and only the buyer's own action sets it. Omitted
   * or `false` records no consent. With `true`, also send
   * `consentTextVersion`.
   */
  marketingConsent?: boolean;
  /**
   * The `version` of `store.marketingConsent` that was shown next to the
   * tick. Required with `marketingConsent: true`: a missing or unknown
   * version is refused as `invalid_request` with
   * `path: "consentTextVersion"`.
   */
  consentTextVersion?: string;
}

/** Body of `carts.setAddress`. */
export interface AddressInput {
  /** Shipping address. */
  shipping: Address;
  /** Billing address; omitted or null = same as shipping. */
  billing?: Address | null;
}

/** A shipping option offered for a cart. */
export interface ShippingOption {
  /** Option id (`standard` in 0.1.0). */
  id: string;
  /** Price for this cart, minor units. */
  priceMinor: number;
}

/** `GET /v1/carts/:id/shipping-options`. */
export interface ShippingOptionList {
  /** The options this cart can use. */
  items: ShippingOption[];
}

// ---------------------------------------------------------------- checkout

/** The known embed kinds. */
export type CheckoutEmbedKind = 'iyzico-checkout-form';

/**
 * The payment provider's checkout form, passed through from the payments
 * service. Render it as its `kind` says; `iyzico-checkout-form` carries the
 * provider's HTML + scripts in `content`.
 */
export interface CheckoutEmbed {
  /** How to render the form. */
  kind: CheckoutEmbedKind | (string & {});
  /** For `iyzico-checkout-form`: the HTML (with scripts) to inject. */
  content?: string;
  /** Other provider fields. */
  [key: string]: unknown;
}

/**
 * Why payment cannot be (re)opened: `paid` (paid or later), `cancelled`,
 * `processing` (being finalised), or from the payments service `expired`,
 * `failed`, `not_found`.
 */
export type ClosedCheckoutPage =
  | 'paid'
  | 'cancelled'
  | 'processing'
  | 'expired'
  | 'failed'
  | 'not_found'
  | (string & {});

/** Fields every checkout result has. */
export interface CheckoutResultBase {
  /** The order id. */
  orderId: string;
  /** Human-readable order number (`261115-ABCDEF`). */
  orderNumber: string;
  /**
   * The buyer's order-status token, returned **once**, by the checkout that
   * placed the order. Keep it: it is the only key to `orders.get`.
   */
  token?: string;
  /** The order's status, when the service read it (re-opened orders). */
  orderStatus?: OrderStatus;
}

/** Render the provider's form in the page. */
export interface EmbeddedCheckoutResult extends CheckoutResultBase {
  /** Discriminator. */
  presentation: 'embedded';
  /** The form to render. */
  embed: CheckoutEmbed;
  /**
   * The exact URL commerce gave the payment provider to come back to: a
   * native app closes its web view on the first navigation whose URL,
   * without query and fragment, equals it. Absent when the caller is not
   * the order's buyer (a reopen) or commerce could not read it back. Decide
   * the outcome from the order's status, never from this URL.
   */
  returnUrl?: string;
}

/** Send the buyer's browser to `url` (top-level navigation, not an iframe). */
export interface RedirectCheckoutResult extends CheckoutResultBase {
  /** Discriminator. */
  presentation: 'redirect';
  /** The provider's payment page. */
  url: string;
  /** As on {@link EmbeddedCheckoutResult.returnUrl}. */
  returnUrl?: string;
}

/** Payment cannot be (re)opened: show the order status page. */
export interface ClosedCheckoutResult extends CheckoutResultBase {
  /** Discriminator. */
  presentation: 'closed';
  /** Which state to show. */
  page: ClosedCheckoutPage;
}

/** `POST /v1/carts/:id/checkout`, discriminated by `presentation`. */
export type CheckoutResult =
  EmbeddedCheckoutResult | RedirectCheckoutResult | ClosedCheckoutResult;

// ---------------------------------------------------------------- orders

/** Order status (the commerce module's values; future values pass through). */
export type OrderStatus =
  | 'pendingPayment'
  | 'paid'
  | 'fulfilling'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'refunded'
  | 'partiallyRefunded'
  | (string & {});

/**
 * Payment status. `processing` = the payment succeeded and the order is
 * being updated (poll again).
 */
export type PaymentStatus =
  | 'none'
  | 'pending'
  | 'processing'
  | 'succeeded'
  | 'failed'
  | 'expired'
  | 'refunded'
  | 'partiallyRefunded'
  | (string & {});

/** Shipment status (the commerce module's values; future values pass through). */
export type ShipmentStatus =
  | 'requested'
  | 'created'
  | 'picked_up'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'returned'
  | 'cancelled'
  | 'exception'
  | 'failed'
  | (string & {});

/** A line of a placed order. */
export interface OrderLine {
  /** Line id: send it as `lineId` when returning this line. */
  id?: string;
  /** Product id (what ad pixels and analytics use as item id). */
  productId?: string | null;
  /** Product name at order time. */
  productName: string;
  /** SKU at order time. */
  sku: string;
  /** Unit price, minor units. */
  unitPriceMinor: number;
  /** Units. */
  quantity: number;
  /** Line total before the discount, minor units. */
  lineTotalMinor: number;
  /**
   * The campaign discount on this line, minor units (what a partial return
   * of the line refunds less). Absent on older APIs: the SDK reads it as 0.
   */
  discountMinor: number;
  /** The buyer's text for this line; absent or null when there is none. */
  personalization?: string | null;
  /**
   * Units of this line the buyer can still return (the line's quantity less
   * the units in returns that are not cancelled or rejected). 0 when the
   * order takes no return. Absent on older APIs: treat as 0.
   */
  returnableQuantity?: number;
}

/** A shipment of an order. */
export interface OrderShipment {
  /** Shipment status. */
  status: ShipmentStatus;
  /** Carrier name, or null. */
  carrier: string | null;
  /** Tracking number, or null. */
  trackingNumber: string | null;
  /** Carrier tracking page, or null. */
  trackingUrl: string | null;
}

/** `GET /v1/orders/:id?token=` — what a buyer sees of an order. */
export interface Order {
  /** Order id. */
  id: string;
  /** Human-readable order number. */
  orderNumber: string;
  /** Order status. */
  status: OrderStatus;
  /** Payment status. */
  paymentStatus: PaymentStatus;
  /** ISO 4217 currency. */
  currency: string;
  /** Subtotal, minor units. */
  subtotalMinor: number;
  /** Shipping before any shipping discount, minor units. */
  shippingMinor: number;
  /** Campaign discount on the goods, minor units. Absent on older APIs: the SDK reads it as 0. */
  discountMinor: number;
  /** Campaign discount on shipping, minor units. Absent on older APIs: the SDK reads it as 0. */
  shippingDiscountMinor: number;
  /** The campaigns that applied. Absent on older APIs: the SDK reads it as `[]`. */
  appliedCampaigns: AppliedCampaign[];
  /** KDV added on net prices, minor units. Absent on older APIs: the SDK reads it as 0. */
  taxMinor: number;
  /** Whether the prices included KDV. Absent on older APIs: the SDK reads it as true. */
  pricesIncludeTax: boolean;
  /** Total of the order, minor units (a gift card payment is part of it). */
  totalMinor: number;
  /** Paid by gift card, minor units. Absent on older APIs: the SDK reads it as 0. */
  giftCardMinor: number;
  /** Paid by card or other provider: `totalMinor - giftCardMinor`. Absent on older APIs: the SDK reads it as `totalMinor`. */
  amountDueMinor: number;
  /** Last four characters of the first gift card used, or null. Absent on older APIs: the SDK reads it as null. */
  giftCardLast4: string | null;
  /** Last four characters of every gift card used, in the order applied (`[]` without one). Absent on older APIs: the SDK reads `giftCardLast4` as one. */
  giftCardLast4s: string[];
  /** When the order was placed (ISO date), or null. */
  placedAt: string | null;
  /** Shipping address as entered (string fields of the address shape). */
  shippingAddress: Record<string, string> | null;
  /** Billing address as entered, or null. */
  billingAddress: Record<string, string> | null;
  /** Order lines. */
  lines: OrderLine[];
  /** Shipments. */
  shipments: OrderShipment[];
  /** The legal texts the buyer accepted at checkout, as placed. */
  agreements: LegalDocument[];
  /**
   * Whether the buyer may open a return now. Absent on older APIs: treat as
   * not eligible. Show the return form only when `eligible` is true, and
   * show the `deadline`.
   */
  returnable?: OrderReturnable;
  /** The order's returns, oldest first. Absent on older APIs: treat as empty. */
  returns?: OrderReturn[];
}

/** Why a return cannot be opened on an order now. */
export type ReturnBlock =
  | 'unpaid'
  | 'refunded'
  | 'cancelled'
  | 'window_closed'
  | 'open_return'
  | 'too_many_returns'
  | 'nothing_left'
  | (string & {});

/** `Order.returnable`: whether a return can be opened, and until when. */
export interface OrderReturnable {
  /** The buyer may open a return now. */
  eligible: boolean;
  /** Why not, when `eligible` is false. */
  reason: ReturnBlock | null;
  /** Last moment to open a return (ISO date), or null when no deadline is known. */
  deadline: string | null;
}

/** Why a buyer returns a line. */
export type ReturnReason =
  'changedMind' | 'defective' | 'wrongItem' | 'notAsDescribed' | 'other';

/** Where a return stands (the commerce module's values; new values pass through). */
export type ReturnStatus =
  | 'requested'
  | 'approved'
  | 'received'
  | 'refunded'
  | 'rejected'
  | 'cancelled'
  | (string & {});

/** One returned line of an {@link OrderReturn}. */
export interface OrderReturnLine {
  /** The id of the order line (`OrderLine.id`). */
  lineId: string;
  /** Returned units. */
  quantity: number;
  /** The buyer's reason (a reason this SDK does not know passes through). */
  reason: ReturnReason | (string & {});
}

/** A return of an order, as the buyer sees it. */
export interface OrderReturn {
  /** Return id. */
  id: string;
  /** Human-readable number, `<orderNumber>-R<n>`. */
  returnNumber: string;
  /** Status. */
  status: ReturnStatus;
  /** The returned lines. */
  lines: OrderReturnLine[];
  /** Carrier to send the parcel with, from `approved` on; else null. */
  carrier: string | null;
  /** Return code to quote at the carrier, from `approved` on; else null. */
  returnCode: string | null;
  /** Instructions for sending the parcel back, from `approved` on; else null. */
  instructions: string | null;
  /** When the return was opened (ISO date), or null. */
  requestedAt: string | null;
  /** Amount refunded or to be refunded, minor units. */
  refundAmountMinor: number;
  /** Why the seller rejected the return, or null. */
  rejectionReason: string | null;
}

/** `orders.createReturn` input. */
export interface CreateReturnInput {
  /** 1 to 50 lines; a line may appear once. */
  lines: { lineId: string; quantity: number; reason: ReturnReason }[];
  /** A note for the seller, up to 1000 characters. */
  note?: string;
}

// ----------------------------------------------------------------- account

/** `PUT /v1/account/profile` body. */
export interface AccountProfileInput {
  /** First name (1-100 characters). */
  name: string;
  /** Surname (1-100 characters). */
  surname: string;
  /** Turkish mobile number in any common format; stored as `90XXXXXXXXXX`. */
  phone: string;
}

/** A saved address as the API stores it. */
export interface SavedAddress extends Address {
  /** Server-assigned id. */
  id: string;
  /** Whether this is the default address (exactly one is, when any exist). */
  isDefault: boolean;
}

/** A saved address to send: `id` is filled in by the server when absent. */
export interface SavedAddressInput extends Address {
  id?: string;
  isDefault?: boolean;
}

/** One order in the account's order list. */
export interface AccountOrder {
  /** Order number shown to the buyer. */
  number: string;
  /** ISO time the order was placed, or null. */
  placedAt: string | null;
  /** Order status (see {@link OrderStatus}). */
  status: string;
  totalMinor: number;
  currency: string;
  /** Link to the order status page, or null when none exists yet. */
  statusUrl: string | null;
}

/** `GET /v1/account`. Name, surname and phone are null until a profile is saved. */
export interface Account {
  /**
   * The store customer's email, else the buyer's verified one at the
   * identity service; null when there is neither (a buyer who signed in
   * with a phone number and has not ordered).
   */
  email: string | null;
  name: string | null;
  surname: string | null;
  phone: string | null;
  savedAddresses: SavedAddress[];
  /** One page of orders, newest first. */
  orders: AccountOrder[];
}
