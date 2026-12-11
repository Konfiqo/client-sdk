import { createHash, webcrypto } from 'node:crypto';
import { createDpopProof } from '@konfiqo/client';
import { describe, expect, it, vi } from 'vitest';
import { jwkThumbprint, nativeDpopSigner } from './signer';

const utf8 = (s: string) => new TextEncoder().encode(s);
const fromB64url = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));
const toB64url = (b: Uint8Array) => Buffer.from(b).toString('base64url');

async function verifies(jws: string, jwk: JsonWebKey): Promise<boolean> {
  const [h, p, sig] = jws.split('.') as [string, string, string];
  const key = await webcrypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );
  return webcrypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    fromB64url(sig),
    utf8(`${h}.${p}`),
  );
}

describe('nativeDpopSigner', () => {
  it('signature verifies with WebCrypto', async () => {
    const s = nativeDpopSigner();
    const jws = await s.sign({ alg: 'ES256' }, { a: 1 });
    expect(fromB64url(jws.split('.')[2]!)).toHaveLength(64);
    expect(await verifies(jws, await s.publicJwk())).toBe(true);
  });

  it('same secretKey, same public key', async () => {
    const s = nativeDpopSigner();
    const again = nativeDpopSigner({ secretKey: s.secretKey });
    expect(await again.publicJwk()).toEqual(await s.publicJwk());
    expect(Object.keys(await s.publicJwk()).sort()).toEqual([
      'crv',
      'kty',
      'x',
      'y',
    ]);
  });

  it('proof without WebCrypto', async () => {
    const s = nativeDpopSigner();
    const original = globalThis.crypto;
    let proof: string;
    Object.defineProperty(globalThis, 'crypto', {
      value: undefined,
      configurable: true,
    });
    try {
      proof = await createDpopProof(s, {
        method: 'GET',
        url: 'https://g.test/x',
        accessToken: 'tok',
      });
    } finally {
      Object.defineProperty(globalThis, 'crypto', {
        value: original,
        configurable: true,
      });
    }
    const [h, p] = proof.split('.') as [string, string];
    const header = JSON.parse(Buffer.from(h, 'base64url').toString());
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
    expect(await verifies(proof, header.jwk)).toBe(true);
    const ath = toB64url(
      new Uint8Array(await webcrypto.subtle.digest('SHA-256', utf8('tok'))),
    );
    expect(payload.ath).toBe(ath);
  });
});

describe('jwkThumbprint', () => {
  it('is the RFC 7638 thumbprint', () => {
    const x = 'f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU';
    const y = 'x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0';
    const expected = createHash('sha256')
      .update(`{"crv":"P-256","kty":"EC","x":"${x}","y":"${y}"}`)
      .digest('base64url');
    expect(jwkThumbprint({ kty: 'EC', crv: 'P-256', x, y })).toBe(expected);
  });
});

describe('nativeDpopSigner key handling', () => {
  it('does no native work on import, only on first use', async () => {
    vi.resetModules();
    const mocks = await import('./test-mocks');
    const spy = vi.spyOn(mocks, 'getRandomBytes');
    const mod = await import('./signer');
    mod.jwkThumbprint({ kty: 'EC', crv: 'P-256', x: 'a', y: 'b' });
    expect(spy).not.toHaveBeenCalled();
    mod.nativeDpopSigner();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('rejects an invalid supplied secretKey', () => {
    const n = Buffer.from(
      'ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551',
      'hex',
    );
    for (const bad of [
      new Uint8Array(31),
      new Uint8Array(32),
      new Uint8Array(n),
    ]) {
      expect(() => nativeDpopSigner({ secretKey: bad })).toThrow(TypeError);
    }
  });

  it('copies a supplied secretKey', async () => {
    const key = nativeDpopSigner().secretKey;
    const input = Uint8Array.from(key);
    const s = nativeDpopSigner({ secretKey: input });
    input.fill(0);
    expect(s.secretKey).toEqual(key);
  });

  it('jwkThumbprint rejects non-EC and incomplete JWKs', () => {
    expect(() => jwkThumbprint({ kty: 'RSA', n: 'x', e: 'AQAB' })).toThrow(
      TypeError,
    );
    expect(() => jwkThumbprint({ kty: 'EC', crv: 'P-256', x: 'a' })).toThrow(
      TypeError,
    );
  });
});
