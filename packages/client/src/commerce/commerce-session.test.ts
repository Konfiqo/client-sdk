// @vitest-environment node
import { describe, expect, expectTypeOf, it } from 'vitest';
import { webCryptoDpopSigner } from '../session/dpop';
import { createSession, type Session } from '../session/session';
import { memoryTokenStore } from '../session/token-store';
import {
  type Call,
  decodeJws,
  json,
  mockFetch,
  sha256b64url,
} from '../session/test-helpers';
import {
  createStorefrontClient,
  type Store,
  type StoreIdentity,
  type StorefrontClient,
} from './index';

const ISSUER = 'https://id.acme.example';
const BASE = 'https://shop.acme.example/api';
const PK = 'pk_live_abc';
const HASH = 'a'.repeat(64);

const account = {
  email: 'a@acme.example',
  name: null,
  surname: null,
  phone: null,
  savedAddresses: [],
  orders: [],
};

async function setup(
  handler: (call: Call) => Response | Promise<Response>,
  signedIn = true,
) {
  const store = memoryTokenStore();
  if (signedIn) {
    await store.set({
      accessToken: 'at-1',
      refreshToken: 'rt-1',
      expiresAt: Date.now() + 900_000,
    });
  }
  const { fetch, calls } = mockFetch(handler);
  const session = createSession({
    issuer: ISSUER,
    clientId: 'app-1',
    tokenStore: store,
    dpop: await webCryptoDpopSigner(),
    fetch,
  });
  const client = createStorefrontClient({
    baseUrl: BASE,
    publishableKey: PK,
    session,
    fetch,
  });
  return { client, calls, store, session };
}

describe('commerce client with a session', () => {
  it('signs account.get with authorization and a dpop proof for its url', async () => {
    const { client, calls } = await setup(() => json(account));
    await expect(client.account.get(2)).resolves.toEqual(account);
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.url).toBe(`${BASE}/v1/account?page=2`);
    expect(call.headers.authorization).toBe('DPoP at-1');
    expect(call.headers['x-konfiqo-publishable-key']).toBe(PK);
    const { header, payload } = decodeJws(call.headers.dpop!);
    expect(header.typ).toBe('dpop+jwt');
    expect(payload.htm).toBe('GET');
    expect(payload.htu).toBe(`${BASE}/v1/account`);
    expect(payload.ath).toBe(sha256b64url('at-1'));
  });

  it('signs updateProfile, saveAddresses and carts.checkout', async () => {
    const { client, calls } = await setup((call) => {
      if (call.url.endsWith('/profile'))
        return new Response(null, { status: 204 });
      if (call.url.endsWith('/addresses')) return json({ addresses: [] });
      return json({ presentation: 'closed', page: 'paid' });
    });
    await client.account.updateProfile({
      name: 'Ada',
      surname: 'Y',
      phone: '05551112233',
    });
    await client.account.saveAddresses([]);
    await client.carts.checkout('c1', { agreementsHash: HASH });
    expect(calls.map((c) => [c.method, c.headers.authorization])).toEqual([
      ['PUT', 'DPoP at-1'],
      ['PUT', 'DPoP at-1'],
      ['POST', 'DPoP at-1'],
    ]);
    for (const c of calls) {
      const { payload } = decodeJws(c.headers.dpop!);
      expect(payload.htu).toBe(c.url);
      expect(payload.htm).toBe(c.method);
    }
  });

  it('does not sign catalog and cart calls', async () => {
    const { client, calls } = await setup(() =>
      json({ items: [], page: 1, pageSize: 20, total: 0 }),
    );
    await client.products.list();
    expect(calls[0]?.headers.authorization).toBeUndefined();
    expect(calls[0]?.headers.dpop).toBeUndefined();
  });

  it('refreshes once and retries a 401 not_signed_in', async () => {
    let accountCalls = 0;
    const { client, calls, store } = await setup((call) => {
      if (call.url === `${ISSUER}/oauth2/token`) {
        return json({
          access_token: 'at-2',
          refresh_token: 'rt-2',
          token_type: 'DPoP',
          expires_in: 900,
        });
      }
      accountCalls++;
      return accountCalls === 1
        ? json(
            {
              statusCode: 401,
              error: 'not_signed_in',
              message: 'Sign in to continue',
            },
            401,
          )
        : json(account);
    });
    await expect(client.account.get()).resolves.toEqual(account);
    expect(calls.map((c) => c.headers.authorization ?? c.url)).toEqual([
      'DPoP at-1',
      `${ISSUER}/oauth2/token`,
      'DPoP at-2',
    ]);
    expect((await store.get())?.accessToken).toBe('at-2');
  });

  it('signed out: sends no authorization and surfaces not_signed_in', async () => {
    const { client, calls } = await setup(
      () => json({ statusCode: 401, error: 'not_signed_in' }, 401),
      false,
    );
    await expect(client.account.get()).rejects.toMatchObject({
      code: 'not_signed_in',
      status: 401,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers.authorization).toBeUndefined();
  });
});

