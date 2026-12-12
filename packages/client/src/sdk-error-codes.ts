/**
 * Pool codes (`21 01 TT NNN`) of the errors the SDK raises itself, with no
 * server answer to read a code from. Source of truth: the "21 client SDK and
 * apps" section of the error code catalog. The keys are the SDK's own `code`
 * strings (`StorefrontError.code`, `IdentityError.code`). A code never
 * changes meaning and is never reused; new codes are appended.
 */
export const SDK_ERROR_CODES = Object.freeze({
  invalid_request: 210101001,
  checkout_incomplete: 210101002,
  aborted: 210101003,
  unauthorized: 210102001,
  not_signed_in: 210102002,
  session_expired: 210102003,
  network_error: 210105001,
  invalid_response: 210105002,
  http_error: 210105003,
  unknown_error: 210105004,
  rate_limited: 210106001,
  timeout: 210107001,
} as const);

/** A key of {@link SDK_ERROR_CODES}. */
export type SdkErrorKey = keyof typeof SDK_ERROR_CODES;

/** The pool code of an SDK-own error key, or null for any other key. */
export function sdkErrorCode(key: string): number | null {
  return Object.prototype.hasOwnProperty.call(SDK_ERROR_CODES, key)
    ? SDK_ERROR_CODES[key as SdkErrorKey]
    : null;
}

/**
 * Reads an error response body: `{ error: { code, key } }` (commerce,
 * identity) or the OAuth shape `{ error: '<key>', error_code: <n> }`.
 * Anything else yields nulls. The legacy `{ error: '<key>' }` yields a key
 * and no number. Internal.
 */
export function readErrorBody(body: unknown): {
  key: string | null;
  numericCode: number | null;
} {
  const b =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const e = b.error;
  if (typeof e === 'string') {
    return {
      key: e === '' ? null : e,
      numericCode: Number.isInteger(b.error_code)
        ? (b.error_code as number)
        : null,
    };
  }
  if (typeof e === 'object' && e !== null && !Array.isArray(e)) {
    const { code, key } = e as { code?: unknown; key?: unknown };
    return {
      key: typeof key === 'string' && key !== '' ? key : null,
      numericCode: Number.isInteger(code) ? (code as number) : null,
    };
  }
  return { key: null, numericCode: null };
}
