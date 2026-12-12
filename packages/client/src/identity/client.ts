import { createTransport, DEFAULT_TIMEOUT_MS } from '../transport';
import { IdentityError, identityErrors } from '../session/errors';
import {
  issuerOrigin,
  sessionInternals,
  type Session,
} from '../session/session';

/** Options of {@link createIdentityClient}. */
export interface IdentityClientOptions {
  /** The identity issuer origin, the session's `issuer`. */
  issuer: string;
  /** The native client id, the session's `clientId`. */
  clientId: string;
  /** Where the signed-in tokens go (see `createSession`). */
  session: Session;
  /** Per-request timeout in milliseconds (default `DEFAULT_TIMEOUT_MS`). */
  timeoutMs?: number;
  /** A `fetch` implementation; defaults to the session's (read per call). */
  fetch?: typeof fetch;
}

/**
 * The tenant's password policy: `off` (codes only), `optional` (a password
 * can be set and used) or `required` (every account needs one).
 */
export type PasswordPolicy = 'off' | 'optional' | 'required';

/** A login or settings flow. */
export interface IdentityFlow {
  id: string;
  /** When the flow expires (RFC 3339, UTC). */
  expiresAt: string;
  /** How the flow can be completed (`code`, and `password` when offered). */
  methods: string[];
  /**
   * The tenant's password policy (`'off'` when the server does not say).
   * `password` is in `methods` only when this client may use it.
   */
  passwordPolicy: PasswordPolicy;
  /** Settings flows only: whether the user has a password. */
  passwordSet?: boolean;
}

/** A login flow (`startLogin`). */
export type LoginFlow = IdentityFlow;
/** A settings flow (`startSettings`). */
export type SettingsFlow = IdentityFlow;

/** A completed sign-in (`verifyCode`, `signInWithPassword`, `setPassword`). */
export interface SignInResult {
  /** `true` when this sign-in created the account. */
  registered: boolean;
  /** Whether the account has a password now. */
  passwordSet: boolean;
}

/**
 * The code matched, but no session yet: the user must set a password first
 * (a `recover` flow, or policy `required` without one). Call `setPassword`
 * on the same flow with the same session (the same DPoP key).
 */
export interface PasswordRequired {
  state: 'password_required';
}

/** Options of `startLogin`. */
export interface StartLoginOptions extends IdentityCallOptions {
  /**
   * `'recover'` ("Şifremi unuttum"): after the code, set a new password
   * (`setPassword`). Refused with `password_not_allowed` where the flow
   * does not offer `password`.
   */
  intent?: 'recover';
}

/** OIDC claims of the signed-in user (`userinfo`). */
export interface UserInfo {
  sub: string;
  email?: string;
  email_verified: boolean;
  phone_number?: string;
  phone_number_verified: boolean;
  [claim: string]: unknown;
}

/**
 * A settings step:
 * - `{method: 'code', identifier, intent?}` sends a code (`intent`: absent
 *   to add or replace the identifier, `'reverify'` to re-verify one of the
 *   user's own identifiers first, `'delete_account'` before deleting);
 * - `{method: 'code', code}` checks it;
 * - `{method: 'delete_account', code}` deletes the account (the session
 *   ends: the tokens are cleared);
 * - `{method: 'device', device_id, remove: true}` removes a device;
 * - `{method: 'password', password}` sets or replaces the password (needs a
 *   code re-verification in this flow first, else `reverification_required`);
 * - `{method: 'password', password, current_password}` changes it with the
 *   current password (`invalid_credentials` when that is wrong);
 * - `{method: 'password', remove: true}` removes it (needs a re-verification;
 *   `password_not_allowed` unless the policy is `optional`).
 */
export type SettingsStep =
  | {
      method: 'code';
      identifier: string;
      intent?: 'reverify' | 'delete_account';
    }
  | { method: 'code'; code: string }
  | { method: 'delete_account'; code: string }
  | { method: 'device'; device_id: string; remove: true }
  | { method: 'password'; password: string; current_password?: string }
  | { method: 'password'; remove: true };

/** The answer of a settings step; `undefined` for 204 steps. */
export interface SettingsResult {
  /** `code_sent`, `reverified` (flow stays open) or `done`. */
  state: 'code_sent' | 'reverified' | 'done' | (string & {});
  /** Password steps: whether the user has a password now. */
  passwordSet?: boolean;
}

