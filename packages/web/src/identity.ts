import {
  DEFAULT_TIMEOUT_MS,
  IdentityError,
  createTransport,
  readErrorBody,
  sdkErrorCode,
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

/** Options of {@link BrowserIdentity.start}. */
export interface BrowserLoginStartOptions extends BrowserIdentityCallOptions {
  /**
   * `'recover'` ("Şifremi unuttum"): after the code, set a new password
   * (`setPassword`). Refused with `password_not_allowed` where the flow
   * does not offer `password`.
   */
  intent?: 'recover';
}

/**
 * The tenant's password policy: `off` (codes only), `optional` (a password
 * can be set and used) or `required` (every account needs one).
 */
export type PasswordPolicy = 'off' | 'optional' | 'required';

/** A browser login flow: pass it back to its steps. */
export interface BrowserLoginFlow {
  id: string;
  /** When the flow expires (RFC 3339, UTC); start a new one after. */
  expiresAt: string;
  /** How the flow can be completed (`code`, and `password` when offered). */
  methods: string[];
  /** The tenant's password policy (`'off'` when the server does not say). */
  passwordPolicy: PasswordPolicy;
  /** The flow's CSRF token, sent back with every step. */
  csrfToken: string;
}

/** A completed browser sign-in: the session cookie is set. */
export interface BrowserSignInResult {
  /** `true` when this sign-in created the account. */
  registered: boolean;
  /** Whether the account has a password now. */
  passwordSet: boolean;
}

/**
 * The code matched, but no session yet: the user must set a password first
 * (a `recover` flow, or policy `required` without one). Call `setPassword`
 * on the same flow.
 */
export interface BrowserPasswordRequired {
  state: 'password_required';
}

/**
 * The challenge the code request and the password sign-in need: render
 * Cloudflare Turnstile with `siteKey` (`<SignInChallenge>` of
 * `@konfiqo/web/react`, or `renderTurnstile`) and pass its token to
 * `requestCode` or `signInWithPassword`.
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

/**
 * A browser settings flow of the signed-in buyer: pass it back to its
 * steps. Its CSRF token is sent with every step.
 */
export interface BrowserSettingsFlow {
  id: string;
  /** When the flow expires (RFC 3339, UTC); start a new one after. */
  expiresAt: string;
  /** What the flow can change (`code`, and `password` when offered). */
  methods: string[];
  /** The tenant's password policy (`'off'` when the server does not say). */
  passwordPolicy: PasswordPolicy;
  /** Whether the buyer has a password: show set, or change and remove. */
  passwordSet: boolean;
  /** The flow's CSRF token, sent back with every step. */
  csrfToken: string;
}

/** The answer of a settings password step: the flow is done. */
export interface BrowserPasswordResult {
  state: 'done';
  /** Whether the buyer has a password now. */
  passwordSet: boolean;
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
 * `invalid_code`, `flow_not_found`, `too_many_code_requests`,
 * `invalid_credentials`, `password_too_short`, …).
 */
export interface BrowserIdentity {
  /**
   * Opens a login flow (`POST /self-service/login/browser`); `intent:
   * 'recover'` starts a password recovery.
   */
  start(options?: BrowserLoginStartOptions): Promise<BrowserLoginStart>;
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
  /**
   * Checks the code; on success identity sets the session cookie. Resolves
   * `{state: 'password_required'}` instead (no session yet) when a password
   * must be set first: call `setPassword`.
   */
  verifyCode(
    flow: BrowserLoginFlow,
    code: string,
    options?: BrowserIdentityCallOptions,
  ): Promise<BrowserSignInResult | BrowserPasswordRequired>;
  /**
   * Signs in with an identifier and a password, with the challenge's
   * single-use `turnstileToken`; on success identity sets the session
   * cookie. One `invalid_credentials` covers every refusal;
   * `method_not_allowed` when the flow does not offer `password`.
   */
  signInWithPassword(
    flow: BrowserLoginFlow,
    identifier: string,
    password: string,
    turnstileToken: string,
    options?: BrowserIdentityCallOptions,
  ): Promise<BrowserSignInResult>;
  /**
   * The `password_required` step: sets the password (no Turnstile token);
   * on success identity sets the session cookie. Rule refusals:
   * `password_too_short`, `password_too_long`, `password_too_common`,
   * `password_contains_identifier`.
   */
  setPassword(
    flow: BrowserLoginFlow,
    password: string,
    options?: BrowserIdentityCallOptions,
  ): Promise<BrowserSignInResult>;
  /**
   * Opens a settings flow for the signed-in buyer
   * (`POST /self-service/settings/browser`; `session_invalid` 401 when
   * signed out).
   */
  startSettings(
    options?: BrowserIdentityCallOptions,
  ): Promise<BrowserSettingsFlow>;
  /**
   * Sends a re-verification code to one of the buyer's own identifiers
   * (`{method: 'code', identifier, intent: 'reverify'}`). Setting or
   * removing a password needs it first.
   */
  requestReverifyCode(
    flow: BrowserSettingsFlow,
    identifier: string,
    options?: BrowserIdentityCallOptions,
  ): Promise<void>;
  /** Checks the re-verification code; the flow stays open. */
  checkCode(
    flow: BrowserSettingsFlow,
    code: string,
    options?: BrowserIdentityCallOptions,
  ): Promise<{ state: 'reverified' }>;
  /**
   * Sets or replaces the password (after `checkCode`, else 403
   * `reverification_required`). Ends the buyer's other sessions.
   */
  setSettingsPassword(
    flow: BrowserSettingsFlow,
    password: string,
    options?: BrowserIdentityCallOptions,
  ): Promise<BrowserPasswordResult>;
  /**
   * Changes the password with the current one (a wrong one is
   * `invalid_credentials`). Ends the buyer's other sessions.
   */
  changePassword(
    flow: BrowserSettingsFlow,
    passwords: { current: string; next: string },
    options?: BrowserIdentityCallOptions,
  ): Promise<BrowserPasswordResult>;
  /**
   * Removes the password (after `checkCode`; `password_not_allowed` unless
   * the policy is `'optional'`). Ends the buyer's other sessions.
   */
  removePassword(
    flow: BrowserSettingsFlow,
    options?: BrowserIdentityCallOptions,
  ): Promise<BrowserPasswordResult>;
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
    const read = readErrorBody(body);
    const code = read.key ?? 'http_error';
    const text = typeof b.message === 'string' ? b.message : `HTTP ${status}`;
    return new IdentityError(code, status, text, {
      numericCode:
        read.key === null ? sdkErrorCode('http_error') : read.numericCode,
    });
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
  password_policy?: unknown;
  csrf_token?: unknown;
  challenge?: { provider?: unknown; site_key?: unknown } | null;
}

const POLICIES: readonly string[] = ['off', 'optional', 'required'];

function policyOf(value: unknown): PasswordPolicy {
  return typeof value === 'string' && POLICIES.includes(value)
    ? (value as PasswordPolicy)
    : 'off';
}

interface WireSignIn {
  state?: unknown;
  registered?: unknown;
  password_set?: unknown;
}

function signInOf(res: WireSignIn | undefined): BrowserSignInResult {
  return {
    registered: res?.registered === true,
    passwordSet: res?.password_set === true,
  };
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
    passwordPolicy: policyOf(w.password_policy),
    csrfToken: w.csrf_token,
  };
  return {
    flow,
    csrfToken: flow.csrfToken,
    challenge: { provider: 'turnstile', siteKey: c.site_key },
  };
}

