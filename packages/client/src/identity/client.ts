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

/** A login or settings flow. */
export interface IdentityFlow {
  id: string;
  /** When the flow expires (RFC 3339, UTC). */
  expiresAt: string;
  /** How the flow can be completed (`code`). */
  methods: string[];
}

/** A login flow (`startLogin`). */
export type LoginFlow = IdentityFlow;
/** A settings flow (`startSettings`). */
export type SettingsFlow = IdentityFlow;

/** The outcome of a code check (`verifyCode`). */
export interface SignInResult {
  /** `true` when this sign-in created the account. */
  registered: boolean;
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
 * - `{method: 'device', device_id, remove: true}` removes a device.
 */
export type SettingsStep =
  | {
      method: 'code';
      identifier: string;
      intent?: 'reverify' | 'delete_account';
    }
  | { method: 'code'; code: string }
  | { method: 'delete_account'; code: string }
  | { method: 'device'; device_id: string; remove: true };

/** The answer of a settings step; `undefined` for 204 steps. */
export interface SettingsResult {
  /** `code_sent`, `reverified` (flow stays open) or `done`. */
  state: 'code_sent' | 'reverified' | 'done' | (string & {});
}

/** Per-call options. */
export interface IdentityCallOptions {
  /** Aborts the request (`aborted`). */
  signal?: AbortSignal;
}

/** The customer identity API for native apps and servers (api flows). */
export interface IdentityClient {
  /** Opens a login flow (`POST /self-service/login/api`). */
  startLogin(options?: IdentityCallOptions): Promise<LoginFlow>;
  /** Sends a sign-in code to `identifier` (an email or a phone number). */
  requestCode(
    flow: LoginFlow,
    identifier: string,
    options?: IdentityCallOptions,
  ): Promise<void>;
  /**
   * Checks the code with a DPoP proof of the session's key and stores the
   * tokens bound to that key in the session.
   */
  verifyCode(
    flow: LoginFlow,
    code: string,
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
}

function flowOf(w: WireFlow): IdentityFlow {
  if (!w || typeof w.id !== 'string' || !w.id) {
    throw new IdentityError('invalid_response', 200, 'The flow has no id');
  }
  return {
    id: w.id,
    expiresAt: w.expires_at,
    methods: Array.isArray(w.methods) ? w.methods : [],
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

  /** A signed-in call: refused locally without tokens. */
  async function signedIn<T>(...args: Parameters<typeof signed>): Promise<T> {
    if (!(await session.signedIn())) {
      throw new IdentityError('not_signed_in', 0, 'No signed-in session');
    }
    return signed<T>(...args);
  }

  return {
    async startLogin(opts) {
      return flowOf(
        await plain<WireFlow>(
          'POST',
          () => '/self-service/login/api',
          { client_id: clientId },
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
      const path = flowPath('login', flow);
      const proof = await inner.proof({
        method: 'POST',
        url: `${issuer}${path}`,
      });
      const res = await plain<{ registered?: unknown }>(
        'POST',
        () => path,
        { method: 'code', code },
        opts,
        { dpop: proof },
      );
      await inner.accept(res);
      return { registered: res.registered === true };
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
      const res = await signedIn<SettingsResult | undefined>(
        'POST',
        () => flowPath('settings', flow),
        body,
        opts,
        undefined,
        { emptyOk: true },
      );
      if (body.method === 'delete_account') await session.clear();
      return res;
    },
  };
}
