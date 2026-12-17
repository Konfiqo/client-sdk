// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { Session } from '../session/session';
import { type Call, json, mockFetch } from '../session/test-helpers';
import {
  WalletError,
  createWalletClient,
  type TopupBuyer,
  type WalletSummary,
} from './index';

const BASE = 'https://gateway.konfiqo.com';
const SUMMARY: WalletSummary = {
  mainMinor: 5000,
  bonusMinor: 500,
  heldMinor: 0,
  availableMinor: 5500,
  currency: 'TRY',
  bonusExpiringSoon: { amountMinor: 0, by: null },
  limits: {
    topupMinMinor: 1000,
    topupMaxMinor: 50000,
    dailyTopupMaxMinor: null,
    maxBalanceMinor: null,
    presetAmountsMinor: [5000, 10000],
  },
  issuerName: 'Club',
};
const BUYER: TopupBuyer = {
  name: 'Ada',
  surname: 'Lovelace',
  gsmNumber: '05321234567',
  identityNumber: '10000000146',
  email: 'ada@example.com',
  address: 'Somewhere 1',
  city: 'Istanbul',
};
const STARTED = {
  id: 't1',
  state: 'pending',
  returnUrl: 'https://s.example/r?topup=t1&status=ok',
  failureReturnUrl: 'https://s.example/r?topup=t1&status=failed',
  presentation: 'redirect',
  url: 'https://pay.example/x',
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
  opts: { signedIn?: boolean } = {},
) {
  const { fetch, calls } = mockFetch(handler);
  const { session, refresh } = fakeSession(opts.signedIn ?? true);
  const wallet = createWalletClient({ session, fetch });
  return { wallet, calls, refresh };
}

const err = (code: number, key: string, status: number) =>
  json({ error: { code, key } }, status);

describe('me()', () => {
  it('GETs /v1/wallet/me with the session headers', async () => {
    const { wallet, calls } = setup(() => json(SUMMARY));
    expect(await wallet.me()).toEqual(SUMMARY);
    expect(calls[0]!.url).toBe(`${BASE}/v1/wallet/me`);
    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.headers.authorization).toBe('DPoP t');
    expect(calls[0]!.headers.dpop).toBe('p');
  });

  it('not_enabled_maps_to_wallet_error', async () => {
    const { wallet } = setup(() => err(190103001, 'wallet_not_enabled', 404));
    await expect(wallet.me()).rejects.toMatchObject({
      name: 'WalletError',
      key: 'wallet_not_enabled',
      code: 190103001,
      status: 404,
    });
  });

  it('signed out: not_signed_in without a request', async () => {
    const { wallet, calls } = setup(() => json(SUMMARY), { signedIn: false });
    await expect(wallet.me()).rejects.toMatchObject({ key: 'not_signed_in' });
    expect(calls).toHaveLength(0);
  });

  it('a non-JSON 502 is http_error with the SDK code', async () => {
    const { wallet } = setup(() => new Response('<html>', { status: 502 }));
    const e = await wallet.me().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(WalletError);
    expect(e).toMatchObject({
      key: 'http_error',
      status: 502,
      code: 210105003,
    });
  });

  it('a DPoP 401 is retried once after refresh', async () => {
    let n = 0;
    const { wallet, calls, refresh } = setup(() =>
      n++ === 0
        ? new Response(
            JSON.stringify({ error: { code: 190102001, key: 'unauthorized' } }),
            { status: 401, headers: { 'www-authenticate': 'DPoP' } },
          )
        : json(SUMMARY),
    );
    expect(await wallet.me()).toEqual(SUMMARY);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
  });
});

describe('movements()', () => {
  const page = {
    items: [
      {
        id: 'm1',
        type: 'topup',
        amountMinor: 5000,
        mainMinor: 5000,
        bonusMinor: 0,
        balanceAfterMinor: 5000,
        receiptNo: 'W0000000001',
        createdAt: '2026-12-01T00:00:00Z',
      },
    ],
    nextCursor: null,
  };

  it('requests all filters, encoded', async () => {
    const { wallet, calls } = setup(() => json(page));
    expect(
      await wallet.movements({
        limit: 5,
        cursor: 'a/b',
        type: 'topup',
        from: '2026-12-01T00:00:00Z',
        to: '2026-12-31T00:00:00Z',
      }),
    ).toEqual(page);
    const u = new URL(calls[0]!.url);
    expect(u.pathname).toBe('/v1/wallet/me/movements');
    expect(Object.fromEntries(u.searchParams)).toEqual({
      limit: '5',
      cursor: 'a/b',
      type: 'topup',
      from: '2026-12-01T00:00:00Z',
      to: '2026-12-31T00:00:00Z',
    });
  });

  it('no params: no query string', async () => {
    const { wallet, calls } = setup(() => json(page));
    await wallet.movements();
    expect(calls[0]!.url).toBe(`${BASE}/v1/wallet/me/movements`);
  });

  it.each([0, 51, 1.5, NaN])(
    'rejects limit %s with TypeError',
    async (limit) => {
      const { wallet, calls } = setup(() => json(page));
      await expect(wallet.movements({ limit })).rejects.toBeInstanceOf(
        TypeError,
      );
      expect(calls).toHaveLength(0);
    },
  );

  it('maps invalid_cursor', async () => {
    const { wallet } = setup(() => err(190101006, 'invalid_cursor', 400));
    await expect(wallet.movements({ cursor: 'x' })).rejects.toMatchObject({
      key: 'invalid_cursor',
      code: 190101006,
    });
  });
});