function flowPath(
  flow: { id: string; csrfToken: string },
  kind: 'login' | 'settings' = 'login',
): string {
  const id = flow?.id;
  if (typeof id !== 'string' || !id || id === '.' || id === '..') {
    throw new TypeError(`${kind} flow: invalid flow id`);
  }
  if (typeof flow.csrfToken !== 'string' || !flow.csrfToken) {
    throw new TypeError(`${kind} flow: missing csrfToken`);
  }
  return `/self-service/${kind}/flows/${encodeURIComponent(id)}`;
}

interface WireSettings {
  id?: unknown;
  expires_at?: unknown;
  methods?: unknown;
  password_policy?: unknown;
  password_set?: unknown;
  csrf_token?: unknown;
}

function settingsOf(w: WireSettings): BrowserSettingsFlow {
  if (typeof w?.id !== 'string' || !w.id) throw invalid('The flow has no id');
  if (typeof w.csrf_token !== 'string' || !w.csrf_token) {
    throw invalid('The flow has no CSRF token');
  }
  return {
    id: w.id,
    expiresAt: typeof w.expires_at === 'string' ? w.expires_at : '',
    methods: Array.isArray(w.methods)
      ? w.methods.filter((m): m is string => typeof m === 'string')
      : [],
    passwordPolicy: policyOf(w.password_policy),
    passwordSet: w.password_set === true,
    csrfToken: w.csrf_token,
  };
}

