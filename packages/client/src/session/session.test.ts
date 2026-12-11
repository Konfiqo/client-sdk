// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { KonfiqoError } from '../errors';
import { createTransport, type TransportErrors } from '../transport';
import { webCryptoDpopSigner } from './dpop';
import { IdentityError } from './errors';
import { createSession } from './session';
import { memoryTokenStore, type Tokens } from './token-store';
import {
  type Call,
  decodeJws,
  json,
  mockFetch,
  sha256b64url,
} from './test-helpers';

const ISSUER = 'https://id.acme.example';
const API = 'https://shop.acme.example';

const live = (n: number): Tokens => ({
  accessToken: `at-${n}`,
  refreshToken: `rt-${n}`,
  expiresAt: Date.now() + 10 * 60_000,
});

const tokenResponse = (n: number) =>
  json({
    access_token: `at-${n}`,
    refresh_token: `rt-${n}`,
    id_token: `id-${n}`,
    token_type: 'DPoP',
    expires_in: 900,
  });

class AreaError extends KonfiqoError {
  constructor(readonly status: number) {
    super(`area ${status}`);
  }
}
const areaErrors: TransportErrors = {
  aborted: () => new AreaError(-1),
  transport: () => new AreaError(0),
  response: (status) => new AreaError(status),
  invalidResponse: (status) => new AreaError(status),
};

async function setup(
  handler: Parameters<typeof mockFetch>[0],
  tokens: Tokens | null = live(1),
) {
  const store = memoryTokenStore();
  if (tokens) await store.set(tokens);
  const dpop = await webCryptoDpopSigner();
  const { fetch, calls } = mockFetch(handler);
  const session = createSession({
    issuer: ISSUER,
    clientId: 'app-1',
    tokenStore: store,
    dpop,
    fetch,
  });
  const transport = createTransport({
    baseUrl: API,
    fetch,
    errors: areaErrors,
    auth: session,
  });
  return { store, dpop, calls, session, transport };
}

const isToken = (url: string) => url === `${ISSUER}/oauth2/token`;

describe('Session.authorize', () => {
  it('adds a DPoP authorization and a proof bound to the token', async () => {
    const { session, dpop } = await setup(() => json({}));
    const headers = await session.authorize({
      method: 'GET',
      url: `${API}/v1/account?a=1`,
    });
    expect(headers.authorization).toBe('DPoP at-1');
    const { header, payload } = decodeJws(headers.dpop!);
    expect(header.typ).toBe('dpop+jwt');
    expect(header.jwk).toEqual(await dpop.publicJwk());
    expect(payload).toMatchObject({
      htm: 'GET',
      htu: `${API}/v1/account`,
      ath: sha256b64url('at-1'),
    });
  });

  it('adds nothing when signed out', async () => {
    const { session } = await setup(() => json({}), null);
    expect(await session.authorize({ method: 'GET', url: API })).toEqual({});
    expect(await session.signedIn()).toBe(false);
  });

  it('refreshes an expired access token first', async () => {
    const { session, calls } = await setup(() => tokenResponse(2), {
      ...live(1),
      expiresAt: Date.now() - 1,
    });
    const headers = await session.authorize({ method: 'GET', url: API });
    expect(headers.authorization).toBe('DPoP at-2');
    expect(calls.filter((c) => isToken(c.url))).toHaveLength(1);
  });
});

describe('Session.refresh', () => {
  it('rotates the stored refresh token with a DPoP proof and no ath', async () => {
    const { session, store, calls } = await setup(() => tokenResponse(2));
    const before = Date.now();
    await session.refresh();
    const stored = await store.get();
    expect(stored).toMatchObject({ accessToken: 'at-2', refreshToken: 'rt-2' });
    expect(stored!.expiresAt).toBeGreaterThanOrEqual(before + 900_000);
    const [call] = calls;
    expect(call!.method).toBe('POST');
    expect(call!.url).toBe(`${ISSUER}/oauth2/token`);
    expect(call!.headers['content-type']).toBe(
      'application/x-www-form-urlencoded',
    );
    expect(Object.fromEntries(new URLSearchParams(call!.body))).toEqual({
      grant_type: 'refresh_token',
      refresh_token: 'rt-1',
      client_id: 'app-1',
    });
    const { payload } = decodeJws(call!.headers.dpop!);
    expect(payload).toMatchObject({
      htm: 'POST',
      htu: `${ISSUER}/oauth2/token`,
    });
    expect(payload).not.toHaveProperty('ath');
  });

  it('clears the store and throws session_expired when refused', async () => {
    const { session, store } = await setup(() =>
      json(
        {
          error: 'invalid_grant',
          error_description: 'The refresh token is not valid',
        },
        400,
      ),
    );
    const err = await session.refresh().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(IdentityError);
    expect(err).toBeInstanceOf(KonfiqoError);
    expect((err as IdentityError).code).toBe('session_expired');
    expect(await store.get()).toBeNull();
    expect(await session.signedIn()).toBe(false);
  });

  it('keeps the tokens when identity cannot be reached', async () => {
    const { session, store } = await setup(() => {
      throw new TypeError('fetch failed');
    });
    const err = await session.refresh().catch((e: unknown) => e);
    expect((err as IdentityError).code).toBe('network_error');
    expect(await store.get()).toMatchObject({ refreshToken: 'rt-1' });
  });

  it('throws session_expired with nothing to refresh', async () => {
    const { session, calls } = await setup(() => tokenResponse(2), null);
    await expect(session.refresh()).rejects.toMatchObject({
      code: 'session_expired',
    });
    expect(calls).toHaveLength(0);
  });
});

