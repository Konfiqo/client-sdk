// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { KonfiqoError } from '../errors';
import { webCryptoDpopSigner } from '../session/dpop';
import { createSession } from '../session/session';
import { memoryTokenStore } from '../session/token-store';
import {
  type Call,
  decodeJws,
  json,
  mockFetch,
  sha256b64url,
} from '../session/test-helpers';
import {
  IdentityError,
  createIdentityClient,
  type SettingsStep,
} from './index';

const ISSUER = 'https://id.acme.example';
const FLOW = '0b6f3a52-6a3e-4b8e-9c1e-0d2b8e6f4a11';

async function setup(handler: (call: Call) => Response | Promise<Response>) {
  const store = memoryTokenStore();
  const dpop = await webCryptoDpopSigner();
  const { fetch, calls } = mockFetch(handler);
  const session = createSession({
    issuer: ISSUER,
    clientId: 'app-1',
    tokenStore: store,
    dpop,
    fetch,
  });
  const identity = createIdentityClient({
    issuer: ISSUER,
    clientId: 'app-1',
    session,
  });
  return { store, dpop, calls, session, identity };
}

const signedIn = {
  registered: true,
  password_set: false,
  session: { id: 's-1' },
  access_token: 'at-1',
  refresh_token: 'rt-1',
  id_token: 'id-1',
  token_type: 'DPoP',
  expires_in: 900,
};

function identityApi(call: Call): Response {
  const path = call.url.slice(ISSUER.length);
  if (path === '/self-service/login/api') {
    return json({
      id: FLOW,
      expires_at: '2026-12-07T10:15:00Z',
      methods: ['code', 'password'],
      password_policy: 'optional',
    });
  }
  if (path === `/self-service/login/flows/${FLOW}`) {
    const body = JSON.parse(call.body!) as Record<string, string>;
    if (body.method === 'password' && body.identifier) {
      if (body.password === 'correct horse battery')
        return json({ ...signedIn, registered: false, password_set: true });
      return json(
        { error: 'invalid_credentials', message: 'The credentials are wrong' },
        400,
      );
    }
    if (body.method === 'password') {
      if (body.password === 'short')
        return json({ error: 'password_too_short', message: 'Too short' }, 400);
      return json({ ...signedIn, password_set: true });
    }
    if (body.code === '654321') return json({ state: 'password_required' });
    if (body.identifier) return json({ state: 'code_sent' });
    if (body.code === '123456') return json(signedIn);
    return json({ error: 'invalid_code', message: 'The code is wrong' }, 400);
  }
  if (path === '/oauth2/revoke') return json({});
  if (path === '/userinfo') {
    return json({ sub: 'u-1', email: 'a@acme.example', email_verified: true });
  }
  if (path === '/self-service/settings/api') {
    return json({
      id: FLOW,
      expires_at: '2026-12-07T10:15:00Z',
      methods: ['code', 'password'],
      password_set: true,
      password_policy: 'optional',
    });
  }
  if (path === `/self-service/settings/flows/${FLOW}`) {
    const body = JSON.parse(call.body!) as Record<string, string>;
    if (body.method === 'delete_account')
      return new Response(null, { status: 204 });
    if (body.method === 'password')
      return json({ state: 'done', password_set: !body.remove });
    return json({ state: 'code_sent' });
  }
  return json({ error: 'not_found', message: 'nope' }, 404);
}

async function signIn(identity: Awaited<ReturnType<typeof setup>>['identity']) {
  const flow = await identity.startLogin();
  await identity.requestCode(flow, 'a@acme.example');
  return identity.verifyCode(flow, '123456');
}

