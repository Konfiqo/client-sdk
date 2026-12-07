import {
  DEFAULT_TIMEOUT_MS,
  IdentityError,
  createTransport,
  type TransportErrors,
} from '@konfiqo/client';

/** Options of {@link createBrowserIdentity}. */
export interface BrowserIdentityOptions {
  /**
   * Where the store proxies the identity service, same-origin (default
   * `/auth`): requests go to `${baseUrl}/self-service/...` and
   * `${baseUrl}/sessions/whoami`, so the session cookie (`__Host-sid`) and
   * the CSRF cookie stay first-party.
   */
  baseUrl?: string;
  /** The store's web client id (`store.identity.clientId`). */
  clientId: string;
  /** A `fetch` implementation; defaults to the global `fetch` (read per call). */
  fetch?: typeof fetch;
  /** Per-request timeout in milliseconds (default `DEFAULT_TIMEOUT_MS`). */
  timeoutMs?: number;
}

/** Per-call options. */
export interface BrowserIdentityCallOptions {
  /** Aborts the request (`aborted`). */
  signal?: AbortSignal;
}

/** A browser login flow: pass it back to `requestCode` and `verifyCode`. */
export interface BrowserLoginFlow {
  id: string;
  /** When the flow expires (RFC 3339, UTC); start a new one after. */
  expiresAt: string;
  /** How the flow can be completed (`code`). */
  methods: string[];
  /** The flow's CSRF token, sent back with every step. */
  csrfToken: string;
}

/**
 * The challenge the code request needs: render Cloudflare Turnstile with
 * `siteKey` (`<SignInChallenge>` of `@konfiqo/web/react`, or
 * `renderTurnstile`) and pass its token to `requestCode`.
 */
export interface SignInChallengeInfo {
  provider: 'turnstile';
  siteKey: string;
}

/** What {@link BrowserIdentity.start} resolves. */
export interface BrowserLoginStart {
  flow: BrowserLoginFlow;
  /** The flow's CSRF token (also `flow.csrfToken`). */
  csrfToken: string;
  challenge: SignInChallengeInfo;
}

/** Who the browser session is (`whoami`). */
export interface BrowserSessionInfo {
  /** The identity's id. */
  sub: string;
  /** The customer id the identity is known by. */
  cid: string;
}

/**
 * Customer sign-in from a browser: an e-mailed (or texted) one-time code,
 * then an HttpOnly session cookie (`__Host-sid`) set through the store's
 * same-origin `/auth` proxy. The page never sees a token; every request
 * sends `credentials: 'include'`. Errors are `IdentityError`s of
 * `@konfiqo/client` (switch on `code`: `challenge_failed`, `csrf_failed`,
 * `invalid_code`, `flow_not_found`, `too_many_code_requests`, …).
 */
export interface BrowserIdentity {
  /** Opens a login flow (`POST /self-service/login/browser`). */
  start(options?: BrowserIdentityCallOptions): Promise<BrowserLoginStart>;
  /**
   * Sends a sign-in code to `identifier` (an email or a phone number),
   * with the challenge's single-use `turnstileToken`.
   */
  requestCode(
    flow: BrowserLoginFlow,
    identifier: string,
    turnstileToken: string,
    options?: BrowserIdentityCallOptions,
  ): Promise<void>;
  /** Checks the code; on success identity sets the session cookie. */
  verifyCode(
    flow: BrowserLoginFlow,
    code: string,
    options?: BrowserIdentityCallOptions,
  ): Promise<{ registered: boolean }>;
  /** The signed-in session, or null (`GET /sessions/whoami` 401). */
  whoami(
    options?: BrowserIdentityCallOptions,
  ): Promise<BrowserSessionInfo | null>;
  /** Ends the session and clears the cookie (`DELETE /sessions/whoami`). */
  signOut(options?: BrowserIdentityCallOptions): Promise<void>;
}

const errors: TransportErrors = {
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
    const code =
      typeof b.error === 'string' && b.error ? b.error : 'http_error';
    const text = typeof b.message === 'string' ? b.message : `HTTP ${status}`;
    return new IdentityError(code, status, text);
  },
  invalidResponse: (status) =>
    new IdentityError('invalid_response', status, 'The response is not JSON'),
};

