import { createTransport, DEFAULT_TIMEOUT_MS } from '../transport';
import type { Session } from '../session/session';
import { WalletError, walletErrors } from './errors';

/** The app gateway, where the wallet routes live. */
export const DEFAULT_GATEWAY_URL = 'https://gateway.konfiqo.com';

/** The store's top-up limits; `null` means no limit. Amounts are minor units. */
export interface WalletLimits {
  topupMinMinor: number | null;
  topupMaxMinor: number | null;
  dailyTopupMaxMinor: number | null;
  maxBalanceMinor: number | null;
  /** Suggested amounts; a free amount within the bounds is also fine. */
  presetAmountsMinor: number[];
}

/**
 * The signed-in customer's wallet (`GET /v1/wallet/me`). A customer without
 * a wallet gets zeros. Money is integer minor units of `currency` (`TRY`).
 */
export interface WalletSummary {
  mainMinor: number;
  bonusMinor: number;
  heldMinor: number;
  /** Main plus bonus, less what is held. */
  availableMinor: number;
  currency: string;
  bonusExpiringSoon: { amountMinor: number; by: string | null };
  limits: WalletLimits;
  /** The label of whoever holds the balance; `null` when not set. */
  issuerName: string | null;
}

/** Parameters of {@link WalletClient.movements}. */
export interface WalletMovementsParams {
  /** Page size, an integer 1 to 50 (default: the server's, 20). */
  limit?: number;
  /** The previous page's `nextCursor`. */
  cursor?: string;
  /** Only movements of this type. */
  type?: string;
  /** Only movements at or after this instant (RFC 3339). */
  from?: string;
  /** Only movements before or at this instant (RFC 3339). */
  to?: string;
}

/** One wallet movement; unknown fields pass through. */
export interface WalletMovement {
  id: string;
  /** What the movement is (for example `topup`); unknown values pass through. */
  type: string;
  amountMinor: number;
  mainMinor: number;
  bonusMinor: number;
  balanceAfterMinor: number;
  receiptNo: string;
  createdAt: string;
}

/** One movement as a receipt (`GET /v1/wallet/me/movements/{id}`). */
export interface WalletMovementDetail extends WalletMovement {
  reference: { kind: string };
  issuerName: string | null;
  tenantName: string | null;
}

/** A page of movements, newest first; `nextCursor` is `null` on the last. */
export interface WalletMovementsPage {
  items: WalletMovement[];
  nextCursor: string | null;
}

/** The buyer data the payment provider needs; the service stores none of it. */
export interface TopupBuyer {
  name: string;
  surname: string;
  /** A Turkish mobile number (`05321234567`, `+90 532 ...`). */
  gsmNumber: string;
  /** A valid TCKN. */
  identityNumber: string;
  email: string;
  address: string;
  city: string;
  /** Default `Turkey`. */
  country?: string;
}

/** Parameters of {@link WalletClient.startTopup}. */
export interface StartTopupParams {
  /** Integer minor units, within the store's limits. */
  amountMinor: number;
  buyer: TopupBuyer;
  /**
   * 1 to 128 visible ASCII characters. The same key with the same body
   * returns the first answer; generated (a UUID) when omitted. Pass your own
   * to retry safely after a lost response.
   */
  idempotencyKey?: string;
}

/** `pending` until the payment is confirmed; unknown values pass through. */
export type TopupState =
  'pending' | 'settled' | 'failed' | 'expired' | (string & {});

/** A started top-up (`POST /v1/wallet/me/topups`). */
export interface TopupStart {
  id: string;
  state: TopupState;
  /** Where the provider returns the customer after paying. */
  returnUrl: string | null;
  /** Where the provider returns the customer after a failed payment. */
  failureReturnUrl: string | null;
  /** `redirect`: open `url`; `embedded`: render `embed`. */
  presentation: 'redirect' | 'embedded' | (string & {});
  url?: string;
  embed?: Record<string, unknown>;
}

/** One top-up (`GET /v1/wallet/me/topups/{id}`). */
export interface Topup {
  id: string;
  amountMinor: number;
  state: TopupState;
  createdAt: string;
  settledAt: string | null;
}

/** Options of {@link createWalletClient}. */
export interface WalletClientOptions {
  /** The signed-in customer's session (`createSession`). */
  session: Session;
  /** The app gateway origin (default {@link DEFAULT_GATEWAY_URL}). */
  baseUrl?: string;
  /** A `fetch` implementation; defaults to the global one (read per call). */
  fetch?: typeof fetch;
  /** Per-request timeout in milliseconds (default `DEFAULT_TIMEOUT_MS`). */
  timeoutMs?: number;
}