describe('transport with a session', () => {
  it('refreshes once for concurrent 401s', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { transport, calls } = await setup(async (call) => {
      if (isToken(call.url)) {
        await gate;
        return tokenResponse(2);
      }
      return call.headers.authorization === 'DPoP at-2'
        ? json({ ok: call.url })
        : json({ error: 'invalid_token' }, 401);
    });
    const a = transport.request('GET', () => '/v1/a');
    const b = transport.request('GET', () => '/v1/b');
    // Both first attempts are refused before the refresh answers.
    await new Promise((r) => setTimeout(r, 10));
    release();
    expect(await Promise.all([a, b])).toEqual([
      { ok: `${API}/v1/a` },
      { ok: `${API}/v1/b` },
    ]);
    expect(calls.filter((c) => isToken(c.url))).toHaveLength(1);
    const resource = calls.filter((c) => !isToken(c.url));
    expect(resource).toHaveLength(4);
    // Each attempt carries its own proof, bound to the token it sends.
    const retried = resource.filter(
      (c) => c.headers.authorization === 'DPoP at-2',
    );
    expect(retried).toHaveLength(2);
    for (const c of retried) {
      expect(decodeJws(c.headers.dpop!).payload.ath).toBe(sha256b64url('at-2'));
    }
    expect(new Set(resource.map((c) => c.headers.dpop)).size).toBe(4);
  });

  it('does not refresh again for a 401 on a token already replaced', async () => {
    const { transport, session, calls } = await setup((call) =>
      isToken(call.url)
        ? tokenResponse(2)
        : call.headers.authorization === 'DPoP at-2'
          ? json({ ok: true })
          : json({ error: 'invalid_token' }, 401),
    );
    await session.refresh();
    await session.refresh('at-1');
    expect(calls.filter((c) => isToken(c.url))).toHaveLength(1);
    expect(await transport.request('GET', () => '/v1/a')).toEqual({ ok: true });
  });

  it('retries only once', async () => {
    let n = 1;
    const { transport, calls } = await setup((call) =>
      isToken(call.url)
        ? tokenResponse(++n)
        : json({ error: 'invalid_token' }, 401),
    );
    await expect(transport.request('GET', () => '/v1/a')).rejects.toEqual(
      new AreaError(401),
    );
    expect(calls.filter((c) => isToken(c.url))).toHaveLength(1);
    expect(calls.filter((c) => !isToken(c.url))).toHaveLength(2);
  });

  it('clears the store and throws session_expired when the refresh is refused', async () => {
    const { transport, store } = await setup((call) =>
      isToken(call.url)
        ? json({ error: 'invalid_grant', error_description: 'x' }, 400)
        : json({ error: 'invalid_token' }, 401),
    );
    await expect(transport.request('GET', () => '/v1/a')).rejects.toMatchObject(
      { code: 'session_expired' },
    );
    expect(await store.get()).toBeNull();
  });

  it('passes a 401 through without a session to refresh', async () => {
    const { transport, calls } = await setup(
      () => json({ error: 'not_signed_in' }, 401),
      null,
    );
    await expect(transport.request('GET', () => '/v1/a')).rejects.toEqual(
      new AreaError(401),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers).not.toHaveProperty('authorization');
  });
});

describe('createSession', () => {
  it('requires an https issuer origin', async () => {
    const opts = {
      clientId: 'c',
      tokenStore: memoryTokenStore(),
      dpop: await webCryptoDpopSigner(),
    };
    for (const issuer of [
      'http://id.acme.example',
      'https://id.acme.example/auth',
      'https://id.acme.example?x=1',
      'not a url',
    ]) {
      expect(() => createSession({ ...opts, issuer })).toThrow(TypeError);
    }
    expect(
      createSession({ ...opts, issuer: 'https://id.acme.example/' }).issuer,
    ).toBe('https://id.acme.example');
    expect(() =>
      createSession({ ...opts, clientId: '', issuer: ISSUER }),
    ).toThrow(TypeError);
  });

  it('clear() empties the store', async () => {
    const { session, store } = await setup(() => json({}));
    await session.clear();
    expect(await store.get()).toBeNull();
  });
});

