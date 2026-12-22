import { KonfiqoError } from '../errors';
import { sdkErrorCode } from '../sdk-error-codes';
import type { TransportErrors } from '../transport';

/**
 * Keys the SDK assigns itself (`code` is the SDK's `21` code for these,
 * see `SDK_ERROR_CODES`):
 * - `network_error` — the gateway could not be reached;
 * - `timeout` — no response within the timeout;
 * - `aborted` — the caller's `signal` aborted the request;
 * - `invalid_response` — a 2xx response that is not JSON, or a stories
 *   answer without `items`;
 * - `http_error` — a non-2xx response without the `error` body.
 */
export type ContentClientErrorKey =
  'network_error' | 'timeout' | 'aborted' | 'invalid_response' | 'http_error';

/**
 * An SDK key, or the `key` of the gateway's or the content service's error
 * body. Keys the content service answers: `invalid_query` (400),
 * `content_not_found` (404; the keyed reads resolve `null` instead),
 * `not_found` (404, an unknown route), `method_not_allowed` (405),
 * `preview_invalid` (403) and `preview_unavailable` (502). The gateway answers its own keys, for example
 * `upstream_unavailable` (502, or 503 when content is not set up) when the
 * content service cannot be reached, and `rate_limited` (429).
 */
export type ContentErrorKey = ContentClientErrorKey | (string & {});

/**
 * `content_not_found` (404): no visible record with this key or slug. The
 * keyed reads (`layout`, `post`, `page`, `bannerSlot`) resolve `null` for
 * it rather than rejecting.
 */
export const CONTENT_NOT_FOUND = 240103001;

/**
 * `invalid_query` (400): `locale`, `limit`, `cursor` or `tag` is not valid
 * (for example a cursor from another list).
 */
export const CONTENT_INVALID_QUERY = 240101001;

/**
 * `preview_invalid` (403): the `x-konfiqo-preview` token is expired, revoked
 * or unknown. The client clears its preview token when it sees this (see
 * `ContentClient.setPreviewToken`).
 */
export const CONTENT_PREVIEW_INVALID = 240302001;

/**
 * `preview_unavailable` (502): a preview read with a valid token could not
 * read the store live in time. The preview stays; try again.
 */
export const CONTENT_PREVIEW_UNAVAILABLE = 240305001;

/**
 * Marks every {@link ContentError}. A global (`Symbol.for`) symbol, so an
 * error thrown by one installed copy of the SDK is recognised by another
 * (e.g. the React package resolving its own copy, or an ESM/CJS split under
 * Metro), where `instanceof` fails.
 */
const ERROR_BRAND = Symbol.for('@konfiqo/client/content-error');

/**
 * A failure of a `@konfiqo/client/content` call that the content client
 * raised. Switch on `code` (the 9-digit wire code) or `key`, never on
 * `message`. Signed-in calls can also reject with an `IdentityError` from the
 * session: identity's `network_error` / `timeout` during a token refresh. A
 * refused refresh (`session_expired`) is not surfaced: the read is sent again
 * as a guest.
 */
export class ContentError extends KonfiqoError {
  readonly key: ContentErrorKey;
  /**
   * The 9-digit pool code: the service's from the body, or the SDK's `21`
   * code for SDK-side failures and bodiless errors (`0` only for a key the
   * SDK has no code for).
   */
  readonly code: number;
  /** HTTP status; `0` when no response arrived. */
  readonly status: number;

  constructor(
    key: ContentErrorKey,
    status: number,
    code: number,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'ContentError';
    this.key = key;
    this.status = status;
    // The one place the SDK-side default lives: a `0` code takes the SDK's.
    this.code = code !== 0 ? code : (sdkErrorCode(key) ?? 0);
    Object.defineProperty(this, ERROR_BRAND, { value: true });
  }
}

/**
 * Whether `e` is a {@link ContentError}. Also true for an error from another
 * copy of this SDK (checked by a global brand, not only `instanceof`).
 */
export function isContentError(e: unknown): e is ContentError {
  return (
    e instanceof ContentError ||
    (typeof e === 'object' &&
      e !== null &&
      (e as Record<symbol, unknown>)[ERROR_BRAND] === true)
  );
}

/** The transport error builders of content calls. */
export const contentErrors: TransportErrors = {
  aborted: (signal) =>
    new ContentError('aborted', 0, 0, 'The request was aborted', {
      cause: signal.reason,
    }),
  transport: (cause, timedOut, timeoutMs) =>
    timedOut
      ? new ContentError('timeout', 0, 0, `No response within ${timeoutMs} ms`)
      : new ContentError(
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
        return new ContentError(key, status, code, `HTTP ${status}`);
      }
    }
    return new ContentError('http_error', status, 0, `HTTP ${status}`);
  },
  invalidResponse: (status) =>
    new ContentError('invalid_response', status, 0, 'The response is not JSON'),
};
