import { describe, expect, it, vi } from 'vitest';
import {
  StorefrontError,
  createStorefrontClient,
  isStorefrontError,
  type AnyStorefrontError,
  type CheckoutResult,
} from './index';

const BASE = 'https://api.example.test';

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function setup(respond: () => Response | Promise<Response>) {
  const calls: { url: string; method: string; headers: unknown }[] = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: init?.method ?? 'GET',
        headers: init?.headers,
      });
      return respond();
    },
  );
  const client = createStorefrontClient({
    baseUrl: BASE,
    publishableKey: 'pk_live_abc',
    fetch: fetchMock as unknown as typeof fetch,
  });
  return { client, calls };
}

async function rejection(p: Promise<unknown>): Promise<AnyStorefrontError> {
  try {
    await p;
  } catch (e) {
    if (isStorefrontError(e)) return e;
    throw e;
  }
  throw new Error('expected a rejection');
}

describe('numeric error codes', () => {
  it('parses { error: { code, key } } into code=key and numericCode', async () => {
    const { client } = setup(() =>
      json(404, { error: { code: 140303001, key: 'order_not_found' } }),
    );
    const e = await rejection(client.orders.get('o', 't'));
    expect(e.code).toBe('order_not_found');
    expect(e.numericCode).toBe(140303001);
    expect(e.status).toBe(404);
  });

  it('keeps the extras of a coded body', async () => {
    const { client } = setup(() =>
      json(409, {
        error: { code: 140204002, key: 'out_of_stock' },
        variantIds: ['v1'],
      }),
    );
    const e = await rejection(client.orders.get('o', 't'));
    expect(e.code).toBe('out_of_stock');
    expect(e.numericCode).toBe(140204002);
    expect(e.is('out_of_stock') && e.details.variantIds).toEqual(['v1']);
  });

  it('reads a legacy string body with no number', async () => {
    const { client } = setup(() => json(404, { error: 'order_not_found' }));
    const e = await rejection(client.orders.get('o', 't'));
    expect(e.code).toBe('order_not_found');
    expect(e.numericCode).toBeNull();
  });

  it('parses too_many_orders (429) as a known code', async () => {
    const { client } = setup(() =>
      json(429, { error: { code: 140206003, key: 'too_many_orders' } }),
    );
    const e = await rejection(client.orders.get('o', 't'));
    expect(e.code).toBe('too_many_orders');
    expect(e.numericCode).toBe(140206003);
  });

  it('keeps the number on throttles, generic answers and unknown keys', async () => {
    const throttled = await rejection(
      setup(() =>
        json(429, { error: { code: 140006001, key: 'rate_limited' } }),
      ).client.orders.get('o', 't'),
    );
    expect([throttled.code, throttled.numericCode]).toEqual([
      'rate_limited',
      140006001,
    ]);

    const generic = await rejection(
      setup(() =>
        json(500, { error: { code: 140009001, key: 'internal_error' } }),
      ).client.orders.get('o', 't'),
    );
    expect([generic.code, generic.numericCode]).toEqual([
      'internal_error',
      140009001,
    ]);

    const unauthorized = await rejection(
      setup(() =>
        json(401, { error: { code: 140002001, key: 'unauthorized' } }),
      ).client.orders.get('o', 't'),
    );
    expect([unauthorized.code, unauthorized.numericCode]).toEqual([
      'unauthorized',
      140002001,
    ]);

    const unknown = await rejection(
      setup(() =>
        json(400, { error: { code: 149999001, key: 'brand_new' } }),
      ).client.orders.get('o', 't'),
    );
    expect(unknown.code).toBe('unknown_error');
    expect(unknown.numericCode).toBe(149999001);
    expect(unknown.is('unknown_error') && unknown.details.error).toBe(
      'brand_new',
    );
  });

  it.each([
    ['forbidden', 403, 140002002],
    ['not_found', 404, 140003001],
    ['service_unavailable', 503, 140005001],
    ['too_many_failures', 429, 140006002],
  ])('keeps the generic key %s as the code', async (key, status, num) => {
    const e = await rejection(
      setup(() =>
        json(status, { error: { code: num, key } }),
      ).client.orders.get('o', 't'),
    );
    expect([e.code, e.numericCode]).toEqual([key, num]);
  });

  it('falls back to the SDK code when the body has no number', async () => {
    const throttled = await rejection(
      setup(() => json(429, { message: 'slow down' })).client.orders.get(
        'o',
        't',
      ),
    );
    expect([throttled.code, throttled.numericCode]).toEqual([
      'rate_limited',
      210106001,
    ]);

    const unknown = await rejection(
      setup(() => json(400, { error: 'brand_new' })).client.orders.get(
        'o',
        't',
      ),
    );
    expect([unknown.code, unknown.numericCode]).toEqual([
      'unknown_error',
      210105004,
    ]);

    const bare401 = await rejection(
      setup(() => json(401, {})).client.orders.get('o', 't'),
    );
    expect([bare401.code, bare401.numericCode]).toEqual([
      'unauthorized',
      210102001,
    ]);

    const legacy = await rejection(
      setup(() => json(404, { error: 'order_not_found' })).client.orders.get(
        'o',
        't',
      ),
    );
    expect(legacy.numericCode).toBeNull();
  });

  it('gives SDK-own errors their 21 codes', async () => {
    const net = await rejection(
      setup(() =>
        Promise.reject(new TypeError('fetch failed')),
      ).client.orders.get('o', 't'),
    );
    expect([net.code, net.numericCode]).toEqual(['network_error', 210105001]);

    const notJson = await rejection(
      setup(() => new Response('<html>', { status: 200 })).client.orders.get(
        'o',
        't',
      ),
    );
    expect([notJson.code, notJson.numericCode]).toEqual([
      'invalid_response',
      210105002,
    ]);

    const bare = await rejection(
      setup(() => new Response('', { status: 502 })).client.orders.get(
        'o',
        't',
      ),
    );
    expect([bare.code, bare.numericCode]).toEqual(['http_error', 210105003]);

    const ctl = new AbortController();
    ctl.abort();
    const aborted = await rejection(
      setup(() => json(200, {})).client.orders.get('o', 't', {
        signal: ctl.signal,
      }),
    );
    expect([aborted.code, aborted.numericCode]).toEqual(['aborted', 210101003]);

    const local = await rejection(
      setup(() => json(200, {})).client.carts.checkout('c', {
        agreementsHash: 'x',
      }),
    );
    expect([local.code, local.numericCode]).toEqual([
      'invalid_request',
      210101001,
    ]);
  });

  it('gives timeout its 21 code', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
      const client = createStorefrontClient({
        baseUrl: BASE,
        publishableKey: 'pk_live_abc',
        timeoutMs: 50,
        fetch: fetchMock as unknown as typeof fetch,
      });
      const p = rejection(client.orders.get('o', 't'));
      await vi.advanceTimersByTimeAsync(60);
      const e = await p;
      expect([e.code, e.numericCode]).toEqual(['timeout', 210107001]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('defaults numericCode for a hand-made error', () => {
    expect(
      new StorefrontError('timeout', 0, 'x', { timeoutMs: 1 }).numericCode,
    ).toBe(210107001);
    expect(
      new StorefrontError('cart_changed', 409, 'x', {} as never).numericCode,
    ).toBeNull();
  });
});

describe('account.order', () => {
  const order = {
    id: 'o1',
    orderNumber: '261115-ABC',
    status: 'confirmed',
    paymentStatus: 'paid',
    currency: 'TRY',
    subtotalMinor: 2000,
    shippingMinor: 500,
    totalMinor: 2500,
    placedAt: null,
    shippingAddress: null,
    billingAddress: null,
    lines: [],
    shipments: [],
    agreements: [],
  };

  it('sends GET /v1/account/orders/261115-ABC and normalizes the order', async () => {
    const { client, calls } = setup(() => json(200, order));
    const o = await client.account.order('261115-ABC');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.url).toBe(`${BASE}/v1/account/orders/261115-ABC`);
    expect(o.orderNumber).toBe('261115-ABC');
    // normalized like orders.get: absent discount fields default
    expect(o.discountMinor).toBe(0);
    expect(o.appliedCampaigns).toEqual([]);
    expect(o.giftCardLast4s).toEqual([]);
  });

  it('signs the call with the session', async () => {
    const calls: Request[] = [];
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push(new Request(String(input), init));
        return json(200, order);
      },
    );
    const client = createStorefrontClient({
      baseUrl: BASE,
      publishableKey: 'pk_live_abc',
      fetch: fetchMock as unknown as typeof fetch,
      session: {
        authorize: async () => ({ authorization: 'DPoP tok', dpop: 'proof' }),
        refresh: async () => {},
      } as never,
    });
    await client.account.order('N1');
    expect(calls[0]!.headers.get('authorization')).toBe('DPoP tok');
  });

  it('rejects 404 as order_not_found with its number', async () => {
    const { client } = setup(() =>
      json(404, { error: { code: 140303001, key: 'order_not_found' } }),
    );
    const e = await rejection(client.account.order('N9'));
    expect(e.code).toBe('order_not_found');
    expect(e.numericCode).toBe(140303001);
  });

  it('encodes the number as one path segment', async () => {
    const { client, calls } = setup(() => json(200, order));
    await client.account.order('a/b');
    expect(calls[0]!.url).toBe(`${BASE}/v1/account/orders/a%2Fb`);
  });
});

describe('checkout results', () => {
  it('RedirectCheckoutResult keeps returnUrl', async () => {
    const body = {
      presentation: 'redirect',
      url: 'https://pay.example/x',
      returnUrl: 'https://shop.example/orders/o1',
    };
    const { client } = setup(() => json(200, body));
    const r: CheckoutResult = await client.carts.checkout('c', {
      agreementsHash: 'a'.repeat(64),
    });
    expect(r.presentation).toBe('redirect');
    if (r.presentation === 'redirect') {
      expect(r.returnUrl).toBe('https://shop.example/orders/o1');
    }
  });
});
