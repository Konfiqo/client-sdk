import { beforeEach, describe, expect, it } from 'vitest';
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