const invalid = (what: string) =>
  new IdentityError('invalid_response', 200, what);

interface WireStart {
  id?: unknown;
  expires_at?: unknown;
  methods?: unknown;
  csrf_token?: unknown;
  challenge?: { provider?: unknown; site_key?: unknown } | null;
}

function startOf(w: WireStart): BrowserLoginStart {
  if (typeof w?.id !== 'string' || !w.id) throw invalid('The flow has no id');
  if (typeof w.csrf_token !== 'string' || !w.csrf_token) {
    throw invalid('The flow has no CSRF token');
  }
  const c = w.challenge;
  if (
    !c ||
    c.provider !== 'turnstile' ||
    typeof c.site_key !== 'string' ||
    !c.site_key
  ) {
    throw invalid('The flow has no Turnstile challenge');
  }
  const flow: BrowserLoginFlow = {
    id: w.id,
    expiresAt: typeof w.expires_at === 'string' ? w.expires_at : '',
    methods: Array.isArray(w.methods)
      ? w.methods.filter((m): m is string => typeof m === 'string')
      : [],
    csrfToken: w.csrf_token,
  };
  return {
    flow,
    csrfToken: flow.csrfToken,
    challenge: { provider: 'turnstile', siteKey: c.site_key },
  };
}

function flowPath(flow: BrowserLoginFlow): string {
  const id = flow?.id;
  if (typeof id !== 'string' || !id || id === '.' || id === '..') {
    throw new TypeError('login flow: invalid flow id');
  }
  if (typeof flow.csrfToken !== 'string' || !flow.csrfToken) {
    throw new TypeError('login flow: missing csrfToken');
  }
  return `/self-service/login/flows/${encodeURIComponent(id)}`;
}

/**
 * Creates the browser sign-in client.
 *
 * @throws TypeError when `clientId` is empty or `timeoutMs` is not a
 * positive number.
 */
export function createBrowserIdentity(
  options: BrowserIdentityOptions,
): BrowserIdentity {
  const clientId = options.clientId?.trim();
  if (!clientId) {
    throw new TypeError('createBrowserIdentity: clientId is required');
  }
  const baseUrl = (options.baseUrl ?? '/auth').trim().replace(/\/+$/, '');
  const { request } = createTransport({
    baseUrl,
    get fetch() {
      return options.fetch;
    },
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    errors,
  });
  const include = { credentials: true } as const;

  return {
    async start(o) {
      return startOf(
        await request<WireStart>(
          'POST',
          () => '/self-service/login/browser',
          { client_id: clientId },
          o,
          undefined,
          include,
        ),
      );
    },

    async requestCode(flow, identifier, turnstileToken, o) {
      await request(
        'POST',
        () => flowPath(flow),
        {
          method: 'code',
          identifier,
          csrf_token: flow.csrfToken,
          turnstile_token: turnstileToken,
        },
        o,
        undefined,
        include,
      );
    },

    async verifyCode(flow, code, o) {
      const res = await request<{ registered?: unknown }>(
        'POST',
        () => flowPath(flow),
        { method: 'code', code, csrf_token: flow.csrfToken },
        o,
        undefined,
        include,
      );
      return { registered: res?.registered === true };
    },

    async whoami(o) {
      let res: { sub?: unknown; cid?: unknown };
      try {
        res = await request(
          'GET',
          () => '/sessions/whoami',
          undefined,
          o,
          undefined,
          include,
        );
      } catch (e) {
        if (e instanceof IdentityError && e.status === 401) return null;
        throw e;
      }
      if (typeof res?.sub !== 'string' || typeof res.cid !== 'string') {
        throw invalid('whoami answered no session');
      }
      return { sub: res.sub, cid: res.cid };
    },

    async signOut(o) {
      await request(
        'DELETE',
        () => '/sessions/whoami',
        undefined,
        o,
        undefined,
        { ...include, emptyOk: true },
      );
    },
  };
}
