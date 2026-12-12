import { KonfiqoError } from '../errors';
import { readErrorBody, sdkErrorCode } from '../sdk-error-codes';
import type {
  AppliedCampaign,
  CartLine,
  CouponReason,
  GiftCardReason,
  GiftCardShare,
  PendingCampaign,
  ReturnBlock,
  ShippingOption,
} from './models';
import {
  normalizeCampaigns,
  normalizeCartLine,
  normalizeGiftCard,
  normalizeGiftCardReason,
  normalizePending,
  normalizeReason,
} from './normalize';

/** `checkout_incomplete`: what the cart still lacks. */
export type CheckoutMissing =
  | 'lines'
  | 'customer'
  | 'identityNumber'
  /** A company invoice without a (valid) tax number. */
  | 'invoice.taxNumber'
  | 'shippingAddress'
  | 'shippingOption';

/**
 * `invalid_buyer_details`: the buyer detail the payment provider refused.
 * Address fields come as `shippingAddress.<field>` / `billingAddress.<field>`.
 */
export type BuyerDetailField =
  | 'name'
  | 'surname'
  | 'email'
  | 'phone'
  | 'identityNumber'
  /** A company invoice: the payment provider refused its VKN. */
  | 'invoice.taxNumber'
  /** A company invoice on a store that no longer takes one. */
  | 'invoice'
  | `shippingAddress.${string}`
  | `billingAddress.${string}`;

/** One validation problem of an `invalid_request`. */
export interface ValidationIssue {
  /**
   * Dotted path of the field (`phone`, `shipping.city`, …). For the invoice
   * choice: `invoice.taxNumber`, `invoice.title`, `invoice.taxOffice`, and
   * `invoice` when the store takes no company invoice
   * (`Store.companyInvoice` false); `identityNumber` is also reported for a
   * failed TCKN checksum.
   */
  path: string;
  /** What is wrong with it (never echoes the submitted value). */
  message: string;
}

/**
 * The extras each error code carries (`StorefrontError.details`). Codes
 * not listed here carry no details (`undefined`).
 */
export interface StorefrontErrorDetailsMap {
  /** Prices or shipping changed: show the new totals, then check out again. */
  cart_changed: {
    lines: CartLine[];
    subtotalMinor: number;
    /** Goods discount, minor units (0 when absent). */
    discountMinor: number;
    shippingMinor: number;
    /** Shipping discount, minor units (0 when absent). */
    shippingDiscountMinor: number;
    /** KDV added on net prices, minor units (0 when absent). */
    taxMinor: number;
    /** Whether the prices include KDV (`true` when absent). */
    pricesIncludeTax: boolean;
    totalMinor: number;
    shippingOptions: ShippingOption[];
    /** Campaigns that discount the cart now (`[]` when absent). */
    appliedCampaigns: AppliedCampaign[];
    /** Campaigns waiting for the buyer's details (`[]` when absent). */
    pendingCampaigns: PendingCampaign[];
    /** Why the entered code does not apply now, or null. */
    codeReason: CouponReason | null;
    /** The gift card's share of the total, minor units (0 when absent). */
    giftCardMinor: number;
    /** `totalMinor - giftCardMinor` (`totalMinor` when absent). */
    amountDueMinor: number;
    /** Every gift card on the cart with the share it pays now (`[]` when absent). */
    giftCards: GiftCardShare[];
    /** Why the first gift card that no longer pays does not, or null. */
    giftCardReason: GiftCardReason | null;
  };
  /**
   * `carts.applyCode` refused the code (422): `unknown` (no active campaign
   * has it) or `used_up` (a single-use code already taken, or its limit
   * reached). Let the buyer try another code.
   */
  coupon_invalid: { reason: 'unknown' | 'used_up' };
  /**
   * `carts.applyGiftCard` refused the code (422): `unknown`, `expired`,
   * `empty` (balance 0), `inactive` or `too_many` (the cart holds 5 cards
   * already). Let the buyer try another code.
   */
  gift_card_invalid: { reason: GiftCardReason };
  /**
   * A personalization text is refused (400, no details) or, at checkout
   * (409), a line's stored text no longer satisfies the product's rule:
   * `lineIds` are those lines. Remove the line and add it again with a
   * valid text.
   */
  invalid_personalization: { lineIds?: string[] };
  /** These variants cannot be bought (no longer sold, or not enough units). */
  out_of_stock: { variantIds: string[] };
  /** Collect what is missing, then check out again. */
  checkout_incomplete: { missing: CheckoutMissing[] };
  /** `carts.agreements` on a cart that lacks these parts: collect them first. */
  cart_incomplete: { missing: CheckoutMissing[] };
  /** Let the buyer fix `field`, then check out again. */
  invalid_buyer_details: { field: BuyerDetailField };
  /** Only `available` units can be added. */
  insufficient_stock: { available: number };
  /** The request body or query failed validation. */
  invalid_request: { issues: ValidationIssue[] };
  /** The cart can no longer change: start a new cart. */
  cart_read_only: { status: 'ordered' | 'expired' };
  /** Throttled. `retryAfter` = seconds to wait, when the response said so. */
  rate_limited: { retryAfter?: number };
  /** No response within `timeoutMs`. */
  timeout: { timeoutMs: number };
  /**
   * No return can be opened or cancelled now (409). `reason` says why when
   * the order does not take a return; it is absent when a cancel is refused
   * because the return is no longer open.
   */
  return_not_allowed: { reason?: ReturnBlock };
  /** The server answered an error code this SDK version does not know. */
  unknown_error: { error: string | null };
}

