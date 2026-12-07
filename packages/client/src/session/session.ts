import { createTransport, type TransportAuth } from '../transport';
import { createDpopProof, type DpopSigner } from './dpop';
import { IdentityError, identityErrors } from './errors';
import type { Tokens, TokenStore } from './token-store';

/**
 * An access token this close to expiry (milliseconds) is refreshed before
 * it is sent.
 */
export const REFRESH_LEEWAY_MS = 30_000;

/** Options of {@link createSession}. */
export interface SessionOptions {
  /** The identity issuer origin, `https://id.acme.example` (no path). */
  issuer: string;
  /** The native client id the tokens were issued to. */
  clientId: string;
  /** Where the tokens are kept. */
  tokenStore: TokenStore;
  /** The key the tokens are bound to. */
  dpop: DpopSigner;
  /** A `fetch` implementation; defaults to the global `fetch` (read per call). */
  fetch?: typeof fetch;
}

/**
 * An end user's signed-in session with the identity service: DPoP-bound
 * tokens, refreshed on demand. Pass it as `auth` to a transport (or a
 * client that takes one) to sign its requests.
 */
export interface Session extends TransportAuth {
  /** The issuer origin, without a trailing slash. */
  readonly issuer: string;
  /** The client id. */
  readonly clientId: string;
  /**
   * The headers of one request to a resource server: `authorization:
   * DPoP <access token>` and a fresh `dpop` proof for `method` and `url`
   * (with `ath`). An access token about to expire is refreshed first.
   * `{}` when signed out.
   *
   * @throws IdentityError `session_expired` when a needed refresh is refused
   */
  authorize(req: {
    method: string;
    url: string;
  }): Promise<Record<string, string>>;
  /**
   * Exchanges the refresh token for new tokens (the refresh token rotates).
   * Concurrent calls of this session share one request. With
   * `rejectedAccessToken`, nothing is sent when the stored access token is
   * already another one (a refresh that finished meanwhile).
   *
   * @throws IdentityError `session_expired` (tokens cleared) when identity
   * refuses the refresh token (`invalid_grant`, `invalid_client`) that is
   * still the stored one, or there is nothing to refresh. Any other failure
   * (`network_error`, `timeout`, 429, other 4xx, 5xx) keeps the tokens and
   * throws identity's error; the call can be retried.
   */
  refresh(rejectedAccessToken?: string): Promise<void>;
  /** Whether tokens are stored. */
  signedIn(): Promise<boolean>;
  /**
   * Forgets the tokens locally (no request; see `identity.signOut`). A
   * refresh still in flight is discarded and does not sign back in.
   */
  clear(): Promise<void>;
}

/** What only `@konfiqo/client/identity` uses: not part of {@link Session}. */
export interface SessionInternals {
  /** The `fetch` of the options (`undefined`: the global one). */
  fetch: typeof fetch | undefined;
  /** A DPoP proof without `ath` (token and sign-in endpoints). */
  proof(req: { method: string; url: string }): Promise<string>;
  /** Stores the tokens of an identity token response (a sign-in). */
  accept(response: unknown): Promise<void>;
  /** The stored tokens, or `null`. */
  tokens(): Promise<Tokens | null>;
}

const internals = new WeakMap<Session, SessionInternals>();

/** The internals of a session made by {@link createSession}. */
export function sessionInternals(session: Session): SessionInternals {
  const i = internals.get(session);
  if (!i) throw new TypeError('not a session made by createSession');
  return i;
}

/** The issuer origin of `issuer`, or a TypeError. */
export function issuerOrigin(issuer: string, who: string): string {
  let url: URL;
  try {
    url = new URL(issuer);
  } catch {
    throw new TypeError(`${who}: issuer must be an https URL`);
  }
  if (
    url.protocol !== 'https:' ||
    url.pathname !== '/' ||
    url.search !== '' ||
    url.hash !== '' ||
    url.username !== '' ||
    url.password !== ''
  ) {
    throw new TypeError(
      `${who}: issuer must be an https origin without a path, like https://id.acme.example`,
    );
  }
  return url.origin;
}