function passwordResultOf(
  res: { state?: unknown; password_set?: unknown } | undefined,
): BrowserPasswordResult {
  if (res?.state !== 'done' || typeof res.password_set !== 'boolean') {
    throw invalid('The password step answered no state');
  }
  return { state: 'done', passwordSet: res.password_set };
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

  /** A settings flow step; adds the flow's CSRF token to the body. */
  const settingsStep = (
    flow: BrowserSettingsFlow,
    body: Record<string, string | boolean>,
    o: BrowserIdentityCallOptions | undefined,
  ) =>
    request<{ state?: unknown; password_set?: unknown } | undefined>(
      'POST',
      () => flowPath(flow, 'settings'),
      { ...body, csrf_token: flow.csrfToken },
      o,
      undefined,
      include,
    );

  /** A login flow step (the body carries the CSRF token). */
  const step = (
    flow: BrowserLoginFlow,
    body: Record<string, string>,
    o: BrowserIdentityCallOptions | undefined,
  ) =>
    request<WireSignIn | undefined>(
      'POST',
      () => flowPath(flow),
      body,
      o,
      undefined,
      include,
    );

  return {
    async start(o) {
      const body: Record<string, string> = { client_id: clientId };
      if (o?.intent !== undefined) body.intent = o.intent;
      return startOf(
        await request<WireStart>(
          'POST',
          () => '/self-service/login/browser',
          body,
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
      const res = await step(
        flow,
        { method: 'code', code, csrf_token: flow.csrfToken },
        o,
      );
      if (res?.state === 'password_required') {
        return { state: 'password_required' };
      }
      return signInOf(res);
    },

    async signInWithPassword(flow, identifier, password, turnstileToken, o) {
      return signInOf(
        await step(
          flow,
          {
            method: 'password',
            identifier,
            password,
            csrf_token: flow.csrfToken,
            turnstile_token: turnstileToken,
          },
          o,
        ),
      );
    },

    async setPassword(flow, password, o) {
      return signInOf(
        await step(
          flow,
          { method: 'password', password, csrf_token: flow.csrfToken },
          o,
        ),
      );
    },

    async startSettings(o) {
      return settingsOf(
        await request<WireSettings>(
          'POST',
          () => '/self-service/settings/browser',
          undefined,
          o,
          undefined,
          include,
        ),
      );
    },

    async requestReverifyCode(flow, identifier, o) {
      await settingsStep(
        flow,
        { method: 'code', identifier, intent: 'reverify' },
        o,
      );
    },

    async checkCode(flow, code, o) {
      const res = await settingsStep(flow, { method: 'code', code }, o);
      if (res?.state !== 'reverified') {
        throw invalid('The code check answered no reverified state');
      }
      return { state: 'reverified' };
    },

    async setSettingsPassword(flow, password, o) {
      return passwordResultOf(
        await settingsStep(flow, { method: 'password', password }, o),
      );
    },

    async changePassword(flow, passwords, o) {
      return passwordResultOf(
        await settingsStep(
          flow,
          {
            method: 'password',
            password: passwords.next,
            current_password: passwords.current,
          },
          o,
        ),
      );
    },

    async removePassword(flow, o) {
      return passwordResultOf(
        await settingsStep(flow, { method: 'password', remove: true }, o),
      );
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