/** Per-call options. */
export interface IdentityCallOptions {
  /** Aborts the request (`aborted`). */
  signal?: AbortSignal;
}

/** The customer identity API for native apps and servers (api flows). */
export interface IdentityClient {
  /**
   * Opens a login flow (`POST /self-service/login/api`); `intent:
   * 'recover'` starts a password recovery.
   */
  startLogin(options?: StartLoginOptions): Promise<LoginFlow>;
  /** Sends a sign-in code to `identifier` (an email or a phone number). */
  requestCode(
    flow: LoginFlow,
    identifier: string,
    options?: IdentityCallOptions,
  ): Promise<void>;
  /**
   * Checks the code with a DPoP proof of the session's key and stores the
   * tokens bound to that key in the session. Resolves `{state:
   * 'password_required'}` instead (nothing stored) when a password must be
   * set first: call `setPassword`.
   */
  verifyCode(
    flow: LoginFlow,
    code: string,
    options?: IdentityCallOptions,
  ): Promise<SignInResult | PasswordRequired>;
  /**
   * Signs in with an identifier and a password (a DPoP proof of the
   * session's key) and stores the tokens. One `invalid_credentials` covers
   * every refusal; `method_not_allowed` when the flow does not offer
   * `password`.
   */
  signInWithPassword(
    flow: LoginFlow,
    identifier: string,
    password: string,
    options?: IdentityCallOptions,
  ): Promise<SignInResult>;
  /**
   * The `password_required` step: sets the password (with a proof of the
   * key that checked the code) and stores the tokens. Rule refusals:
   * `password_too_short`, `password_too_long`, `password_too_common`,
   * `password_contains_identifier`.
   */
  setPassword(
    flow: LoginFlow,
    password: string,
    options?: IdentityCallOptions,
  ): Promise<SignInResult>;
  /**
   * Revokes the session's refresh token (`POST /oauth2/revoke`) and clears
   * the tokens. The tokens are cleared even when the request fails (it
   * then rejects). Does nothing when signed out.
   */
  signOut(options?: IdentityCallOptions): Promise<void>;
  /** The signed-in user's claims (`GET /userinfo`). */
  userinfo(options?: IdentityCallOptions): Promise<UserInfo>;
  /** Opens a settings flow for the signed-in user. */
  startSettings(options?: IdentityCallOptions): Promise<SettingsFlow>;
  /** Submits one settings step (see {@link SettingsStep}). */
  submitSettings(
    flow: SettingsFlow,
    body: SettingsStep,
    options?: IdentityCallOptions,
  ): Promise<SettingsResult | undefined>;
}

interface WireFlow {
  id: string;
  expires_at: string;
  methods: string[];
  password_policy?: unknown;
  password_set?: unknown;
}

const POLICIES: readonly string[] = ['off', 'optional', 'required'];

/** The wire `password_policy`, `'off'` when absent or unknown. */
function passwordPolicyOf(value: unknown): PasswordPolicy {
  return typeof value === 'string' && POLICIES.includes(value)
    ? (value as PasswordPolicy)
    : 'off';
}

function flowOf(w: WireFlow): IdentityFlow {
  if (!w || typeof w.id !== 'string' || !w.id) {
    throw new IdentityError('invalid_response', 200, 'The flow has no id');
  }
  const flow: IdentityFlow = {
    id: w.id,
    expiresAt: w.expires_at,
    methods: Array.isArray(w.methods) ? w.methods : [],
    passwordPolicy: passwordPolicyOf(w.password_policy),
  };
  if (typeof w.password_set === 'boolean') flow.passwordSet = w.password_set;
  return flow;
}

interface WireSignIn {
  state?: unknown;
  registered?: unknown;
  password_set?: unknown;
}

function signInOf(res: WireSignIn): SignInResult {
  return {
    registered: res.registered === true,
    passwordSet: res.password_set === true,
  };
}

function flowPath(kind: 'login' | 'settings', flow: IdentityFlow): string {
  const id = flow?.id;
  if (typeof id !== 'string' || !id || id === '.' || id === '..') {
    throw new TypeError(`${kind} flow: invalid flow id`);
  }
  return `/self-service/${kind}/flows/${encodeURIComponent(id)}`;
}