/** Error codes of the Storefront API (the `error` field of an error response). */
export type StorefrontApiErrorCode =
  | 'store_not_found'
  | 'origin_not_allowed'
  | 'invalid_request'
  | 'invalid_buyer_ip'
  | 'catalog_unavailable'
  | 'product_not_found'
  | 'content_not_found'
  | 'blog_post_not_found'
  | 'cart_not_found'
  | 'variant_not_found'
  | 'line_not_found'
  | 'insufficient_stock'
  | 'quantity_out_of_range'
  | 'too_many_lines'
  | 'invalid_shipping_option'
  | 'cart_read_only'
  | 'checkout_in_progress'
  | 'checkout_incomplete'
  // 409: the store has not confirmed its legal texts yet (no orders).
  | 'legal_not_confirmed'
  // 409: the cart or a legal text changed since `carts.agreements`: load them again.
  | 'agreements_changed'
  // 409: the cart lacks lines, customer or address, so there is nothing to agree to.
  | 'cart_incomplete'
  | 'cart_changed'
  // 422: the entered coupon code does not apply (`details.reason`: unknown or used_up).
  | 'coupon_invalid'
  // 422: the entered gift card cannot be used (`details.reason`: unknown, expired, empty or inactive).
  | 'gift_card_invalid'
  | 'invalid_personalization'
  | 'out_of_stock'
  | 'amount_out_of_range'
  | 'nothing_to_pay'
  | 'invalid_buyer_details'
  | 'payment_unavailable'
  | 'checkout_unavailable'
  | 'order_not_found'
  | 'order_unavailable'
  | 'media_not_found'
  | 'media_unavailable'
  | 'challenge_required'
  | 'challenge_failed'
  | 'challenge_unavailable'
  | 'too_many_open_orders'
  // 429: the buyer has too many orders in a short time (mobile checkouts).
  | 'too_many_orders'
  | 'not_signed_in'
  | 'profile_required'
  | 'invalid_recovery_token'
  | 'cart_not_recoverable'
  // 400: a return line is not of this order, repeats, or asks for more units than are left.
  | 'invalid_return'
  // 409: the order takes no return now, or the return can no longer be cancelled.
  | 'return_not_allowed'
  // 404: the return is not of this order.
  | 'return_not_found'
  | 'unavailable';

