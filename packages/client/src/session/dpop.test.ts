// @vitest-environment node
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDpopProof, webCryptoDpopSigner } from './dpop';
import type { DpopSigner } from './dpop';
import { decodeJws, sha256b64url, verifiesWithOwnJwk } from './test-helpers';

describe('webCryptoDpopSigner', () => {
  it('makes an ES256 key whose private part is not extractable', async () => {
    const signer = await webCryptoDpopSigner();
    expect(signer.keyPair.privateKey.extractable).toBe(false);
    expect(signer.keyPair.privateKey.algorithm).toMatchObject({
      name: 'ECDSA',
      namedCurve: 'P-256',
    });
    await expect(
      crypto.subtle.exportKey('jwk', signer.keyPair.privateKey),
    ).rejects.toThrow();
  });

  it('publishes only the public members of the JWK', async () => {
    const jwk = await (await webCryptoDpopSigner()).publicJwk();
    expect(Object.keys(jwk).sort()).toEqual(['crv', 'kty', 'x', 'y']);
    expect(jwk).toMatchObject({ kty: 'EC', crv: 'P-256' });
  });

  it('reuses a stored key pair', async () => {
    const first = await webCryptoDpopSigner();
    const again = await webCryptoDpopSigner(first.keyPair);
    expect(await again.publicJwk()).toEqual(await first.publicJwk());
  });
});

describe('createDpopProof', () => {
  it('signs htm, htu without query or fragment, iat, jti, and ath', async () => {
    const signer = await webCryptoDpopSigner();
    const before = Math.floor(Date.now() / 1000);
    const proof = await createDpopProof(signer, {
      method: 'GET',
      url: 'https://shop.acme.example/v1/account?x=1#frag',
      accessToken: 'at-1',
    });
    const { header, payload } = decodeJws(proof);
    expect(header).toEqual({
      typ: 'dpop+jwt',
      alg: 'ES256',
      jwk: await signer.publicJwk(),
    });
    expect(payload.htm).toBe('GET');
    expect(payload.htu).toBe('https://shop.acme.example/v1/account');
    expect(payload.iat).toBeGreaterThanOrEqual(before);
    expect(Number.isInteger(payload.iat)).toBe(true);
    expect(typeof payload.jti).toBe('string');
    expect((payload.jti as string).length).toBeGreaterThanOrEqual(16);
    expect(payload.ath).toBe(sha256b64url('at-1'));
    expect(await verifiesWithOwnJwk(proof)).toBe(true);
  });

  it('has no ath without an access token, and a fresh jti each time', async () => {
    const signer = await webCryptoDpopSigner();
    const req = { method: 'POST', url: 'https://id.acme.example/oauth2/token' };
    const a = decodeJws(await createDpopProof(signer, req)).payload;
    const b = decodeJws(await createDpopProof(signer, req)).payload;
    expect(a).not.toHaveProperty('ath');
    expect(a.jti).not.toBe(b.jti);
  });
});

describe('htm', () => {
  it('is the method in upper case', async () => {
    const signer = await webCryptoDpopSigner();
    const proof = await createDpopProof(signer, {
      method: 'post',
      url: 'https://id.acme.example/oauth2/token',
    });
    expect(decodeJws(proof).payload.htm).toBe('POST');
  });
});

describe('a signer that brings its own SHA-256 and randomness', () => {
  afterEach(() => vi.unstubAllGlobals());

  const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');

  it("uses the signer's sha256 and randomBytes", async () => {
    const digest = new Uint8Array(32).map((_, i) => i + 1);
    const jwk = await (await webCryptoDpopSigner()).publicJwk();
    const fake: DpopSigner = {
      publicJwk: async () => jwk,
      sign: async (h, p) =>
        [h, p].map((v) => b64(Buffer.from(JSON.stringify(v)))).join('.') +
        '.sig',
      sha256: () => digest,
      randomBytes: (n) => new Uint8Array(n).fill(7),
    };
    vi.stubGlobal('crypto', undefined);
    const proof = await createDpopProof(fake, {
      method: 'get',
      url: 'https://g.test/v1/x?y=1',
      accessToken: 'at',
    });
    const { payload } = decodeJws(proof);
    expect(payload.ath).toBe(b64(digest));
    expect(payload.jti).toBe(b64(new Uint8Array(16).fill(7)));
    expect(payload.htm).toBe('GET');
    expect(payload.htu).toBe('https://g.test/v1/x');
  });

  it('signer sha256 matches WebCrypto', async () => {
    const real = await webCryptoDpopSigner();
    const custom: DpopSigner = {
      publicJwk: () => real.publicJwk(),
      sign: (h, p) => real.sign(h, p),
      sha256: async (d) =>
        new Uint8Array(createHash('sha256').update(d).digest()),
    };
    const req = {
      method: 'GET',
      url: 'https://g.test/x',
      accessToken: 'abc.def.ghi',
    };
    const a = decodeJws(await createDpopProof(custom, req)).payload;
    const b = decodeJws(await createDpopProof(real, req)).payload;
    expect(a.ath).toBe(b.ath);
  });
});
