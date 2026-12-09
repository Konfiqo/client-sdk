import { KonfiqoError } from '../errors';
import type { TransportErrors } from '../transport';

/**
 * Keys the SDK assigns itself (`code` is `0` for these):
 * - `network_error` — the gateway could not be reached;
 * - `timeout` — no response within the timeout;
 * - `aborted` — the caller's `signal` aborted the request;
 * - `invalid_response` — a 2xx response that is not JSON;
 * - `not_signed_in` — the session has no tokens (nothing was sent);
 * - `http_error` — a non-2xx response without the `error` body.
 */
export type LoyaltyClientErrorKey =
  | 'network_error'
  | 'timeout'
  | 'aborted'
  | 'invalid_response'
  | 'not_signed_in'
  | 'http_error';

/** An SDK key, or the `key` of the gateway's or loyalty's error body. */
export type LoyaltyErrorKey = LoyaltyClientErrorKey | (string & {});

/** `not_found` from loyalty: the customer has no loyalty account. */
export const LOYALTY_NOT_FOUND = 120103001;

/**
 * Every failure of a `@konfiqo/client/loyalty` call. Switch on `code` (the
 * 9-digit wire code) or `key`, never on `message`.
 */
export class LoyaltyError extends KonfiqoError {
  readonly key: LoyaltyErrorKey;
  /** The 9-digit wire code; `0` for SDK-side failures and bodiless errors. */
  readonly code: number;
  /** HTTP status; `0` when no response arrived. */
  readonly status: number;

  constructor(
    key: LoyaltyErrorKey,
    status: number,
    code: number,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'LoyaltyError';
    this.key = key;
    this.status = status;
    this.code = code;
  }
}

/** Whether `e` is a {@link LoyaltyError}. */
export function isLoyaltyError(e: unknown): e is LoyaltyError {
  return e instanceof LoyaltyError;
}

/** The transport error builders of loyalty calls. */
export const loyaltyErrors: TransportErrors = {
  aborted: (signal) =>
    new LoyaltyError('aborted', 0, 0, 'The request was aborted', {
      cause: signal.reason,
    }),
  transport: (cause, timedOut, timeoutMs) =>
    timedOut
      ? new LoyaltyError('timeout', 0, 0, `No response within ${timeoutMs} ms`)
      : new LoyaltyError(
          'network_error',
          0,
          0,
          'The gateway could not be reached',
          {
            cause,
          },
        ),
  response: (status, body) => {
    const e = (body as { error?: unknown } | undefined)?.error;
    if (e && typeof e === 'object') {
      const { code, key } = e as { code?: unknown; key?: unknown };
      if (typeof code === 'number' && typeof key === 'string') {
        return new LoyaltyError(key, status, code, `HTTP ${status}`);
      }
    }
    return new LoyaltyError('http_error', status, 0, `HTTP ${status}`);
  },
  invalidResponse: (status) =>
    new LoyaltyError('invalid_response', status, 0, 'The response is not JSON'),
};
