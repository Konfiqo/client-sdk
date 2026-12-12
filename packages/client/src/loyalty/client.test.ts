// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { webCryptoDpopSigner } from '../session/dpop';
import { createSession, type Session } from '../session/session';
import { memoryTokenStore } from '../session/token-store';
import { type Call, json, mockFetch } from '../session/test-helpers';
import {
  LoyaltyError,
  createLoyaltyClient,
  type LoyaltySummary,
} from './index';

const BASE = 'https://gateway.konfiqo.com';
const SUMMARY: LoyaltySummary = {
  balance: 120,
  pending: 0,
  expiringSoon: { points: 10, by: '2027-01-01T00:00:00Z' },
  tier: { name: 'silver', label: 'Silver' },
  nextTier: { name: 'gold', pointsToGo: 80 },
  program: { currency: 'TRY' },
};

function fakeSession(signedIn = true) {
  const refresh = vi.fn(async () => {});
  const session = {
    issuer: 'https://id.acme.example',
    clientId: 'app',
    authorize: async () => ({ authorization: 'DPoP t', dpop: 'p' }),
    refresh,
    signedIn: async () => signedIn,
  } as unknown as Session;
  return { session, refresh };
}

function setup(
  handler: (call: Call) => Response | Promise<Response>,
  opts: { signedIn?: boolean; baseUrl?: string } = {},
) {
  const { fetch, calls } = mockFetch(handler);
  const { session, refresh } = fakeSession(opts.signedIn ?? true);
  const loyalty = createLoyaltyClient({
    session,
    fetch,
    baseUrl: opts.baseUrl,
  });
  return { loyalty, calls, refresh };
}

const err = (code: number, key: string, status: number) =>
  json({ error: { code, key } }, status);

describe('me()', () => {
  it('GETs /v1/loyalty/me with the session headers', async () => {
    const { loyalty, calls } = setup(() => json(SUMMARY));
    expect(await loyalty.me()).toEqual(SUMMARY);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`${BASE}/v1/loyalty/me`);
    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.headers.authorization).toBe('DPoP t');
    expect(calls[0]!.headers.dpop).toBe('p');
  });

  it('returns null on 404 with code 120103001 (loyalty not set up)', async () => {
    const { loyalty } = setup(() => err(120103001, 'not_found', 404));
    expect(await loyalty.me()).toBeNull();
  });

  it('throws on a gateway 404 (110303001)', async () => {
    const { loyalty } = setup(() => err(110303001, 'not_found', 404));
    await expect(loyalty.me()).rejects.toMatchObject({
      name: 'LoyaltyError',
      key: 'not_found',
      code: 110303001,
      status: 404,
    });
  });

  it('throws http_error on a 404 without a body', async () => {
    const { loyalty } = setup(() => new Response(null, { status: 404 }));
    await expect(loyalty.me()).rejects.toMatchObject({
      key: 'http_error',
      code: 210105003,
      status: 404,
    });
  });

  it('a non-JSON 502 is http_error, status 502, code 210105003', async () => {
    const { loyalty } = setup(
      () => new Response('<html>bad gateway</html>', { status: 502 }),
    );
    const e = await loyalty.me().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(LoyaltyError);
    expect(e).toMatchObject({
      key: 'http_error',
      status: 502,
      code: 210105003,
    });
  });

  it('passes unknown movement-like fields through untouched', async () => {
    const body = { ...SUMMARY, future: { x: 1 } };
    const { loyalty } = setup(() => json(body));
    expect(await loyalty.me()).toEqual(body);
  });

  it('a 401 with WWW-Authenticate: DPoP is retried once after refresh', async () => {
    let n = 0;
    const { loyalty, calls, refresh } = setup(() =>
      n++ === 0
        ? new Response(
            JSON.stringify({
              error: { code: 110102001, key: 'unauthorized' },
            }),
            { status: 401, headers: { 'www-authenticate': 'DPoP' } },
          )
        : json(SUMMARY),
    );
    expect(await loyalty.me()).toEqual(SUMMARY);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
  });

  it('a real session refreshes once on a DPoP 401, then succeeds', async () => {
    const dpop = await webCryptoDpopSigner();
    const store = memoryTokenStore();
    await store.set({
      accessToken: 'at-1',
      refreshToken: 'rt-1',
      expiresAt: Date.now() + 600_000,
    });
    let gatewayCalls = 0;
    const { fetch, calls } = mockFetch((call) => {
      if (call.url === 'https://id.acme.example/oauth2/token') {
        return json({
          access_token: 'at-2',
          refresh_token: 'rt-2',
          token_type: 'DPoP',
          expires_in: 900,
        });
      }
      return gatewayCalls++ === 0
        ? new Response(
            JSON.stringify({ error: { code: 110102001, key: 'unauthorized' } }),
            { status: 401, headers: { 'www-authenticate': 'DPoP' } },
          )
        : json(SUMMARY);
    });
    const session = createSession({
      issuer: 'https://id.acme.example',
      clientId: 'app',
      tokenStore: store,
      dpop,
      fetch,
    });
    const loyalty = createLoyaltyClient({ session, fetch });
    expect(await loyalty.me()).toEqual(SUMMARY);
    const refreshes = calls.filter((c) => c.url.endsWith('/oauth2/token'));
    expect(refreshes).toHaveLength(1);
    expect(refreshes[0]!.body).toContain('refresh_token=rt-1');
    const gateway = calls.filter((c) => c.url === `${BASE}/v1/loyalty/me`);
    expect(gateway).toHaveLength(2);
    expect(gateway[0]!.headers.authorization).toBe('DPoP at-1');
    expect(gateway[1]!.headers.authorization).toBe('DPoP at-2');
  });

  it('a customer without an account gets zeros and tier null', async () => {
    const none = {
      balance: 0,
      pending: 0,
      expiringSoon: { points: 0, by: null },
      tier: null,
      nextTier: { name: 'silver', pointsToGo: 100 },
      program: { currency: null },
    } satisfies LoyaltySummary;
    const { loyalty } = setup(() => json(none));
    expect(await loyalty.me()).toEqual(none);
  });

  it('a tier without a label is label null', async () => {
    const body = {
      ...SUMMARY,
      tier: { name: 'silver', label: null },
    } satisfies LoyaltySummary;
    const { loyalty } = setup(() => json(body));
    expect((await loyalty.me())?.tier).toEqual({ name: 'silver', label: null });
  });
});

