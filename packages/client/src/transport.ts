import { KonfiqoError } from './errors';
import { readErrorBody } from './sdk-error-codes';

/** Default request timeout, milliseconds. */
export const DEFAULT_TIMEOUT_MS = 15_000;

/** An HTTP method the transport sends. */
export type TransportMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Per-call options of {@link Transport.request}. */
export interface TransportCallOptions {
  /**
   * Aborts the request: it rejects with the area's `aborted` error.
   * Combined with the transport timeout (whichever comes first wins).
   */
  signal?: AbortSignal;
  /** A `Cookie` header to forward (server-side; browsers ignore it). */
  cookie?: string;
}

/** Per-call flags of {@link Transport.request}. */
export interface TransportFlags {
  /** Sends cookies cross-origin (`credentials: 'include'`). */
  credentials?: boolean;
  /** Accepts an empty 2xx body and resolves `undefined`. */
  emptyOk?: boolean;
  /**
   * Sends `body` (a record of strings) as
   * `application/x-www-form-urlencoded` instead of JSON.
   */
  form?: boolean;
  /**
   * Sends the request with `cache: 'no-store'`, so the platform's HTTP
   * cache neither answers it nor stores the answer.
   */
  noStore?: boolean;
  /** Called with the headers of a 2xx answer. */
  onHeaders?: (headers: Headers) => void;
}

/**
 * Signs requests for an end user (a `Session` of `@konfiqo/client` is one).
 * The transport asks for headers before each attempt and, when a request
 * that carried an `authorization` header is answered 401 as an
 * authentication failure (`WWW-Authenticate: DPoP …`, or the error code
 * `not_signed_in` or `invalid_token`), refreshes once and sends it again
 * with new headers. Any other 401 is not retried.
 */
export interface TransportAuth {
  /** Headers for one attempt; `{}` when signed out. */
  authorize(req: {
    method: string;
    url: string;
  }): Promise<Record<string, string>>;
  /**
   * Refreshes the tokens after `rejectedAccessToken` was refused. Throws a
   * {@link KonfiqoError} when the session cannot be refreshed.
   */
  refresh(rejectedAccessToken?: string): Promise<void>;
}

/**
 * How an API area turns transport failures into its own errors. Every
 * builder must return a {@link KonfiqoError}: the transport passes those
 * through unchanged.
 */
export interface TransportErrors {
  /** The caller aborted the request (`signal`). */
  aborted(signal: AbortSignal): KonfiqoError;
  /** No answer within `timeoutMs` (`timedOut`), or the fetch / body read failed. */
  transport(cause: unknown, timedOut: boolean, timeoutMs: number): KonfiqoError;
  /** A non-2xx response, with its parsed JSON body (or undefined). */
  response(status: number, body: unknown, headers: Headers): KonfiqoError;
  /** A 2xx response whose body is not JSON. */
  invalidResponse(status: number): KonfiqoError;
}

/** Options of {@link createTransport}. */
export interface TransportOptions {
  /** The API base, without a trailing slash; paths are appended to it. */
  baseUrl: string;
  /** A `fetch` implementation; defaults to the global `fetch` (read per call). */
  fetch?: typeof fetch;
  /** Per-request timeout in milliseconds (default {@link DEFAULT_TIMEOUT_MS}). */
  timeoutMs?: number;
  /** Headers sent with every request. */
  headers?: Record<string, string>;
  /** The area's error builders. */
  errors: TransportErrors;
  /**
   * Signs every request for an end user and retries a 401 once after a
   * refresh (see {@link TransportAuth}).
   */
  auth?: TransportAuth;
}

/** The request core an API area client is built on. */
export interface Transport {
  /**
   * Sends one request and resolves the parsed JSON body. `path` is called
   * inside the request, so a path builder that throws rejects the call.
   * `body` (when given) is sent as JSON.
   */
  request<T>(
    method: TransportMethod,
    path: () => string,
    body?: unknown,
    callOptions?: TransportCallOptions,
    extraHeaders?: Record<string, string>,
    flags?: TransportFlags,
  ): Promise<T>;
}

/**
 * Whether this host looks like a browser or a web worker. Server-only keys
 * are refused where this is true.
 */
export function isBrowserLike(): boolean {
  const g = globalThis as { importScripts?: unknown };
  return (
    typeof window !== 'undefined' ||
    typeof document !== 'undefined' ||
    (typeof self !== 'undefined' && typeof g.importScripts === 'function')
  );
}

/**
 * Error codes of a 401 that a fresh access token can fix: commerce answers
 * `not_signed_in` before acting, identity `invalid_token`.
 */
const AUTH_FAILURE_CODES: ReadonlySet<string> = new Set([
  'not_signed_in',
  'invalid_token',
]);

/**
 * Whether a 401 says the access token was not accepted (a DPoP challenge,
 * or one of {@link AUTH_FAILURE_CODES}), so a refresh and one retry may
 * help. Any other 401 is surfaced as is.
 */
