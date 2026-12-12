import { KonfiqoError } from '../errors';
import { readErrorBody, sdkErrorCode } from '../sdk-error-codes';
import type { TransportErrors } from '../transport';

/**
 * Codes the SDK assigns itself:
 * - `session_expired` — the session cannot be refreshed (refused, or no
 *   tokens): the tokens were cleared, sign in again;
 * - `not_signed_in` — a call that needs a signed-in session, without one;
 * - `http_error` — a non-2xx response without an `error` code;
 * - `invalid_response` — a 2xx response that is not what the API answers;
 * - `network_error` — identity could not be reached;
 * - `timeout` — no response within the timeout;
 * - `aborted` — the caller's `signal` aborted the request.
 */
export type IdentityClientErrorCode =
  | 'session_expired'
  | 'not_signed_in'
  | 'http_error'
  | 'invalid_response'
  | 'network_error'
  | 'timeout'
  | 'aborted';

/**
 * Codes the identity service answers (the `error` field), among them
 * `invalid_code`, `flow_not_found`, `too_many_code_requests`,
 * `invalid_identifier`, `identifier_blocked`, `reverification_required`,
 * `invalid_client`, `invalid_dpop_proof`, `invalid_token`, `invalid_grant`.
 */
export type IdentityApiErrorCode = string;

/**
 * Every failure of a session or `@konfiqo/client/identity` call. Switch on
 * `code`, never on `message`.
 */
export class IdentityError extends KonfiqoError {
  /** The identity `error` code, or one of {@link IdentityClientErrorCode}. */
  readonly code: IdentityClientErrorCode | IdentityApiErrorCode;
  /** HTTP status; `0` when no response arrived. */
  readonly status: number;
  /**
   * The 9-digit pool code: identity's (`error.code`, or `error_code` on
   * OAuth routes), or the SDK's `21` code for the errors it raises itself.
   * Null when the server sent none (an older identity).
   */
  readonly numericCode: number | null;

  constructor(
    code: IdentityClientErrorCode | IdentityApiErrorCode,
    status: number,
    message: string,
    options?: { cause?: unknown; numericCode?: number | null },
  ) {
    super(message, options);
    this.name = 'IdentityError';
    this.code = code;
    this.status = status;
    this.numericCode =
      options?.numericCode !== undefined
        ? options.numericCode
        : sdkErrorCode(code);
  }
}

/** The transport error builders of identity calls. */
export const identityErrors: TransportErrors = {
  aborted: (signal) =>
    new IdentityError('aborted', 0, 'The request was aborted', {
      cause: signal.reason,
    }),
  transport: (cause, timedOut, timeoutMs) =>
    timedOut
      ? new IdentityError('timeout', 0, `No response within ${timeoutMs} ms`)
      : new IdentityError('network_error', 0, 'Identity could not be reached', {
          cause,
        }),
  response: (status, body) => {
    const b = (body ?? {}) as Record<string, unknown>;
    const read = readErrorBody(body);
    const code = read.key ?? 'http_error';
    // `message` on flow routes, `error_description` on OAuth routes.
    const text =
      typeof b.message === 'string'
        ? b.message
        : typeof b.error_description === 'string'
          ? b.error_description
          : `HTTP ${status}`;
    return new IdentityError(code, status, text, {
      numericCode:
        read.key === null ? sdkErrorCode('http_error') : read.numericCode,
    });
  },
  invalidResponse: (status) =>
    new IdentityError('invalid_response', status, 'The response is not JSON'),
};