describe('commerce client without a session (cookie mode)', () => {
  it('sends account calls without credentials mode or authorization', async () => {
    const inits: RequestInit[] = [];
    const client = createStorefrontClient({
      baseUrl: '/api',
      publishableKey: PK,
      fetch: (async (_url: string, init: RequestInit) => {
        inits.push(init);
        return json(account);
      }) as unknown as typeof fetch,
    });
    await client.account.get();
    expect(inits[0]?.credentials).toBeUndefined();
    expect(
      (inits[0]?.headers as Record<string, string>).authorization,
    ).toBeUndefined();
  });
});

describe('types', () => {
  it('removed the commerce email-code sign-in', () => {
    type AccountApi = StorefrontClient['account'];
    expectTypeOf<AccountApi>().not.toHaveProperty('requestCode');
    expectTypeOf<AccountApi>().not.toHaveProperty('signIn');
    expectTypeOf<AccountApi>().not.toHaveProperty('signOut');
  });

  it('takes a session and types Store.identity and a nullable email', () => {
    expectTypeOf<
      Parameters<typeof createStorefrontClient>[0]['session']
    >().toEqualTypeOf<Session | undefined>();
    expectTypeOf<Store['identity']>().toEqualTypeOf<StoreIdentity | null>();
    expectTypeOf<StoreIdentity>().toEqualTypeOf<{
      issuer: string;
      clientId: string;
    }>();
    expectTypeOf<
      Awaited<ReturnType<StorefrontClient['account']['get']>>['email']
    >().toEqualTypeOf<string | null>();
  });
});

describe('store.get', () => {
  it('keeps identity, and reads an absent one as null', async () => {
    const identity = { issuer: ISSUER, clientId: 'web-1' };
    const withIdentity = await setup(() => json({ name: 'S', identity }));
    expect((await withIdentity.client.store.get()).identity).toEqual(identity);
    const without = await setup(() => json({ name: 'S' }));
    expect((await without.client.store.get()).identity).toBeNull();
  });

  it('normalizes the issuer to an https origin', async () => {
    const get = async (issuer: unknown) =>
      (
        await (
          await setup(() =>
            json({ name: 'S', identity: { issuer, clientId: 'c' } }),
          )
        ).client.store.get()
      ).identity;
    expect((await get('id.acme.example'))?.issuer).toBe(ISSUER);
    expect((await get(ISSUER))?.issuer).toBe(ISSUER);
    expect(await get('http://id.acme.example')).toBeNull();
    expect(await get('id.acme.example/path')).toBeNull();
    expect(await get('https://id.acme.example/path')).toBeNull();
    expect(await get('not a host')).toBeNull();
    expect(await get('')).toBeNull();
  });

  it('serves an issuer createSession accepts', async () => {
    const { client } = await setup(() =>
      json({
        name: 'S',
        identity: { issuer: 'id.acme.example', clientId: 'c' },
      }),
    );
    const identity = (await client.store.get()).identity!;
    const session = createSession({
      issuer: identity.issuer,
      clientId: identity.clientId,
      tokenStore: memoryTokenStore(),
      dpop: await webCryptoDpopSigner(),
    });
    expect(session.issuer).toBe(ISSUER);
  });
});