describe('movements()', () => {
  const page = {
    items: [
      { type: 'earn', points: 5, occurredAt: '2026-12-01T00:00:00Z' },
      { type: 'teleport', points: 1, occurredAt: 'x', extra: true },
    ],
    nextCursor: null,
  };

  it('requests ?limit=5&cursor=a%2Fb', async () => {
    const { loyalty, calls } = setup(() => json(page));
    expect(await loyalty.movements({ limit: 5, cursor: 'a/b' })).toEqual(page);
    expect(calls[0]!.url).toBe(
      `${BASE}/v1/loyalty/me/movements?limit=5&cursor=a%2Fb`,
    );
  });

  it('sends no query without params', async () => {
    const { loyalty, calls } = setup(() => json(page));
    await loyalty.movements();
    expect(calls[0]!.url).toBe(`${BASE}/v1/loyalty/me/movements`);
  });

  it.each([0, 51, 2.5, NaN])('refuses limit %s before any fetch', async (n) => {
    const { loyalty, calls } = setup(() => json(page));
    await expect(loyalty.movements({ limit: n })).rejects.toBeInstanceOf(
      TypeError,
    );
    expect(calls).toHaveLength(0);
  });

  it('throws LoyaltyError with the wire code (invalid_limit)', async () => {
    const { loyalty } = setup(() => err(120101001, 'invalid_limit', 400));
    await expect(loyalty.movements()).rejects.toMatchObject({
      key: 'invalid_limit',
      code: 120101001,
      status: 400,
    });
  });
});

describe('client', () => {
  it('signed-out calls throw not_signed_in without fetching', async () => {
    const { loyalty, calls } = setup(() => json(SUMMARY), { signedIn: false });
    for (const p of [loyalty.me(), loyalty.movements()]) {
      await expect(p).rejects.toMatchObject({
        name: 'LoyaltyError',
        key: 'not_signed_in',
        status: 0,
        code: 210102002,
      });
    }
    expect(calls).toHaveLength(0);
  });

  it('strips the trailing slash of baseUrl', async () => {
    const { loyalty, calls } = setup(() => json(SUMMARY), {
      baseUrl: 'https://gw.example/',
    });
    expect(loyalty.baseUrl).toBe('https://gw.example');
    await loyalty.me();
    expect(calls[0]!.url).toBe('https://gw.example/v1/loyalty/me');
  });

  it('throws TypeError without a session', () => {
    expect(() => createLoyaltyClient({} as never)).toThrow(TypeError);
  });
});