function isAuthFailure(headers: Headers, body: unknown): boolean {
  if (/^\s*dpop\b/i.test(headers.get('www-authenticate') ?? '')) return true;
  const { key } = readErrorBody(body);
  return key !== null && AUTH_FAILURE_CODES.has(key);
}

/**
 * Creates the request core of an API client: base headers, a per-request
 * timeout raced against the fetch and the body read, caller abort, and
 * JSON parsing. No caching; the only retry is one after a session refresh
 * (`auth`).
 *
 * @throws TypeError when `timeoutMs` is not a positive finite number.
 */
export function createTransport(options: TransportOptions): Transport {
  const { baseUrl, errors } = options;
  const baseHeaders = { ...options.headers };
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!(timeoutMs > 0) || !Number.isFinite(timeoutMs)) {
    throw new TypeError('createTransport: timeoutMs must be a positive number');
  }

  async function request<T>(
    method: TransportMethod,
    path: () => string,
    body?: unknown,
    callOptions?: TransportCallOptions,
    extraHeaders: Record<string, string> = {},
    flags: TransportFlags = {},
  ): Promise<T> {
    const url = `${baseUrl}${path()}`;
    const callerSignal = callOptions?.signal;
    if (callerSignal?.aborted) throw errors.aborted(callerSignal);
    const auth = options.auth;
    for (let attempt = 0; ; attempt++) {
      const authHeaders = auth ? await auth.authorize({ method, url }) : {};
      const sent = authHeaders.authorization;
      const res = await send<T>(
        method,
        url,
        body,
        callOptions,
        {
          ...extraHeaders,
          ...authHeaders,
        },
        flags,
      );
      if (res.retry === undefined) return res.value;
      if (!auth || sent === undefined || attempt > 0) throw res.retry;
      // Refused once: refresh (single flight) and send again.
      await auth.refresh(sent.replace(/^DPoP /i, ''));
    }
  }

  /**
   * One attempt. A 401 comes back as `retry` (the area error to throw if
   * it is not retried); every other outcome resolves `value` or throws.
   */
  async function send<T>(
    method: TransportMethod,
    url: string,
    body: unknown,
    callOptions: TransportCallOptions | undefined,
    extraHeaders: Record<string, string>,
    flags: TransportFlags,
  ): Promise<{ value: T; retry?: undefined } | { retry: KonfiqoError }> {
    const callerSignal = callOptions?.signal;
    if (callerSignal?.aborted) throw errors.aborted(callerSignal);
    // Resolved per call (not at construction) so a polyfilled global works.
    // Called detached: a browser `fetch` must not be invoked on another `this`.
    const doFetch = options.fetch ?? globalThis.fetch;
    const headers: Record<string, string> = {
      ...baseHeaders,
      ...extraHeaders,
    };
    if (callOptions?.cookie) headers.cookie = callOptions.cookie;
    const init: RequestInit = { method, headers };
    if (flags.credentials) init.credentials = 'include';
    if (flags.noStore) init.cache = 'no-store';
    if (body !== undefined && flags.form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      init.body = new URLSearchParams(
        body as Record<string, string>,
      ).toString();
    } else if (body !== undefined) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const controller = new AbortController();
    init.signal = controller.signal;
    let timedOut = false;
    // Raced as well as aborted: a custom `fetch` that ignores the signal
    // still cannot hold the caller past the timeout.
    let onTimeout: (e: KonfiqoError) => void = () => {};
    const deadline = new Promise<never>((_, reject) => {
      onTimeout = reject;
    });
    deadline.catch(() => {});
    const timer = setTimeout(() => {
      timedOut = true;
      onTimeout(errors.transport(undefined, true, timeoutMs));
      controller.abort();
    }, timeoutMs);
    const onCallerAbort = () => {
      onTimeout(errors.aborted(callerSignal!));
      controller.abort();
    };
    callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

    try {
      let res: Response;
      let text: string;
      try {
        res = await Promise.race([doFetch(url, init), deadline]);
        text = await Promise.race([res.text(), deadline]);
      } catch (e) {
        if (e instanceof KonfiqoError) throw e;
        throw errors.transport(e, timedOut, timeoutMs);
      }
      let parsed: unknown;
      let isJson = false;
      if (text !== '') {
        try {
          parsed = JSON.parse(text);
          isJson = true;
        } catch {
          parsed = undefined;
        }
      }
      if (res.status === 401 && isAuthFailure(res.headers, parsed)) {
        return { retry: errors.response(res.status, parsed, res.headers) };
      }
      if (!res.ok) throw errors.response(res.status, parsed, res.headers);
      flags.onHeaders?.(res.headers);
      if (!isJson && flags.emptyOk && text === '') {
        return { value: undefined as T };
      }
      if (!isJson) throw errors.invalidResponse(res.status);
      return { value: parsed as T };
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    }
  }

  return { request };
}