/** Per-call options. */
export interface WalletCallOptions {
  /** Aborts the request (`aborted`). */
  signal?: AbortSignal;
}

/** The wallet API of the app gateway for the signed-in customer. */
export interface WalletClient {
  /** The gateway origin, without a trailing slash. */
  readonly baseUrl: string;
  /**
   * Balances and limits. Rejects `wallet_not_enabled` (`190103001`) when the
   * store has no wallet; a customer without one gets zeros.
   */
  me(opts?: WalletCallOptions): Promise<WalletSummary>;
  /**
   * One page of movements, newest first.
   *
   * @throws TypeError when `limit` is not an integer from 1 to 50
   */
  movements(
    params?: WalletMovementsParams,
    opts?: WalletCallOptions,
  ): Promise<WalletMovementsPage>;
  /** One receipt of the customer's own wallet (`movement_not_found`). */
  movement(id: string, opts?: WalletCallOptions): Promise<WalletMovementDetail>;
  /**
   * Starts a card top-up. Sends an `Idempotency-Key`: the given one, or a
   * fresh UUID that this call reuses on its own retry after a token refresh.
   *
   * @throws TypeError when `amountMinor` is not a positive integer
   */
  startTopup(
    params: StartTopupParams,
    opts?: WalletCallOptions,
  ): Promise<TopupStart>;
  /** One top-up of the customer's own wallet (`topup_not_found`). */
  topup(id: string, opts?: WalletCallOptions): Promise<Topup>;
}

/**
 * A random UUID v4. `crypto.randomUUID` where it exists, else built from
 * `crypto.getRandomValues` (React Native with a polyfill has only that).
 */
function uuid(): string {
  const c = globalThis.crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Creates the wallet client of `@konfiqo/client/wallet`.
 *
 * @throws TypeError without a session, or when `timeoutMs` is not a
 * positive number.
 */
export function createWalletClient(options: WalletClientOptions): WalletClient {
  const session = options?.session;
  if (!session) throw new TypeError('createWalletClient: session is required');
  const baseUrl = (options.baseUrl ?? DEFAULT_GATEWAY_URL).replace(/\/+$/, '');
  const { request } = createTransport({
    baseUrl,
    get fetch() {
      return options.fetch;
    },
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    errors: walletErrors,
    auth: session,
  });

  /** A signed-in call: refused locally without tokens. */
  async function call<T>(
    method: 'GET' | 'POST',
    path: () => string,
    body: unknown,
    opts: WalletCallOptions | undefined,
    headers?: Record<string, string>,
  ): Promise<T> {
    if (!(await session.signedIn())) {
      throw new WalletError('not_signed_in', 0, 0, 'No signed-in session');
    }
    return request<T>(method, path, body, opts, headers);
  }

  return {
    baseUrl,

    me(opts) {
      return call<WalletSummary>('GET', () => '/v1/wallet/me', undefined, opts);
    },

    movements(params, opts) {
      const { limit, cursor, type, from, to } = params ?? {};
      if (
        limit !== undefined &&
        !(Number.isInteger(limit) && limit >= 1 && limit <= 50)
      ) {
        return Promise.reject(
          new TypeError('movements: limit must be an integer from 1 to 50'),
        );
      }
      const q = new URLSearchParams();
      if (limit !== undefined) q.set('limit', String(limit));
      if (cursor !== undefined) q.set('cursor', cursor);
      if (type !== undefined) q.set('type', type);
      if (from !== undefined) q.set('from', from);
      if (to !== undefined) q.set('to', to);
      const qs = q.toString();
      return call<WalletMovementsPage>(
        'GET',
        () => `/v1/wallet/me/movements${qs ? `?${qs}` : ''}`,
        undefined,
        opts,
      );
    },

    movement(id, opts) {
      return call<WalletMovementDetail>(
        'GET',
        () => `/v1/wallet/me/movements/${encodeURIComponent(id)}`,
        undefined,
        opts,
      );
    },

    startTopup(params, opts) {
      const { amountMinor, buyer, idempotencyKey } = params;
      if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
        return Promise.reject(
          new TypeError('startTopup: amountMinor must be a positive integer'),
        );
      }
      // One key per call: the transport's retry after a refresh resends it.
      return call<TopupStart>(
        'POST',
        () => '/v1/wallet/me/topups',
        { amountMinor, buyer },
        opts,
        { 'idempotency-key': idempotencyKey ?? uuid() },
      );
    },

    topup(id, opts) {
      return call<Topup>(
        'GET',
        () => `/v1/wallet/me/topups/${encodeURIComponent(id)}`,
        undefined,
        opts,
      );
    },
  };
}