describe('movement(id)', () => {
  it('GETs the receipt, id encoded', async () => {
    const body = { id: 'm 1', reference: { kind: 'topup' }, issuerName: 'C' };
    const { wallet, calls } = setup(() => json(body));
    expect(await wallet.movement('m 1')).toEqual(body);
    expect(calls[0]!.url).toBe(`${BASE}/v1/wallet/me/movements/m%201`);
  });

  it('404 is movement_not_found', async () => {
    const { wallet } = setup(() => err(190103003, 'movement_not_found', 404));
    await expect(wallet.movement('x')).rejects.toMatchObject({
      key: 'movement_not_found',
    });
  });
});

describe('startTopup()', () => {
  it('start_topup_sends_idempotency_key', async () => {
    const { wallet, calls } = setup(() => json(STARTED, 201));
    expect(
      await wallet.startTopup({
        amountMinor: 5000,
        buyer: BUYER,
        idempotencyKey: 'my-key-1',
      }),
    ).toEqual(STARTED);
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url).toBe(`${BASE}/v1/wallet/me/topups`);
    expect(calls[0]!.headers['idempotency-key']).toBe('my-key-1');
    expect(calls[0]!.headers['content-type']).toBe('application/json');
    expect(JSON.parse(calls[0]!.body as string)).toEqual({
      amountMinor: 5000,
      buyer: BUYER,
    });
  });

  it('generates a UUID key when none is given, new per call', async () => {
    const { wallet, calls } = setup(() => json(STARTED, 201));
    await wallet.startTopup({ amountMinor: 5000, buyer: BUYER });
    await wallet.startTopup({ amountMinor: 5000, buyer: BUYER });
    const [a, b] = calls.map((c) => c.headers['idempotency-key']);
    expect(a).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(b).not.toBe(a);
  });

  it('works without crypto.randomUUID (React Native)', async () => {
    const real = globalThis.crypto.randomUUID;
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      value: undefined,
      configurable: true,
    });
    try {
      const { wallet, calls } = setup(() => json(STARTED, 201));
      await wallet.startTopup({ amountMinor: 5000, buyer: BUYER });
      expect(calls[0]!.headers['idempotency-key']).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    } finally {
      Object.defineProperty(globalThis.crypto, 'randomUUID', {
        value: real,
        configurable: true,
      });
    }
  });

  it('start_topup_retry_reuses_the_key', async () => {
    let n = 0;
    const { wallet, calls } = setup(() =>
      n++ === 0
        ? new Response(
            JSON.stringify({ error: { code: 190102001, key: 'unauthorized' } }),
            { status: 401, headers: { 'www-authenticate': 'DPoP' } },
          )
        : json(STARTED, 201),
    );
    await wallet.startTopup({ amountMinor: 5000, buyer: BUYER });
    expect(calls).toHaveLength(2);
    expect(calls[1]!.headers['idempotency-key']).toBe(
      calls[0]!.headers['idempotency-key'],
    );
    expect(calls[0]!.headers['idempotency-key']).toBeTruthy();
  });

  it.each([0, -1, 1.5, NaN])('rejects amountMinor %s', async (amountMinor) => {
    const { wallet, calls } = setup(() => json(STARTED, 201));
    await expect(
      wallet.startTopup({ amountMinor, buyer: BUYER }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(calls).toHaveLength(0);
  });

  it('maps a limit refusal', async () => {
    const { wallet } = setup(() => err(190106001, 'daily_topup_limit', 422));
    await expect(
      wallet.startTopup({ amountMinor: 5000, buyer: BUYER }),
    ).rejects.toMatchObject({ key: 'daily_topup_limit', status: 422 });
  });

  it('signed out: not_signed_in without a request', async () => {
    const { wallet, calls } = setup(() => json(STARTED), { signedIn: false });
    await expect(
      wallet.startTopup({ amountMinor: 5000, buyer: BUYER }),
    ).rejects.toMatchObject({ key: 'not_signed_in' });
    expect(calls).toHaveLength(0);
  });
});

describe('topup(id)', () => {
  it('GETs one top-up', async () => {
    const body = {
      id: 't1',
      amountMinor: 5000,
      state: 'settled',
      createdAt: '2026-12-01T00:00:00Z',
      settledAt: '2026-12-01T00:01:00Z',
    };
    const { wallet, calls } = setup(() => json(body));
    expect(await wallet.topup('t1')).toEqual(body);
    expect(calls[0]!.url).toBe(`${BASE}/v1/wallet/me/topups/t1`);
  });

  it('404 is topup_not_found', async () => {
    const { wallet } = setup(() => err(190103002, 'topup_not_found', 404));
    await expect(wallet.topup('x')).rejects.toMatchObject({
      key: 'topup_not_found',
    });
  });
});