describe('identity api login flow', () => {
  it('signs in with a code and stores DPoP-bound tokens', async () => {
    const { identity, calls, store, dpop, session } = await setup(identityApi);
    const flow = await identity.startLogin();
    expect(flow).toEqual({
      id: FLOW,
      expiresAt: '2026-12-07T10:15:00Z',
      methods: ['code', 'password'],
      passwordPolicy: 'optional',
    });
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: `${ISSUER}/self-service/login/api`,
    });
    expect(JSON.parse(calls[0]!.body!)).toEqual({ client_id: 'app-1' });

    await identity.requestCode(flow, 'a@acme.example');
    expect(JSON.parse(calls[1]!.body!)).toEqual({
      method: 'code',
      identifier: 'a@acme.example',
    });
    expect(calls[1]!.headers).not.toHaveProperty('dpop');

    const before = Date.now();
    expect(await identity.verifyCode(flow, '123456')).toEqual({
      registered: true,
      passwordSet: false,
    });
    const check = calls[2]!;
    expect(JSON.parse(check.body!)).toEqual({ method: 'code', code: '123456' });
    const proof = decodeJws(check.headers.dpop!);
    expect(proof.header.jwk).toEqual(await dpop.publicJwk());
    expect(proof.payload).toMatchObject({
      htm: 'POST',
      htu: `${ISSUER}/self-service/login/flows/${FLOW}`,
    });
    expect(proof.payload).not.toHaveProperty('ath');
    const tokens = await store.get();
    expect(tokens).toMatchObject({ accessToken: 'at-1', refreshToken: 'rt-1' });
    expect(tokens!.expiresAt).toBeGreaterThanOrEqual(before + 900_000);
    expect(await session.signedIn()).toBe(true);
  });

  it('maps an error response to IdentityError with the server code', async () => {
    const { identity, store } = await setup(identityApi);
    const flow = await identity.startLogin();
    const err = await identity.verifyCode(flow, '000000').catch((e) => e);
    expect(err).toBeInstanceOf(IdentityError);
    expect(err).toBeInstanceOf(KonfiqoError);
    expect(err).toMatchObject({ code: 'invalid_code', status: 400 });
    expect(await store.get()).toBeNull();
  });
});

describe('password steps', () => {
  it('startLogin sends the recover intent', async () => {
    const { identity, calls } = await setup(identityApi);
    await identity.startLogin({ intent: 'recover' });
    expect(JSON.parse(calls[0]!.body!)).toEqual({
      client_id: 'app-1',
      intent: 'recover',
    });
  });

  it('defaults passwordPolicy to off when the server omits it', async () => {
    const { identity } = await setup(() =>
      json({ id: FLOW, expires_at: '2026-12-07T10:15:00Z', methods: ['code'] }),
    );
    expect((await identity.startLogin()).passwordPolicy).toBe('off');
  });

  it('signInWithPassword sends identifier and password with DPoP and stores the tokens', async () => {
    const { identity, calls, store, dpop, session } = await setup(identityApi);
    const flow = await identity.startLogin();
    expect(
      await identity.signInWithPassword(
        flow,
        'a@acme.example',
        'correct horse battery',
      ),
    ).toEqual({ registered: false, passwordSet: true });
    const call = calls[1]!;
    expect(call.url).toBe(`${ISSUER}/self-service/login/flows/${FLOW}`);
    expect(JSON.parse(call.body!)).toEqual({
      method: 'password',
      identifier: 'a@acme.example',
      password: 'correct horse battery',
    });
    const proof = decodeJws(call.headers.dpop!);
    expect(proof.header.jwk).toEqual(await dpop.publicJwk());
    expect(proof.payload).toMatchObject({
      htm: 'POST',
      htu: `${ISSUER}/self-service/login/flows/${FLOW}`,
    });
    expect(await store.get()).toMatchObject({ accessToken: 'at-1' });
    expect(await session.signedIn()).toBe(true);
  });

  it('signInWithPassword passes invalid_credentials through and stores nothing', async () => {
    const { identity, store } = await setup(identityApi);
    const flow = await identity.startLogin();
    await expect(
      identity.signInWithPassword(flow, 'a@acme.example', 'wrong'),
    ).rejects.toMatchObject({ code: 'invalid_credentials', status: 400 });
    expect(await store.get()).toBeNull();
  });

  it('verifyCode returns password_required without storing tokens', async () => {
    const { identity, store, session } = await setup(identityApi);
    const flow = await identity.startLogin();
    expect(await identity.verifyCode(flow, '654321')).toEqual({
      state: 'password_required',
    });
    expect(await store.get()).toBeNull();
    expect(await session.signedIn()).toBe(false);
  });

  it('setPassword sends the password with a proof of the same key and stores the tokens', async () => {
    const { identity, calls, store, dpop } = await setup(identityApi);
    const flow = await identity.startLogin();
    await identity.verifyCode(flow, '654321');
    expect(await identity.setPassword(flow, 'a new long password')).toEqual({
      registered: true,
      passwordSet: true,
    });
    const call = calls.at(-1)!;
    expect(JSON.parse(call.body!)).toEqual({
      method: 'password',
      password: 'a new long password',
    });
    const first = decodeJws(calls[1]!.headers.dpop!);
    const proof = decodeJws(call.headers.dpop!);
    expect(proof.header.jwk).toEqual(await dpop.publicJwk());
    expect(proof.header.jwk).toEqual(first.header.jwk);
    expect(await store.get()).toMatchObject({ accessToken: 'at-1' });
  });

  it('setPassword passes a rule error through', async () => {
    const { identity, store } = await setup(identityApi);
    const flow = await identity.startLogin();
    await identity.verifyCode(flow, '654321');
    await expect(identity.setPassword(flow, 'short')).rejects.toMatchObject({
      code: 'password_too_short',
    });
    expect(await store.get()).toBeNull();
  });

  it('settings: the flow carries passwordSet and the password steps serialise exactly', async () => {
    const { identity, calls } = await setup(identityApi);
    await signIn(identity);
    const flow = await identity.startSettings();
    expect(flow).toEqual({
      id: FLOW,
      expiresAt: '2026-12-07T10:15:00Z',
      methods: ['code', 'password'],
      passwordPolicy: 'optional',
      passwordSet: true,
    });
    const steps: SettingsStep[] = [
      { method: 'password', password: 'a new long password' },
      {
        method: 'password',
        password: 'a new long password',
        current_password: 'the old password',
      },
      { method: 'password', remove: true },
    ];
    const results = [];
    for (const step of steps) {
      results.push(await identity.submitSettings(flow, step));
      expect(JSON.parse(calls.at(-1)!.body!)).toEqual(step);
      expect(calls.at(-1)!.headers.authorization).toBe('DPoP at-1');
    }
    expect(results).toEqual([
      { state: 'done', passwordSet: true },
      { state: 'done', passwordSet: true },
      { state: 'done', passwordSet: false },
    ]);
  });
});

