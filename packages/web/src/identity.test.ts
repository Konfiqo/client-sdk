import { describe, expect, it } from 'vitest';
import { IdentityError } from '@konfiqo/client';
import { createBrowserIdentity } from './identity';

const FLOW = '0b6f3a52-6a3e-4b8e-9c1e-0d2b8e6f4a11';
const SITE_KEY = '1x00000000000000000000AA';

interface Sent {
  url: string;
  method: string;
  credentials: RequestCredentials | undefined;
  headers: Record<string, string>;
  body: Record<string, unknown> | undefined;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function setup(
  handler: (s: Sent) => Response,
  options: { baseUrl?: string } = {},
) {
  const sent: Sent[] = [];
  const fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const s: Sent = {
      url: String(input),
      method: init.method ?? 'GET',
      credentials: init.credentials,
      headers: { ...(init.headers as Record<string, string>) },
      body:
        typeof init.body === 'string'
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : undefined,
    };
    sent.push(s);
    return handler(s);
  }) as typeof globalThis.fetch;
  const identity = createBrowserIdentity({
    clientId: 'web-1',
    fetch,
    ...options,
  });
  return { identity, sent };
}

function api(s: Sent): Response {
  if (s.url === '/auth/self-service/login/browser') {
    return json({
      id: FLOW,
      expires_at: '2026-12-07T10:15:00Z',
      methods: ['code'],
      csrf_token: 'csrf-1',
      challenge: { provider: 'turnstile', site_key: SITE_KEY },
    });
  }
  if (s.url === `/auth/self-service/login/flows/${FLOW}`) {
    if (s.body?.identifier) return json({ state: 'code_sent' });
    if (s.body?.code === '123456')
      return json({ registered: true, session: { id: 's-1' } });
    return json({ error: 'invalid_code', message: 'The code is wrong' }, 400);
  }
  return json({ error: 'not_found', message: 'nope' }, 404);
}

describe('createBrowserIdentity', () => {
  it('start: opens a browser flow with the client id and returns the challenge', async () => {
    const { identity, sent } = setup(api);
    const started = await identity.start();
    expect(sent[0]).toMatchObject({
      url: '/auth/self-service/login/browser',
      method: 'POST',
      credentials: 'include',
      body: { client_id: 'web-1' },
    });
    expect(started.csrfToken).toBe('csrf-1');
    expect(started.challenge).toEqual({
      provider: 'turnstile',
      siteKey: SITE_KEY,
    });
    expect(started.flow).toMatchObject({
      id: FLOW,
      expiresAt: '2026-12-07T10:15:00Z',
      methods: ['code'],
      csrfToken: 'csrf-1',
    });
  });

  it('requestCode: sends csrf_token and turnstile_token with credentials', async () => {
    const { identity, sent } = setup(api);
    const { flow } = await identity.start();
    await expect(
      identity.requestCode(flow, 'buyer@acme.example', 'ts-token'),
    ).resolves.toBeUndefined();
    expect(sent[1]).toEqual({
      url: `/auth/self-service/login/flows/${FLOW}`,
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: {
        method: 'code',
        identifier: 'buyer@acme.example',
        csrf_token: 'csrf-1',
        turnstile_token: 'ts-token',
      },
    });
  });

  it('verifyCode: sends the code and csrf_token, resolves registered', async () => {
    const { identity, sent } = setup(api);
    const { flow } = await identity.start();
    await expect(identity.verifyCode(flow, '123456')).resolves.toEqual({
      registered: true,
    });
    expect(sent[1]).toMatchObject({
      credentials: 'include',
      body: { method: 'code', code: '123456', csrf_token: 'csrf-1' },
    });
    expect(sent[1]?.body).not.toHaveProperty('turnstile_token');
  });

  it('rejects with the identity error code', async () => {
    const { identity } = setup(api);
    const { flow } = await identity.start();
    const e: unknown = await identity
      .verifyCode(flow, '000000')
      .catch((x) => x);
    expect(e).toBeInstanceOf(IdentityError);
    expect(e).toMatchObject({ code: 'invalid_code', status: 400 });
  });

  it('whoami: the session, with credentials', async () => {
    const { identity, sent } = setup(() =>
      json({ sub: 'u-1', cid: 'c-1', tid: 't-1', sid: 's-1' }),
    );
    await expect(identity.whoami()).resolves.toEqual({
      sub: 'u-1',
      cid: 'c-1',
    });
    expect(sent[0]).toMatchObject({
      url: '/auth/sessions/whoami',
      method: 'GET',
      credentials: 'include',
    });
  });

  it('whoami: null on 401 session_invalid', async () => {
    const { identity } = setup(() =>
      json({ error: 'session_invalid', message: 'No valid session' }, 401),
    );
    await expect(identity.whoami()).resolves.toBeNull();
  });

  it('whoami: rejects on other failures', async () => {
    const { identity } = setup(() =>
      json({ error: 'unavailable', message: 'later' }, 503),
    );
    await expect(identity.whoami()).rejects.toMatchObject({
      code: 'unavailable',
    });
  });

  it('signOut: DELETE /sessions/whoami with credentials, 204', async () => {
    const { identity, sent } = setup(() => new Response(null, { status: 204 }));
    await expect(identity.signOut()).resolves.toBeUndefined();
    expect(sent[0]).toMatchObject({
      url: '/auth/sessions/whoami',
      method: 'DELETE',
      credentials: 'include',
    });
  });

  it('takes another base url (trailing slash trimmed)', async () => {
    const { identity, sent } = setup(
      () => new Response(null, { status: 204 }),
      { baseUrl: 'https://shop.acme.example/auth/' },
    );
    await identity.signOut();
    expect(sent[0]?.url).toBe('https://shop.acme.example/auth/sessions/whoami');
  });

  it('refuses a flow without a csrf token or with a bad id', async () => {
    const { identity } = setup(api);
    await expect(
      identity.requestCode(
        { id: '..', expiresAt: '', methods: [], csrfToken: 'x' },
        'a@acme.example',
        't',
      ),
    ).rejects.toThrow(TypeError);
  });

  it('start: invalid_response when the challenge is missing', async () => {
    const { identity } = setup(() =>
      json({ id: FLOW, expires_at: '', methods: [], csrf_token: 'c' }),
    );
    await expect(identity.start()).rejects.toMatchObject({
      code: 'invalid_response',
    });
  });

  it('requires a client id', () => {
    expect(() => createBrowserIdentity({ clientId: ' ' })).toThrow(TypeError);
  });
});
