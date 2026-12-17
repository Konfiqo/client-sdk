import { KonfiqoError } from '../errors';
import { sdkErrorCode } from '../sdk-error-codes';
import type { TransportErrors } from '../transport';

/**
 * Keys the SDK assigns itself (`code` is the SDK's `21` code for these,
 * see `SDK_ERROR_CODES`):
 * - `network_error` — the gateway could not be reached;
 * - `timeout` — no response within the timeout;
 * - `aborted` — the caller's `signal` aborted the request;
 * - `invalid_response` — a 2xx response that is not JSON;
 * - `not_signed_in` — the session has no tokens (nothing was sent);
 * - `http_error` — a non-2xx response without the `error` body.
 */
export type WalletClientErrorKey =
  | 'network_error'
  | 'timeout'
  | 'aborted'
  | 'invalid_response'
  | 'not_signed_in'
  | 'http_error';

/** An SDK key, or the `key` of the gateway's or the wallet service's error body. */
export type WalletErrorKey = WalletClientErrorKey | (string & {});

/**
 * `wallet_not_enabled` from the wallet service: the wallet is switched off
 * (or not set up) for this store.
 */
export const WALLET_NOT_ENABLED = 190103001;

/**
 * Marks every {@link WalletError}. A global (`Symbol.for`) symbol, so an
 * error thrown by one installed copy of the SDK is recognised by another
 * (e.g. the React package resolving its own copy, or an ESM/CJS split under
 * Metro), where `instanceof` fails.
 */
const ERROR_BRAND = Symbol.for('@konfiqo/client/wallet-error');

/**
 * A failure of a `@konfiqo/client/wallet` call that the wallet client
 * raised. Switch on `code` (the 9-digit wire code) or `key`, never on
 * `message`. Calls can also reject with an `IdentityError` from the session:
 * `session_expired` when a needed token refresh is refused (sign in again),
 * or identity's `network_error` / `timeout` during that refresh.
 */
export class WalletError extends KonfiqoError {
  readonly key: WalletErrorKey;
  /**
   * The 9-digit pool code: the service's from the body, or the SDK's `21`
   * code for SDK-side failures and bodiless errors (`0` only for a key the
   * SDK has no code for).
   */
  readonly code: number;
  /** HTTP status; `0` when no response arrived. */
  readonly status: number;

  constructor(
    key: WalletErrorKey,
    status: number,
    code: number,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'WalletError';
    this.key = key;
    this.status = status;
    // The one place the SDK-side default lives: a `0` code takes the SDK's.
    this.code = code !== 0 ? code : (sdkErrorCode(key) ?? 0);
    Object.defineProperty(this, ERROR_BRAND, { value: true });
  }
}

/**
 * Whether `e` is a {@link WalletError}. Also true for an error from another
 * copy of this SDK (checked by a global brand, not only `instanceof`).
 */
export function isWalletError(e: unknown): e is WalletError {
  return (
    e instanceof WalletError ||
    (typeof e === 'object' &&
      e !== null &&
      (e as Record<symbol, unknown>)[ERROR_BRAND] === true)
  );
}

/** The transport error builders of wallet calls. */
export const walletErrors: TransportErrors = {
  aborted: (signal) =>
    new WalletError('aborted', 0, 0, 'The request was aborted', {
      cause: signal.reason,
    }),
  transport: (cause, timedOut, timeoutMs) =>
    timedOut
      ? new WalletError('timeout', 0, 0, `No response within ${timeoutMs} ms`)
      : new WalletError(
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
        return new WalletError(key, status, code, `HTTP ${status}`);
      }
    }
    return new WalletError('http_error', status, 0, `HTTP ${status}`);
  },
  invalidResponse: (status) =>
    new WalletError('invalid_response', status, 0, 'The response is not JSON'),
};