/** A promise and the function that resolves it. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  return { open, opened };
}
const tick = () => new Promise((r) => setTimeout(r, 10));
const formOf = (body: string | undefined) =>
  Object.fromEntries(new URLSearchParams(body));

describe('refresh races', () => {
  it('the loser of a race between two sessions on one store keeps the winner tokens', async () => {
    const store = memoryTokenStore();
    await store.set(live(1));
    const winner = gate();
    const loser = gate();
    // Each session gets its own fetch, so which one wins does not depend on
    // which signs its DPoP proof first. Identity rotates rt-1 for `a`; the
    // second use, by `b`, is a reuse.
    const calls: Call[] = [];
    const fetchFor = (g: ReturnType<typeof gate>, answer: () => Response) =>
      mockFetch(async (call) => {
        calls.push(call);
        await g.opened;
        return answer();
      }).fetch;
    const make = async (fetch: typeof globalThis.fetch) =>
      createSession({
        issuer: ISSUER,
        clientId: 'app-1',
        tokenStore: store,
        dpop: await webCryptoDpopSigner(),
        fetch,
      });
    const a = await make(fetchFor(winner, () => tokenResponse(2)));
    const b = await make(
      fetchFor(loser, () =>
        json({ error: 'invalid_grant', error_description: 'x' }, 400),
      ),
    );
    const pa = a.refresh();
    const pb = b.refresh();
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls.map((c) => formOf(c.body).refresh_token)).toEqual([
      'rt-1',
      'rt-1',
    ]);
    winner.open();
    await pa;
    loser.open();
    await expect(pb).resolves.toBeUndefined();
    expect(await store.get()).toMatchObject({
      accessToken: 'at-2',
      refreshToken: 'rt-2',
    });
  });

  it('stays signed out when cleared during a refresh, and revokes the new token', async () => {
    const g = gate();
    const { session, store, calls } = await setup(async (call) => {
      if (call.url === `${ISSUER}/oauth2/revoke`) return json({});
      await g.opened;
      return tokenResponse(2);
    });
    const p = session.refresh().catch((e: unknown) => e);
    await tick();
    await session.clear();
    g.open();
    expect(await p).toMatchObject({ code: 'session_expired' });
    expect(await store.get()).toBeNull();
    await tick();
    const revoke = calls.find((c) => c.url === `${ISSUER}/oauth2/revoke`);
    expect(formOf(revoke?.body)).toMatchObject({ token: 'rt-2' });
  });

  it('clears on invalid_grant when the refused token is still stored', async () => {
    const { session, store } = await setup(() =>
      json({ error: 'invalid_grant', error_description: 'x' }, 400),
    );
    await expect(session.refresh()).rejects.toMatchObject({
      code: 'session_expired',
      status: 400,
    });
    expect(await store.get()).toBeNull();
  });

  it('keeps the tokens on a 429 or another 4xx and throws a retryable error', async () => {
    for (const [status, body] of [
      [429, { error: 'slow_down', error_description: 'x' }],
      [400, { error: 'invalid_dpop_proof', message: 'x' }],
      [400, { error: 'invalid_request', error_description: 'x' }],
    ] as const) {
      const { session, store } = await setup(() => json(body, status));
      const err = await session.refresh().catch((e: unknown) => e);
      expect(err).toBeInstanceOf(IdentityError);
      expect(err).toMatchObject({ code: body.error, status });
      expect(await store.get()).toMatchObject({ refreshToken: 'rt-1' });
    }
  });
});

describe('401 retry', () => {
  const challenge = () =>
    new Response(null, {
      status: 401,
      headers: { 'www-authenticate': 'DPoP error="invalid_token"' },
    });

  for (const [name, refused] of [
    ['a DPoP challenge', challenge],
    ['not_signed_in', () => json({ error: 'not_signed_in' }, 401)],
    ['invalid_token', () => json({ error: 'invalid_token' }, 401)],
  ] as const) {
    it(`retries after a refresh on ${name}`, async () => {
      const { transport, calls } = await setup((call) =>
        isToken(call.url)
          ? tokenResponse(2)
          : call.headers.authorization === 'DPoP at-2'
            ? json({ ok: true })
            : refused(),
      );
      expect(await transport.request('POST', () => '/v1/a', {})).toEqual({
        ok: true,
      });
      expect(calls.filter((c) => isToken(c.url))).toHaveLength(1);
    });
  }

  it('surfaces any other 401 without a refresh', async () => {
    const { transport, calls } = await setup((call) =>
      isToken(call.url)
        ? tokenResponse(2)
        : json({ error: 'unauthorized', message: 'wrong key' }, 401),
    );
    await expect(transport.request('POST', () => '/v1/a', {})).rejects.toEqual(
      new AreaError(401),
    );
    expect(calls).toHaveLength(1);
  });
});

describe('Session surface', () => {
  it('exposes only the session interface', async () => {
    const { session } = await setup(() => json({}));
    expect(Object.keys(session).sort()).toEqual([
      'authorize',
      'clear',
      'clientId',
      'issuer',
      'refresh',
      'signedIn',
    ]);
  });
});
