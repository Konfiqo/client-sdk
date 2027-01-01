// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { Session } from '../session/session';
import { type Call, json, mockFetch } from '../session/test-helpers';
import {
  NOTIFICATIONS_DEVICE_UNKNOWN,
  NotificationsError,
  createNotificationsClient,
  type DeviceSecretStore,
  type NotificationsConsents,
} from './index';

const BASE = 'https://gateway.konfiqo.com';
const CLIENT_ID = '0b7d3c2e-5f1a-4c8e-9d6b-2a1f3e4c5d6e';
const SECRET = 'a'.repeat(43);
const SECRET_2 = 'b'.repeat(43);
const INPUT = {
  expoPushToken: 'ExponentPushToken[abc]',
  platform: 'ios' as const,
  appVersion: '1.2.0',
};
const CONSENTS: NotificationsConsents = {
  email: true,
  sms: false,
  whatsapp: false,
  push: true,
  textVersion: 'v1',
};

function memoryDeviceStore(initial: string | null = null) {
  let value = initial;
  const store: DeviceSecretStore & { value(): string | null } = {
    get: vi.fn(async () => value),
    set: vi.fn(async (s: string) => {
      value = s;
    }),
    clear: vi.fn(async () => {
      value = null;
    }),
    value: () => value,
  };
  return store;
}

function fakeSession(signedIn: boolean) {
  const refresh = vi.fn(async () => {});
  const authorize = vi.fn(async () =>
    signedIn ? { authorization: 'DPoP t', dpop: 'p' } : {},
  );
  const session = {
    issuer: 'https://id.acme.example',
    clientId: 'app',
    authorize,
    refresh,
    signedIn: async () => signedIn,
  } as unknown as Session;
  return { session, refresh, authorize };
}

function setup(
  handler: (call: Call) => Response | Promise<Response>,
  opts: {
    signedIn?: boolean;
    noSession?: boolean;
    secret?: string | null;
    baseUrl?: string;
  } = {},
) {
  const { fetch, calls } = mockFetch(handler);
  const { session, refresh } = fakeSession(opts.signedIn ?? false);
  const deviceStore = memoryDeviceStore(opts.secret ?? null);
  const notifications = createNotificationsClient({
    session: opts.noSession ? undefined : session,
    clientId: CLIENT_ID,
    deviceStore,
    fetch,
    baseUrl: opts.baseUrl,
  });
  return { notifications, calls, refresh, deviceStore };
}

const err = (code: number, key: string, status: number) =>
  json({ error: { code, key } }, status);
const empty = () => new Response(null, { status: 204 });
const registered = (secret = SECRET, id = 'd-1') =>
  json({ deviceId: id, deviceSecret: secret }, 201);

