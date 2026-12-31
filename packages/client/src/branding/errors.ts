import { KonfiqoError } from '../errors';
import { sdkErrorCode } from '../sdk-error-codes';
import type { TransportErrors } from '../transport';

/**
 * Keys the SDK assigns itself (`code` is the SDK's `21` code for these,
 * see `SDK_ERROR_CODES`): `network_error`, `timeout`, `aborted`,
 * `invalid_response` (a 2xx answer that is not a branding) and `http_error`
 * (a non-2xx answer without the `error` body).
 */
export type BrandingClientErrorKey =
  'network_error' | 'timeout' | 'aborted' | 'invalid_response' | 'http_error';

/**
 * An SDK key, or the `key` of the gateway's error body: `unauthorized` (401,
 * an unknown client id), `upstream_unavailable` (503, the business's branding
 * is not known yet) or `rate_limited` (429).
 */
export type BrandingErrorKey = BrandingClientErrorKey | (string & {});

/** Marks every {@link BrandingError}, also across copies of the SDK. */
const ERROR_BRAND = Symbol.for('@konfiqo/client/branding-error');

/**
 * A failure of a `@konfiqo/client/branding` call. Switch on `code` or `key`,
 * never on `message`. An app keeps the look it has.
 */
export class BrandingError extends KonfiqoError {
  readonly key: BrandingErrorKey;
  /** The gateway's 9-digit code, or the SDK's `21` code. */
  readonly code: number;
  /** HTTP status; `0` when no response arrived. */
  readonly status: number;

  constructor(
    key: BrandingErrorKey,
    status: number,
    code: number,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'BrandingError';
    this.key = key;
    this.status = status;
    this.code = code !== 0 ? code : (sdkErrorCode(key) ?? 0);
    Object.defineProperty(this, ERROR_BRAND, { value: true });
  }
}

/** Whether `e` is a {@link BrandingError}, also of another copy of this SDK. */
export function isBrandingError(e: unknown): e is BrandingError {
  return (
    e instanceof BrandingError ||
    (typeof e === 'object' &&
      e !== null &&
      (e as Record<symbol, unknown>)[ERROR_BRAND] === true)
  );
}

/** The transport error builders of branding calls. */
export const brandingErrors: TransportErrors = {
  aborted: (signal) =>
    new BrandingError('aborted', 0, 0, 'The request was aborted', {
      cause: signal.reason,
    }),
  transport: (cause, timedOut, timeoutMs) =>
    timedOut
      ? new BrandingError('timeout', 0, 0, `No response within ${timeoutMs} ms`)
      : new BrandingError(
          'network_error',
          0,
          0,
          'The gateway could not be reached',
          { cause },
        ),
  response: (status, body) => {
    const e = (body as { error?: unknown } | undefined)?.error;
    if (e && typeof e === 'object') {
      const { code, key } = e as { code?: unknown; key?: unknown };
      if (typeof code === 'number' && typeof key === 'string') {
        return new BrandingError(key, status, code, `HTTP ${status}`);
      }
    }
    return new BrandingError('http_error', status, 0, `HTTP ${status}`);
  },
  invalidResponse: (status) =>
    new BrandingError(
      'invalid_response',
      status,
      0,
      'The response is not a branding',
    ),
};