/** The tokens of an identity token response, or `invalid_response`. */
function tokensOf(response: unknown): Tokens {
  const r = (response ?? {}) as Record<string, unknown>;
  if (
    typeof r.access_token !== 'string' ||
    !r.access_token ||
    typeof r.refresh_token !== 'string' ||
    !r.refresh_token ||
    typeof r.expires_in !== 'number' ||
    !(r.expires_in > 0) ||
    typeof r.token_type !== 'string' ||
    r.token_type.toLowerCase() !== 'dpop'
  ) {
    throw new IdentityError(
      'invalid_response',
      200,
      'The token response is not a DPoP token set',
    );
  }
  return {
    accessToken: r.access_token,
    refreshToken: r.refresh_token,
    expiresAt: Date.now() + r.expires_in * 1000,
  };
}

const expired = () =>
  new IdentityError('session_expired', 401, 'The session has expired');

/** Identity refused the refresh token itself (not a throttle or an outage). */
const REFUSALS: ReadonlySet<string> = new Set([
  'invalid_grant',
  'invalid_client',
]);

/**
 * Creates an end-user {@link Session}.
 *
 * @throws TypeError when `issuer` is not an https origin or `clientId` is
 * empty.
 */
export function createSession(options: SessionOptions): Session {
  const issuer = issuerOrigin(options.issuer, 'createSession');
  const clientId = options.clientId?.trim();
  if (!clientId) throw new TypeError('createSession: clientId is required');
  const { tokenStore: store, dpop } = options;
  const { request } = createTransport({
    baseUrl: issuer,
    get fetch() {
      return options.fetch;
    },
    errors: identityErrors,
  });
  const tokenUrl = `${issuer}/oauth2/token`;
  let inflight: Promise<void> | null = null;
  // Bumped by every local write other than a refresh (clear, sign-in): a
  // refresh that started before one must not write its result.
  let generation = 0;

  /** Best effort: a refresh token nobody will store is revoked. */
  function discard(refreshToken: string): void {
    request(
      'POST',
      () => '/oauth2/revoke',
      {
        token: refreshToken,
        token_type_hint: 'refresh_token',
        client_id: clientId,
      },
      undefined,
      undefined,
      { form: true, emptyOk: true },
    ).catch(() => {});
  }

  async function runRefresh(rejected?: string): Promise<void> {
    const started = generation;
    const current = await store.get();
    if (!current) throw expired();
    if (rejected !== undefined && current.accessToken !== rejected) return;
    const sent = current.refreshToken;
    let response: unknown;
    try {
      response = await request(
        'POST',
        () => '/oauth2/token',
        {
          grant_type: 'refresh_token',
          refresh_token: sent,
          client_id: clientId,
        },
        undefined,
        {
          dpop: await createDpopProof(dpop, { method: 'POST', url: tokenUrl }),
        },
        { form: true },
      );
    } catch (e) {
      if (!(e instanceof IdentityError) || !REFUSALS.has(e.code)) throw e;
      // Refused: end the session only if the refused token is still the
      // stored one. Another tab or process sharing the store may have
      // rotated it meanwhile (the loser of that race is refused as a reuse).
      const now = await store.get();
      if (!now) throw expired();
      if (now.refreshToken !== sent) return;
      generation++;
      await store.clear();
      throw new IdentityError('session_expired', e.status, e.message, {
        cause: e,
      });
    }
    const next = tokensOf(response);
    const now = await store.get();
    if (generation !== started || now?.refreshToken !== sent) {
      // Cleared (signed out) or replaced while the refresh ran: keep what
      // is there now and drop the new tokens.
      discard(next.refreshToken);
      if (!now) throw expired();
      return;
    }
    await store.set(next);
  }

  const session: Session = {
    issuer,
    clientId,
    async authorize(req): Promise<Record<string, string>> {
      let tokens = await store.get();
      if (!tokens) return {};
      if (tokens.expiresAt - REFRESH_LEEWAY_MS <= Date.now()) {
        await session.refresh(tokens.accessToken);
        tokens = await store.get();
        if (!tokens) throw expired();
      }
      return {
        authorization: `DPoP ${tokens.accessToken}`,
        dpop: await createDpopProof(dpop, {
          ...req,
          accessToken: tokens.accessToken,
        }),
      };
    },
    refresh(rejected) {
      inflight ??= runRefresh(rejected).finally(() => {
        inflight = null;
      });
      return inflight;
    },
    async signedIn() {
      return (await store.get()) !== null;
    },
    async clear() {
      generation++;
      await store.clear();
    },
  };
  internals.set(session, {
    get fetch() {
      return options.fetch;
    },
    proof: (req) => createDpopProof(dpop, req),
    async accept(response) {
      const tokens = tokensOf(response);
      generation++;
      await store.set(tokens);
    },
    tokens: () => store.get(),
  });
  return session;
}
