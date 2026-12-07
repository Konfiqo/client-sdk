// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createDpopProof, webCryptoDpopSigner } from './dpop';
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