describe('register()', () => {
  it('register stores the secret', async () => {
    const { notifications, calls, deviceStore } = setup(() => registered());
    expect(await notifications.register(INPUT)).toEqual({ deviceId: 'd-1' });
    expect(deviceStore.set).toHaveBeenCalledWith(SECRET);
    expect(deviceStore.value()).toBe(SECRET);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url).toBe(`${BASE}/v1/notifications/devices`);
    expect(JSON.parse(calls[0]!.body!)).toEqual(INPUT);
  });

  it('refuses a platform other than ios or android before any fetch', async () => {
    const { notifications, calls } = setup(() => registered());
    await expect(
      notifications.register({ ...INPUT, platform: 'web' as never }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(calls).toHaveLength(0);
  });

  it('a 2xx without a deviceSecret is invalid_response and stores nothing', async () => {
    const { notifications, deviceStore } = setup(() =>
      json({ deviceId: 'd-1' }, 201),
    );
    await expect(notifications.register(INPUT)).rejects.toMatchObject({
      name: 'NotificationsError',
      key: 'invalid_response',
      code: 210105002,
    });
    expect(deviceStore.set).not.toHaveBeenCalled();
  });
});

describe('guest calls', () => {
  it('guest call sends client id and no authorization', async () => {
    const { notifications, calls } = setup(
      () => json([{ key: 'news', label: 'News', subscribed: true }]),
      { secret: SECRET },
    );
    expect(await notifications.topics()).toEqual([
      { key: 'news', label: 'News', subscribed: true },
    ]);
    const h = calls[0]!.headers;
    expect(calls[0]!.url).toBe(`${BASE}/v1/notifications/topics`);
    expect(h['x-konfiqo-client']).toBe(CLIENT_ID);
    expect(h['x-device-secret']).toBe(SECRET);
    expect(h.authorization).toBeUndefined();
    expect(h.dpop).toBeUndefined();
  });

  it('without a session every call is a guest call', async () => {
    const { notifications, calls } = setup(() => registered(), {
      noSession: true,
    });
    await notifications.register(INPUT);
    expect(calls[0]!.headers['x-konfiqo-client']).toBe(CLIENT_ID);
    expect(calls[0]!.headers.authorization).toBeUndefined();
  });

  it('register sends no device secret, later calls always do', async () => {
    const { notifications, calls } = setup((c) =>
      c.method === 'POST' && c.url.endsWith('/devices')
        ? registered()
        : json({ items: [] }),
    );
    await notifications.register(INPUT);
    await notifications.inbox();
    expect(calls[0]!.headers['x-device-secret']).toBeUndefined();
    expect(calls[1]!.headers['x-device-secret']).toBe(SECRET);
  });

  it('a guest 401 is not retried', async () => {
    const { notifications, calls, refresh } = setup(
      () =>
        new Response(
          JSON.stringify({ error: { code: 110102001, key: 'unauthorized' } }),
          { status: 401, headers: { 'www-authenticate': 'DPoP' } },
        ),
      { secret: SECRET },
    );
    await expect(notifications.topics()).rejects.toMatchObject({
      key: 'unauthorized',
      status: 401,
    });
    expect(calls).toHaveLength(1);
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('signed-in calls', () => {
  it('signed-in call sends DPoP token', async () => {
    const { notifications, calls } = setup(() => json({ items: [] }), {
      signedIn: true,
      secret: SECRET,
    });
    await notifications.inbox();
    const h = calls[0]!.headers;
    expect(h.authorization).toBe('DPoP t');
    expect(h.dpop).toBe('p');
    expect(h['x-device-secret']).toBe(SECRET);
    expect(h['x-konfiqo-client']).toBeUndefined();
  });

  it('a DPoP 401 is retried once after refresh, never as a guest', async () => {
    const { notifications, calls, refresh } = setup(
      () =>
        new Response(
          JSON.stringify({ error: { code: 110102001, key: 'unauthorized' } }),
          { status: 401, headers: { 'www-authenticate': 'DPoP' } },
        ),
      { signedIn: true, secret: SECRET },
    );
    await expect(notifications.inbox()).rejects.toMatchObject({
      key: 'unauthorized',
      status: 401,
    });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
    for (const c of calls) {
      expect(c.headers['x-konfiqo-client']).toBeUndefined();
      expect(c.headers.authorization).toBe('DPoP t');
    }
  });
});

describe('device_unknown recovery', () => {
  it('404 device_unknown clears the store, re-registers once and retries the call', async () => {
    let topicsCalls = 0;
    const { notifications, calls, deviceStore } = setup((c) => {
      if (c.method === 'POST' && c.url.endsWith('/v1/notifications/devices')) {
        return calls.length === 1 ? registered() : registered(SECRET_2, 'd-2');
      }
      return topicsCalls++ === 0
        ? err(NOTIFICATIONS_DEVICE_UNKNOWN, 'device_unknown', 404)
        : json([]);
    });
    await notifications.register(INPUT);
    expect(await notifications.topics()).toEqual([]);
    expect(deviceStore.clear).toHaveBeenCalledTimes(1);
    expect(deviceStore.value()).toBe(SECRET_2);
    expect(calls.map((c) => `${c.method} ${c.url.slice(BASE.length)}`)).toEqual(
      [
        'POST /v1/notifications/devices',
        'GET /v1/notifications/topics',
        'POST /v1/notifications/devices',
        'GET /v1/notifications/topics',
      ],
    );
    expect(JSON.parse(calls[2]!.body!)).toEqual(INPUT);
    expect(calls[1]!.headers['x-device-secret']).toBe(SECRET);
    expect(calls[3]!.headers['x-device-secret']).toBe(SECRET_2);
  });

  it('re-registers with the token and version of the last refresh', async () => {
    let n = 0;
    const { notifications, calls } = setup((c) => {
      if (c.method === 'POST' && c.url.endsWith('/devices'))
        return registered();
      if (c.method === 'PUT') return empty();
      return n++ === 0
        ? err(NOTIFICATIONS_DEVICE_UNKNOWN, 'device_unknown', 404)
        : json({ items: [] });
    });
    await notifications.register(INPUT);
    await notifications.refresh({ expoPushToken: 'ExponentPushToken[new]' });
    await notifications.inbox();
    const again = calls.filter(
      (c) => c.method === 'POST' && c.url.endsWith('/devices'),
    );
    expect(again).toHaveLength(2);
    expect(JSON.parse(again[1]!.body!)).toEqual({
      ...INPUT,
      expoPushToken: 'ExponentPushToken[new]',
    });
  });

  it('a second device_unknown after re-registering surfaces the error', async () => {
    const { notifications, calls } = setup((c) =>
      c.method === 'POST' && c.url.endsWith('/devices')
        ? registered()
        : err(NOTIFICATIONS_DEVICE_UNKNOWN, 'device_unknown', 404),
    );
    await notifications.register(INPUT);
    await expect(notifications.setTopics(['news'])).rejects.toMatchObject({
      key: 'device_unknown',
      code: NOTIFICATIONS_DEVICE_UNKNOWN,
      status: 404,
    });
    expect(calls).toHaveLength(4);
  });

  it('without a known registration input it clears the store and surfaces the error', async () => {
    const { notifications, calls, deviceStore } = setup(
      () => err(NOTIFICATIONS_DEVICE_UNKNOWN, 'device_unknown', 404),
      { secret: SECRET },
    );
    await expect(notifications.markRead('i-1')).rejects.toMatchObject({
      name: 'NotificationsError',
      key: 'device_unknown',
    });
    expect(deviceStore.value()).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it('concurrent device_unknown answers re-register only once', async () => {
    let registers = 0;
    const { notifications } = setup((c) => {
      if (c.method === 'POST' && c.url.endsWith('/devices')) {
        return registers++ === 0 ? registered() : registered(SECRET_2, 'd-2');
      }
      return c.headers['x-device-secret'] === SECRET
        ? err(NOTIFICATIONS_DEVICE_UNKNOWN, 'device_unknown', 404)
        : json({ items: [] });
    });
    await notifications.register(INPUT);
    const results = await Promise.all([
      notifications.inbox(),
      notifications.inbox(),
      notifications.inbox(),
    ]);
    const empty = { items: [], unread: null };
    expect(results).toEqual([empty, empty, empty]);
    // The first registration and exactly one re-registration.
    expect(registers).toBe(2);
  });

  it('a fresh client re-registers from a refresh that names the platform', async () => {
    let n = 0;
    const { notifications, calls, deviceStore } = setup(
      (c) => {
        if (c.method === 'POST') return registered(SECRET_2, 'd-2');
        return n++ === 0
          ? err(NOTIFICATIONS_DEVICE_UNKNOWN, 'device_unknown', 404)
          : empty();
      },
      { secret: SECRET },
    );
    await notifications.refresh(INPUT);
    expect(calls.map((c) => `${c.method} ${c.url.slice(BASE.length)}`)).toEqual(
      [
        'PUT /v1/notifications/devices/me',
        'POST /v1/notifications/devices',
        'PUT /v1/notifications/devices/me',
      ],
    );
    // platform is never sent to devices/me.
    expect(JSON.parse(calls[0]!.body!)).toEqual({
      expoPushToken: INPUT.expoPushToken,
      appVersion: INPUT.appVersion,
    });
    expect(JSON.parse(calls[1]!.body!)).toEqual(INPUT);
    expect(calls[2]!.headers['x-device-secret']).toBe(SECRET_2);
    expect(deviceStore.value()).toBe(SECRET_2);
  });

  it('a refresh without platform does not seed a re-registration', async () => {
    const { notifications, calls } = setup(
      () => err(NOTIFICATIONS_DEVICE_UNKNOWN, 'device_unknown', 404),
      { secret: SECRET },
    );
    await expect(
      notifications.refresh({ expoPushToken: 'x', appVersion: '1' }),
    ).rejects.toMatchObject({ key: 'device_unknown' });
    expect(calls).toHaveLength(1);
  });

  it('with no stored secret, device_unknown does not clear the store', async () => {
    const { notifications, deviceStore } = setup(() =>
      err(NOTIFICATIONS_DEVICE_UNKNOWN, 'device_unknown', 404),
    );
    await expect(notifications.topics()).rejects.toMatchObject({
      key: 'device_unknown',
    });
    expect(deviceStore.clear).not.toHaveBeenCalled();
  });

  it('a failed re-registration rethrows the original device_unknown', async () => {
    let registers = 0;
    const { notifications } = setup((c) => {
      if (c.method === 'POST' && c.url.endsWith('/devices')) {
        return registers++ === 0
          ? registered()
          : new Response('<html>bad gateway</html>', { status: 502 });
      }
      return err(NOTIFICATIONS_DEVICE_UNKNOWN, 'device_unknown', 404);
    });
    await notifications.register(INPUT);
    await expect(notifications.inbox()).rejects.toMatchObject({
      name: 'NotificationsError',
      key: 'device_unknown',
      code: NOTIFICATIONS_DEVICE_UNKNOWN,
      status: 404,
    });
    expect(registers).toBe(2);
  });

  it('another 404 is not treated as device_unknown', async () => {
    const { notifications, calls, deviceStore } = setup(
      () => err(220103001, 'inbox_item_not_found', 404),
      { secret: SECRET },
    );
    await expect(notifications.markRead('i-1')).rejects.toMatchObject({
      key: 'inbox_item_not_found',
      code: 220103001,
    });
    expect(deviceStore.clear).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
  });
});

describe('routes', () => {
  it('refresh PUTs devices/me with only the given fields', async () => {
    const { notifications, calls } = setup(empty, { secret: SECRET });
    await expect(
      notifications.refresh({ appVersion: '1.3.0' }),
    ).resolves.toBeUndefined();
    expect(calls[0]!.method).toBe('PUT');
    expect(calls[0]!.url).toBe(`${BASE}/v1/notifications/devices/me`);
    expect(JSON.parse(calls[0]!.body!)).toEqual({ appVersion: '1.3.0' });
  });

  it('refresh with no fields sends {}', async () => {
    const { notifications, calls } = setup(empty, { secret: SECRET });
    await notifications.refresh();
    expect(JSON.parse(calls[0]!.body!)).toEqual({});
  });

  it('setTopics PUTs devices/me/topics', async () => {
    const { notifications, calls } = setup(empty, { secret: SECRET });
    await notifications.setTopics(['news', 'matches']);
    expect(calls[0]!.method).toBe('PUT');
    expect(calls[0]!.url).toBe(`${BASE}/v1/notifications/devices/me/topics`);
    expect(JSON.parse(calls[0]!.body!)).toEqual({
      topics: ['news', 'matches'],
    });
  });

  it('setTopics surfaces unknown_topic', async () => {
    const { notifications } = setup(
      () => err(220101002, 'unknown_topic', 400),
      { secret: SECRET },
    );
    await expect(notifications.setTopics(['x'])).rejects.toMatchObject({
      key: 'unknown_topic',
      code: 220101002,
      status: 400,
    });
  });

  it('inbox passes before as a query parameter', async () => {
    const page = {
      items: [
        {
          id: 'i-1',
          kind: 'topic',
          topic: 'news',
          title: 't',
          body: 'b',
          link: null,
          at: '2026-12-01T10:00:00Z',
          read: false,
        },
      ],
      unread: 1,
    };
    const { notifications, calls } = setup(() => json(page), {
      secret: SECRET,
    });
    expect(
      await notifications.inbox({ before: '2026-12-02T00:00:00+03:00' }),
    ).toEqual(page);
    expect(calls[0]!.url).toBe(
      `${BASE}/v1/notifications/inbox?before=2026-12-02T00%3A00%3A00%2B03%3A00`,
    );
  });

  it('inbox items carry topic: a key, null, or null when missing', async () => {
    const base = {
      kind: 'topic',
      title: 't',
      body: 'b',
      link: null,
      at: '2026-12-01T10:00:00Z',
      read: false,
    };
    const { notifications } = setup(
      () =>
        json({
          items: [
            { ...base, id: 'a', topic: 'news' },
            { ...base, id: 'b', kind: 'personal', topic: null },
            { ...base, id: 'c' },
          ],
        }),
      { secret: SECRET },
    );
    const page = await notifications.inbox();
    expect(page.items.map((i) => [i.id, i.topic])).toEqual([
      ['a', 'news'],
      ['b', null],
      ['c', null],
    ]);
  });

  it('an inbox item whose topic is not a string or null is invalid_response', async () => {
    const { notifications } = setup(
      () =>
        json({
          items: [
            {
              id: 'a',
              kind: 'topic',
              topic: 7,
              title: 't',
              body: 'b',
              link: null,
              at: '2026-12-01T10:00:00Z',
              read: false,
            },
          ],
        }),
      { secret: SECRET },
    );
    await expect(notifications.inbox()).rejects.toMatchObject({
      name: 'NotificationsError',
      key: 'invalid_response',
      code: 210105002,
    });
  });

  it('an inbox page carries the unread total, or null without a usable one', async () => {
    for (const [sent, unread] of [
      [{ unread: 3 }, 3],
      [{ unread: 0 }, 0],
      [{}, null],
      [{ unread: '3' }, null],
      [{ unread: -1 }, null],
      [{ unread: 1.5 }, null],
    ] as const) {
      const { notifications } = setup(() => json({ items: [], ...sent }), {
        secret: SECRET,
      });
      expect(await notifications.inbox()).toEqual({ items: [], unread });
    }
  });

  it('inbox without before sends no query', async () => {
    const { notifications, calls } = setup(() => json({ items: [] }), {
      secret: SECRET,
    });
    await notifications.inbox();
    expect(calls[0]!.url).toBe(`${BASE}/v1/notifications/inbox`);
  });

  it('markRead POSTs inbox/{id}/read with the id encoded', async () => {
    const { notifications, calls } = setup(empty, { secret: SECRET });
    await expect(notifications.markRead('a/b')).resolves.toBeUndefined();
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url).toBe(`${BASE}/v1/notifications/inbox/a%2Fb/read`);
  });

  it('strips the trailing slash of baseUrl', async () => {
    const { notifications, calls } = setup(() => json([]), {
      baseUrl: 'https://gw.example/',
      secret: SECRET,
    });
    expect(notifications.baseUrl).toBe('https://gw.example');
    await notifications.topics();
    expect(calls[0]!.url).toBe('https://gw.example/v1/notifications/topics');
  });
});

describe('consents', () => {
  it('consents() GETs the signed-in customer consents', async () => {
    const { notifications, calls } = setup(() => json(CONSENTS), {
      signedIn: true,
    });
    expect(await notifications.consents()).toEqual(CONSENTS);
    expect(calls[0]!.url).toBe(`${BASE}/v1/notifications/consents`);
    expect(calls[0]!.headers.authorization).toBe('DPoP t');
  });

  it('setConsents PUTs the patch and returns the new state', async () => {
    const { notifications, calls } = setup(() => json(CONSENTS), {
      signedIn: true,
    });
    expect(
      await notifications.setConsents({ email: true, textVersion: 'v1' }),
    ).toEqual(CONSENTS);
    expect(calls[0]!.method).toBe('PUT');
    expect(JSON.parse(calls[0]!.body!)).toEqual({
      email: true,
      textVersion: 'v1',
    });
  });

  it('as a guest, consents and setConsents throw not_signed_in without fetching', async () => {
    for (const noSession of [false, true]) {
      const { notifications, calls } = setup(() => json(CONSENTS), {
        noSession,
      });
      for (const p of [
        notifications.consents(),
        notifications.setConsents({ push: true, textVersion: 'v1' }),
      ]) {
        await expect(p).rejects.toMatchObject({
          name: 'NotificationsError',
          key: 'not_signed_in',
          status: 0,
          code: 210102002,
        });
      }
      expect(calls).toHaveLength(0);
    }
  });

  it('setConsents refuses a missing textVersion before any fetch', async () => {
    const { notifications, calls } = setup(() => json(CONSENTS), {
      signedIn: true,
    });
    await expect(
      notifications.setConsents({ email: true } as never),
    ).rejects.toBeInstanceOf(TypeError);
    expect(calls).toHaveLength(0);
  });
});

describe('createNotificationsClient', () => {
  it('throws TypeError without a client id UUID or a device store', () => {
    const deviceStore = memoryDeviceStore();
    expect(() =>
      createNotificationsClient({ clientId: 'app', deviceStore }),
    ).toThrow(TypeError);
    expect(() =>
      createNotificationsClient({ clientId: CLIENT_ID } as never),
    ).toThrow(TypeError);
  });

  it('a non-JSON 502 is http_error', async () => {
    const { notifications } = setup(
      () => new Response('<html>bad gateway</html>', { status: 502 }),
      { secret: SECRET },
    );
    const e = await notifications.topics().catch((x: unknown) => x);
    expect(e).toBeInstanceOf(NotificationsError);
    expect(e).toMatchObject({
      key: 'http_error',
      status: 502,
      code: 210105003,
    });
  });
});