/**
 * Creates the identity client of `@konfiqo/client/identity`.
 *
 * @throws TypeError when `issuer` or `clientId` is not the session's, or
 * `timeoutMs` is not a positive number.
 */
export function createIdentityClient(
  options: IdentityClientOptions,
): IdentityClient {
  const { session } = options;
  const issuer = issuerOrigin(options.issuer, 'createIdentityClient');
  if (issuer !== session?.issuer) {
    throw new TypeError(
      'createIdentityClient: issuer must be the session issuer',
    );
  }
  const clientId = options.clientId?.trim();
  if (clientId !== session.clientId) {
    throw new TypeError(
      'createIdentityClient: clientId must be the session clientId',
    );
  }
  const inner = sessionInternals(session);
  const base = {
    baseUrl: issuer,
    get fetch() {
      return options.fetch ?? inner.fetch;
    },
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    errors: identityErrors,
  };
  const plain = createTransport(base).request;
  const signed = createTransport({ ...base, auth: session }).request;

  /** A login step signed with a DPoP proof of the session's key. */
  async function loginStep(
    flow: LoginFlow,
    body: Record<string, string>,
    opts: IdentityCallOptions | undefined,
  ): Promise<WireSignIn> {
    const path = flowPath('login', flow);
    const proof = await inner.proof({
      method: 'POST',
      url: `${issuer}${path}`,
    });
    return plain<WireSignIn>('POST', () => path, body, opts, { dpop: proof });
  }

  /** A signed-in call: refused locally without tokens. */
  async function signedIn<T>(...args: Parameters<typeof signed>): Promise<T> {
    if (!(await session.signedIn())) {
      throw new IdentityError('not_signed_in', 0, 'No signed-in session');
    }
    return signed<T>(...args);
  }

  return {
    async startLogin(opts) {
      const body: Record<string, string> = { client_id: clientId };
      if (opts?.intent !== undefined) body.intent = opts.intent;
      return flowOf(
        await plain<WireFlow>(
          'POST',
          () => '/self-service/login/api',
          body,
          opts,
        ),
      );
    },

    async requestCode(flow, identifier, opts) {
      await plain(
        'POST',
        () => flowPath('login', flow),
        { method: 'code', identifier },
        opts,
      );
    },

    async verifyCode(flow, code, opts) {
      const res = await loginStep(flow, { method: 'code', code }, opts);
      if (res?.state === 'password_required') {
        return { state: 'password_required' };
      }
      await inner.accept(res);
      return signInOf(res);
    },

    async signInWithPassword(flow, identifier, password, opts) {
      const res = await loginStep(
        flow,
        { method: 'password', identifier, password },
        opts,
      );
      await inner.accept(res);
      return signInOf(res);
    },

    async setPassword(flow, password, opts) {
      const res = await loginStep(flow, { method: 'password', password }, opts);
      await inner.accept(res);
      return signInOf(res);
    },

    async signOut(opts) {
      const tokens = await inner.tokens();
      if (!tokens) return;
      await session.clear();
      await plain(
        'POST',
        () => '/oauth2/revoke',
        {
          token: tokens.refreshToken,
          token_type_hint: 'refresh_token',
          client_id: clientId,
        },
        opts,
        undefined,
        { form: true, emptyOk: true },
      );
    },

    userinfo: (opts) =>
      signedIn<UserInfo>('GET', () => '/userinfo', undefined, opts),

    async startSettings(opts) {
      return flowOf(
        await signedIn<WireFlow>(
          'POST',
          () => '/self-service/settings/api',
          undefined,
          opts,
        ),
      );
    },

    async submitSettings(flow, body, opts) {
      const res = await signedIn<
        (SettingsResult & { password_set?: unknown }) | undefined
      >('POST', () => flowPath('settings', flow), body, opts, undefined, {
        emptyOk: true,
      });
      if (body.method === 'delete_account') await session.clear();
      if (res && typeof res.password_set === 'boolean') {
        return { state: res.state, passwordSet: res.password_set };
      }
      return res;
    },
  };
}
