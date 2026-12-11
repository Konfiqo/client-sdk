import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as mocks from './test-mocks';
import { createNativeSession } from './session';
import { jwkThumbprint, nativeDpopSigner } from './signer';
import { resetSecureStore, secureStoreEntries } from './test-mocks';
import { secureTokenStore } from './token-store';

const options = { issuer: 'https://id.test', clientId: 'cl_test' };
const tokens = {
  accessToken: 'access-token',
  refreshToken: 'refresh-token',
  expiresAt: Date.now() + 3_600_000,
};

const fromB64url = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));
const decodePart = (jws: string, i: number) =>
  JSON.parse(Buffer.from(jws.split('.')[i]!, 'base64url').toString());

beforeEach(() => resetSecureStore());

async function storedSigner() {
  const raw = secureStoreEntries().get('konfiqo.session.dpop')!;
  return nativeDpopSigner({ secretKey: fromB64url(raw) });
}

async function tokenStoreFor(signer: ReturnType<typeof nativeDpopSigner>) {
  return secureTokenStore({ jkt: jwkThumbprint(await signer.publicJwk()) });
}

describe('createNativeSession', () => {
  it('creates and keeps one key', async () => {
    await createNativeSession(options);
    const first = await storedSigner();
    await createNativeSession(options);
    const second = await storedSigner();
    expect(await second.publicJwk()).toEqual(await first.publicJwk());
    expect(secureStoreEntries().get('konfiqo.session.dpop')).toMatch(
      /^[A-Za-z0-9_-]{43}$/,
    );
  });

  it('tokens from another key read as signed out', async () => {
    await createNativeSession(options);
    await (await tokenStoreFor(await storedSigner())).set(tokens);
    expect(await (await createNativeSession(options)).signedIn()).toBe(true);

    secureStoreEntries().delete('konfiqo.session.dpop');
    const session = await createNativeSession(options);
    expect(await session.signedIn()).toBe(false);
    expect(secureStoreEntries().has('konfiqo.session.access')).toBe(false);
    expect(secureStoreEntries().has('konfiqo.session.refresh')).toBe(false);
  });

  it('replaces a stored key that is not a valid key', async () => {
    await createNativeSession(options);
    await (await tokenStoreFor(await storedSigner())).set(tokens);
    secureStoreEntries().set('konfiqo.session.dpop', 'not-a-key');
    const session = await createNativeSession(options);
    expect(secureStoreEntries().get('konfiqo.session.dpop')).toMatch(
      /^[A-Za-z0-9_-]{43}$/,
    );
    expect(await session.signedIn()).toBe(false);
  });

  it('authorize signs with the stored key', async () => {
    await createNativeSession(options);
    const signer = await storedSigner();
    await (await tokenStoreFor(signer)).set(tokens);
    const session = await createNativeSession(options);
    const headers = await session.authorize({
      method: 'GET',
      url: 'https://gateway.test/v1/x',
    });
    expect(headers.authorization).toBe('DPoP access-token');
    const header = decodePart(headers.dpop!, 0);
    expect(header.jwk).toEqual(await signer.publicJwk());
  });

  it('uses the prefix for the key', async () => {
    await createNativeSession({ ...options, prefix: 'app' });
    expect(secureStoreEntries().has('app.dpop')).toBe(true);
    expect(secureStoreEntries().has('konfiqo.session.dpop')).toBe(false);
  });
});

describe('createNativeSession key handling', () => {
  it('concurrent first launches share one key', async () => {
    vi.resetModules();
    const m = await import('./test-mocks');
    const { createNativeSession: create } = await import('./session');
    const spy = vi.spyOn(m, 'setItemAsync');
    m.resetSecureStore();
    const [a, b] = await Promise.all([create(options), create(options)]);
    expect(
      spy.mock.calls.filter(([k]) => k === 'konfiqo.session.dpop'),
    ).toHaveLength(1);
    const signer = nativeDpopSigner({
      secretKey: fromB64url(
        m.secureStoreEntries().get('konfiqo.session.dpop')!,
      ),
    });
    const { secureTokenStore: store } = await import('./token-store');
    await store({ jkt: jwkThumbprint(await signer.publicJwk()) }).set(tokens);
    const request = { method: 'GET', url: 'https://gateway.test/v1/x' };
    const jwkA = decodePart((await a.authorize(request)).dpop!, 0).jwk;
    const jwkB = decodePart((await b.authorize(request)).dpop!, 0).jwk;
    expect(jwkThumbprint(jwkA)).toBe(jwkThumbprint(jwkB));
    expect(jwkThumbprint(jwkA)).toBe(jwkThumbprint(await signer.publicJwk()));
    spy.mockRestore();
  });

  it('treats a throwing key read as a missing key', async () => {
    await createNativeSession(options);
    await (await tokenStoreFor(await storedSigner())).set(tokens);
    const old = secureStoreEntries().get('konfiqo.session.dpop');
    const spy = vi
      .spyOn(mocks, 'getItemAsync')
      .mockImplementation(async (k: string) => {
        if (k === 'konfiqo.session.dpop') throw new Error('keystore');
        return secureStoreEntries().get(k) ?? null;
      });
    const session = await createNativeSession(options);
    spy.mockRestore();
    expect(secureStoreEntries().get('konfiqo.session.dpop')).not.toBe(old);
    expect(await session.signedIn()).toBe(false);
  });

  it('rejects when storing the new key fails', async () => {
    const spy = vi
      .spyOn(mocks, 'setItemAsync')
      .mockRejectedValue(new Error('full'));
    await expect(createNativeSession(options)).rejects.toThrow('full');
    spy.mockRestore();
    await expect(createNativeSession(options)).resolves.toBeDefined();
  });
});
