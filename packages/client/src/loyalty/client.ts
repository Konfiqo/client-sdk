import { createTransport, DEFAULT_TIMEOUT_MS } from '../transport';
import type { Session } from '../session/session';
import {
  LOYALTY_NOT_FOUND,
  LoyaltyError,
  isLoyaltyError,
  loyaltyErrors,
} from './errors';

/** The app gateway, where the loyalty routes live. */
export const DEFAULT_GATEWAY_URL = 'https://gateway.konfiqo.com';

/**
 * The signed-in customer's loyalty summary (`GET /v1/loyalty/me`). A
 * customer without a loyalty account gets zeros and `tier: null`.
 */
export interface LoyaltySummary {
  balance: number;
  pending: number;
  /** Points expiring within 30 days, and the latest such expiry (RFC 3339). */
  expiringSoon: { points: number; by: string | null };
  /** The current tier; `null` without an account or tier. */
  tier: { name: string; label: string | null } | null;
  nextTier: { name: string; pointsToGo: number } | null;
  program: { currency: string | null } | null;
}

/** Parameters of {@link LoyaltyClient.movements}. */
export interface LoyaltyMovementsParams {
  /** Page size, an integer 1 to 50 (default: the server's). */
  limit?: number;
  /** The previous page's `nextCursor`. */
  cursor?: string;
}

/** What a movement is; unknown values pass through. */
export type LoyaltyMovementType =
  | 'earn'
  | 'release'
  | 'reverse'
  | 'expire'
  | 'adjust'
  | 'convert'
  | (string & {});

/** One point movement. */
export interface LoyaltyMovement {
  type: LoyaltyMovementType;
  points: number;
  occurredAt: string;
  availableAt?: string;
  expiresAt?: string;
  orderId?: string;
}

/** A page of movements, newest first; `nextCursor` is `null` on the last. */
export interface LoyaltyMovementsPage {
  items: LoyaltyMovement[];
  nextCursor: string | null;
}

/** Options of {@link createLoyaltyClient}. */
export interface LoyaltyClientOptions {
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
export interface LoyaltyCallOptions {
  /** Aborts the request (`aborted`). */
  signal?: AbortSignal;
}

/** The loyalty API of the app gateway for the signed-in customer. */
export interface LoyaltyClient {
  /** The gateway origin, without a trailing slash. */
  readonly baseUrl: string;
  /**
   * The summary, or `null` when loyalty is not set up for this store
   * (`120103001`). A customer without a loyalty account gets a summary with
   * zeros and `tier: null`, not `null`.
   */
  me(opts?: LoyaltyCallOptions): Promise<LoyaltySummary | null>;
  /**
   * One page of movements. `limit` is an integer 1 to 50; `cursor` is the
   * previous page's `nextCursor`.
   *
   * @throws TypeError when `limit` is not an integer from 1 to 50
   */
  movements(
    params?: LoyaltyMovementsParams,
    opts?: LoyaltyCallOptions,
  ): Promise<LoyaltyMovementsPage>;
}

/**
 * Creates the loyalty client of `@konfiqo/client/loyalty`.
 *
 * @throws TypeError without a session, or when `timeoutMs` is not a
 * positive number.
 */
export function createLoyaltyClient(
  options: LoyaltyClientOptions,
): LoyaltyClient {
  const session = options?.session;
  if (!session) throw new TypeError('createLoyaltyClient: session is required');
  const baseUrl = (options.baseUrl ?? DEFAULT_GATEWAY_URL).replace(/\/+$/, '');
  const { request } = createTransport({
    baseUrl,
    get fetch() {
      return options.fetch;
    },
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    errors: loyaltyErrors,
    auth: session,
  });

  /** A signed-in call: refused locally without tokens. */
  async function get<T>(
    path: () => string,
    opts?: LoyaltyCallOptions,
  ): Promise<T> {
    if (!(await session.signedIn())) {
      throw new LoyaltyError('not_signed_in', 0, 0, 'No signed-in session');
    }
    return request<T>('GET', path, undefined, opts);
  }

  return {
    baseUrl,

    async me(opts) {
      try {
        return await get<LoyaltySummary>(() => '/v1/loyalty/me', opts);
      } catch (e) {
        if (isLoyaltyError(e) && e.code === LOYALTY_NOT_FOUND) return null;
        throw e;
      }
    },

    movements(params, opts) {
      const { limit, cursor } = params ?? {};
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
      const qs = q.toString();
      return get<LoyaltyMovementsPage>(
        () => `/v1/loyalty/me/movements${qs ? `?${qs}` : ''}`,
        opts,
      );
    },
  };
}