describe('signed-in calls', () => {
  it('userinfo sends the access token with a bound proof', async () => {
    const { identity, calls } = await setup(identityApi);
    await signIn(identity);
    expect(await identity.userinfo()).toMatchObject({ sub: 'u-1' });
    const call = calls.at(-1)!;
    expect(call.method).toBe('GET');
    expect(call.headers.authorization).toBe('DPoP at-1');
    expect(decodeJws(call.headers.dpop!).payload).toMatchObject({
      htm: 'GET',
      htu: `${ISSUER}/userinfo`,
      ath: sha256b64url('at-1'),
    });
  });

  it('runs a settings flow with the access token', async () => {
    const { identity, calls, store } = await setup(identityApi);
    await signIn(identity);
    const flow = await identity.startSettings();
    expect(flow.id).toBe(FLOW);
    expect(
      await identity.submitSettings(flow, {
        method: 'code',
        identifier: 'b@acme.example',
      }),
    ).toEqual({ state: 'code_sent' });
    const call = calls.at(-1)!;
    expect(call.url).toBe(`${ISSUER}/self-service/settings/flows/${FLOW}`);
    expect(call.headers.authorization).toBe('DPoP at-1');
    // Deleting the account (204) ends the session here too.
    expect(
      await identity.submitSettings(flow, {
        method: 'delete_account',
        code: '123456',
      }),
    ).toBeUndefined();
    expect(await store.get()).toBeNull();
  });

  it('refuses a signed-in call when signed out', async () => {
    const { identity, calls } = await setup(identityApi);
    await expect(identity.userinfo()).rejects.toMatchObject({
      code: 'not_signed_in',
    });
    expect(calls).toHaveLength(0);
  });
});

describe('signOut', () => {
  it('revokes the refresh token and clears the store', async () => {
    const { identity, calls, store } = await setup(identityApi);
    await signIn(identity);
    await identity.signOut();
    const call = calls.at(-1)!;
    expect(call).toMatchObject({
      method: 'POST',
      url: `${ISSUER}/oauth2/revoke`,
    });
    expect(Object.fromEntries(new URLSearchParams(call.body))).toEqual({
      token: 'rt-1',
      token_type_hint: 'refresh_token',
      client_id: 'app-1',
    });
    expect(await store.get()).toBeNull();
  });

  it('clears the store even when the revocation fails', async () => {
    let up = true;
    const { identity, store } = await setup((call) =>
      up ? identityApi(call) : json({ error: 'x', message: 'down' }, 503),
    );
    await signIn(identity);
    up = false;
    await expect(identity.signOut()).rejects.toBeInstanceOf(IdentityError);
    expect(await store.get()).toBeNull();
  });

  it('is a no-op when signed out', async () => {
    const { identity, calls } = await setup(identityApi);
    await identity.signOut();
    expect(calls).toHaveLength(0);
  });
});

describe('createIdentityClient', () => {
  it('refuses a session of another issuer or client', async () => {
    const { session } = await setup(identityApi);
    expect(() =>
      createIdentityClient({
        issuer: 'https://id.other.example',
        clientId: 'app-1',
        session,
      }),
    ).toThrow(TypeError);
    expect(() =>
      createIdentityClient({ issuer: ISSUER, clientId: 'app-2', session }),
    ).toThrow(TypeError);
  });
});