/**
 * Codes the SDK assigns itself:
 * - `rate_limited` — HTTP 429 without a known `error` code (the throttler);
 * - `unauthorized` — HTTP 401 without a code (a wrong `trustedStorefrontKey`);
 * - `http_error` — any other non-2xx response without an `error` code;
 * - `unknown_error` — an `error` code this SDK version does not know (in `details.error`);
 * - `invalid_response` — a 2xx response that is not JSON;
 * - `network_error` — no readable response: the API was unreachable (DNS,
 *   TLS, offline), or, in a browser, the origin is allowed by no store;
 * - `timeout` — no response within `timeoutMs`;
 * - `aborted` — the caller's `signal` aborted the request.
 */
export type StorefrontClientErrorCode =
  | 'rate_limited'
  | 'unauthorized'
  | 'http_error'
  | 'unknown_error'
  | 'invalid_response'
  | 'network_error'
  | 'timeout'
  | 'aborted';

/** Every code a {@link StorefrontError} can have. */
export type StorefrontErrorCode =
  StorefrontApiErrorCode | StorefrontClientErrorCode;

/** The `details` type of an error code (`undefined` for codes without extras). */
export type StorefrontErrorDetails<C extends StorefrontErrorCode> =
  C extends keyof StorefrontErrorDetailsMap
    ? StorefrontErrorDetailsMap[C]
    : undefined;

const API_CODES: ReadonlySet<string> = new Set<StorefrontApiErrorCode>([
  'store_not_found',
  'origin_not_allowed',
  'invalid_request',
  'invalid_buyer_ip',
  'catalog_unavailable',
  'product_not_found',
  'content_not_found',
  'blog_post_not_found',
  'cart_not_found',
  'variant_not_found',
  'line_not_found',
  'insufficient_stock',
  'quantity_out_of_range',
  'too_many_lines',
  'invalid_shipping_option',
  'cart_read_only',
  'checkout_in_progress',
  'checkout_incomplete',
  'legal_not_confirmed',
  'agreements_changed',
  'cart_incomplete',
  'cart_changed',
  'coupon_invalid',
  'gift_card_invalid',
  'invalid_personalization',
  'out_of_stock',
  'amount_out_of_range',
  'nothing_to_pay',
  'invalid_buyer_details',
  'payment_unavailable',
  'checkout_unavailable',
  'order_not_found',
  'order_unavailable',
  'media_not_found',
  'media_unavailable',
  'challenge_required',
  'challenge_failed',
  'challenge_unavailable',
  'too_many_open_orders',
  'too_many_orders',
  'not_signed_in',
  'profile_required',
  'invalid_recovery_token',
  'cart_not_recoverable',
  'invalid_return',
  'return_not_allowed',
  'return_not_found',
  'unavailable',
]);

/**
 * Marks every {@link StorefrontError}. A global (`Symbol.for`) symbol, so
 * an error thrown by one installed copy of the SDK is recognised by another
 * (e.g. the React package resolving its own copy), where `instanceof` fails.
 */
const ERROR_BRAND = Symbol.for('@konfiqo/storefront-sdk/error');

/**
 * Every failure of a client call: an API error response, a throttle, a
 * timeout or a transport failure. Switch on `code`, never on `message`.
 *
 * To get `details` typed per code, narrow with {@link isStorefrontError}
 * (which yields the {@link AnyStorefrontError} union) and `switch (e.code)`,
 * or test one code with `e.is('cart_changed')`.
 */
export class StorefrontError<
  C extends StorefrontErrorCode = StorefrontErrorCode,
> extends KonfiqoError {
  /** The API error `key` (the string form), or one of the SDK's own codes. */
  readonly code: C;
  /**
   * The 9-digit pool code: the server's (`error.code`), or the SDK's `21`
   * code for the errors it raises itself. Null when the server sent none
   * (an older API) or sent a key this SDK maps to `http_error`. Show
   * messages by this number.
   */
  readonly numericCode: number | null;
  /** HTTP status; `0` when no response arrived (`network_error`, `timeout`). */
  readonly status: number;
  /** The code's extras (see {@link StorefrontErrorDetailsMap}). */
  readonly details: StorefrontErrorDetails<C>;

  /**
   * @param code - the error code
   * @param status - the HTTP status (`0` without a response)
   * @param message - a human-readable description (not for display logic)
   * @param details - the code's extras
   * @param options - `cause`: the underlying error, if any;
   *   `numericCode`: the pool code (defaults to the SDK's own code for
   *   `code`, or null)
   */
  constructor(
    code: C,
    status: number,
    message: string,
    details: StorefrontErrorDetails<C>,
    options?: { cause?: unknown; numericCode?: number | null },
  ) {
    super(message, options);
    this.name = 'StorefrontError';
    this.code = code;
    this.numericCode =
      options?.numericCode !== undefined
        ? options.numericCode
        : sdkErrorCode(code);
    this.status = status;
    this.details = details;
    Object.defineProperty(this, ERROR_BRAND, { value: true });
  }

  /** Whether this error has `code`; narrows `details` to that code's extras. */
  is<K extends StorefrontErrorCode>(code: K): this is StorefrontError<K> {
    return (this.code as StorefrontErrorCode) === code;
  }
}

/**
 * The union of {@link StorefrontError} by code: after narrowing `code`
 * (e.g. in a `switch`), `details` has that code's type.
 */
export type AnyStorefrontError = {
  [C in StorefrontErrorCode]: StorefrontError<C>;
}[StorefrontErrorCode];

/**
 * Whether `e` is a {@link StorefrontError}, as the code-discriminated union.
 * Also true for an error from another copy of this SDK (checked by a global
 * brand, not only `instanceof`).
 */
export function isStorefrontError(e: unknown): e is AnyStorefrontError {
  return (
    e instanceof StorefrontError ||
    (typeof e === 'object' &&
      e !== null &&
      (e as Record<symbol, unknown>)[ERROR_BRAND] === true)
  );
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Seconds from a `Retry-After` value (delta-seconds or an HTTP date). */
function parseRetryAfter(value: string | null): number | undefined {
  if (value === null) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const at = Date.parse(trimmed);
  if (Number.isNaN(at)) return undefined;
  return Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

/**
 * Builds the error for a non-2xx response from its status, body (parsed
 * JSON, or undefined) and headers. Internal.
 */
export function errorFromResponse(
  status: number,
  body: unknown,
  headers: Headers,
): AnyStorefrontError {
  const b = isObject(body) ? body : {};
  const message =
    typeof b.message === 'string' && b.message !== ''
      ? b.message
      : `Storefront API request failed (HTTP ${status})`;

  const { key: error, numericCode } = readErrorBody(body);
  // A 429 with a known code (`too_many_open_orders`) is that code; the
  // throttler's 429 carries none.
  if (status === 429 && (error === null || !API_CODES.has(error))) {
    // The throttler names its header per limit (`Retry-After`,
    // `Retry-After-ip`); when both come, the longer wait is the real one.
    const waits = [
      parseRetryAfter(headers.get('retry-after')),
      parseRetryAfter(headers.get('retry-after-ip')),
    ].filter((w): w is number => w !== undefined);
    const retryAfter = waits.length > 0 ? Math.max(...waits) : undefined;
    return new StorefrontError(
      'rate_limited',
      status,
      message,
      retryAfter === undefined ? {} : { retryAfter },
      { numericCode },
    );
  }

  if (error === null) {
    if (status === 401)
      return new StorefrontError('unauthorized', status, message, undefined);
    return new StorefrontError('http_error', status, message, undefined);
  }
  if (GENERIC_KEYS.has(error)) {
    // The API's status-level answers (`unauthorized`, `not_found`, …): the
    // SDK's own `unauthorized` / `http_error`, keeping the server's number.
    return new StorefrontError(
      error === 'unauthorized' ? 'unauthorized' : 'http_error',
      status,
      message,
      undefined,
      { numericCode },
    );
  }
  if (!API_CODES.has(error)) {
    return new StorefrontError(
      'unknown_error',
      status,
      message,
      { error },
      { numericCode },
    );
  }
  const code = error as StorefrontApiErrorCode;
  return apiError(code, status, message, b, numericCode);
}

/** Keys the API answers by status when a route has no key of its own. */
const GENERIC_KEYS: ReadonlySet<string> = new Set([
  'unauthorized',
  'forbidden',
  'not_found',
  'service_unavailable',
  'internal_error',
  'too_many_failures',
]);

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const n = (v: unknown): number => (typeof v === 'number' ? v : 0);

function apiError(
  code: StorefrontApiErrorCode,
  status: number,
  message: string,
  b: Record<string, unknown>,
  numericCode: number | null,
): AnyStorefrontError {
  const make = ((
    c: StorefrontApiErrorCode,
    st: number,
    m: string,
    d: unknown,
  ) =>
    new StorefrontError(c, st, m, d as undefined, {
      numericCode,
    })) as (
    c: StorefrontApiErrorCode,
    st: number,
    m: string,
    d: unknown,
  ) => AnyStorefrontError;
  switch (code) {
    case 'cart_changed':
      return make(code, status, message, {
        lines: arr<Record<string, unknown>>(b.lines).map(normalizeCartLine),
        subtotalMinor: n(b.subtotalMinor),
        discountMinor: n(b.discountMinor),
        shippingMinor: n(b.shippingMinor),
        shippingDiscountMinor: n(b.shippingDiscountMinor),
        taxMinor: n(b.taxMinor),
        pricesIncludeTax: b.pricesIncludeTax !== false,
        totalMinor: n(b.totalMinor),
        shippingOptions: arr<ShippingOption>(b.shippingOptions),
        appliedCampaigns: normalizeCampaigns(b.appliedCampaigns),
        pendingCampaigns: normalizePending(b.pendingCampaigns),
        codeReason: normalizeReason(b.codeReason),
        giftCardMinor: n(b.giftCardMinor),
        amountDueMinor:
          typeof b.amountDueMinor === 'number'
            ? b.amountDueMinor
            : n(b.totalMinor),
        giftCards: normalizeGiftCard(b, n(b.totalMinor)).giftCards,
        giftCardReason: normalizeGiftCardReason(b.giftCardReason),
      });
    case 'coupon_invalid':
      return make(code, status, message, {
        reason: b.reason === 'used_up' ? 'used_up' : 'unknown',
      });
    case 'gift_card_invalid':
      return make(code, status, message, {
        reason: normalizeGiftCardReason(b.reason) ?? 'unknown',
      });
    case 'invalid_personalization':
      return make(
        code,
        status,
        message,
        Array.isArray(b.lineIds) ? { lineIds: arr<string>(b.lineIds) } : {},
      );
    case 'out_of_stock':
      return make(code, status, message, {
        variantIds: arr<string>(b.variantIds),
      });
    case 'cart_incomplete':
    case 'checkout_incomplete':
      return make(code, status, message, {
        missing: arr<CheckoutMissing>(b.missing),
      });
    case 'invalid_buyer_details':
      return make(code, status, message, {
        field: String(b.field ?? '') as BuyerDetailField,
      });
    case 'insufficient_stock':
      return make(code, status, message, {
        available: n(b.available),
      });
    case 'invalid_request':
      return make(code, status, message, {
        issues: arr<ValidationIssue>(b.issues),
      });
    case 'cart_read_only':
      return make(code, status, message, {
        status: b.status === 'ordered' ? 'ordered' : 'expired',
      });
    case 'return_not_allowed':
      return make(
        code,
        status,
        message,
        typeof b.reason === 'string' ? { reason: b.reason as ReturnBlock } : {},
      );
    default:
      return make(code, status, message, undefined);
  }
}
