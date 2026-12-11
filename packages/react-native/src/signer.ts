import type { DpopSigner } from '@konfiqo/client';
import { ecdsa, weierstrass } from '@noble/curves/abstract/weierstrass.js';
import { sha256 as nobleSha256 } from '@noble/hashes/sha2.js';
import { getRandomBytes } from 'expo-crypto';

/**
 * A {@link DpopSigner} in pure JavaScript (P-256 from `@noble/curves`), for
 * runtimes without WebCrypto such as React Native on Hermes.
 */
export interface NativeDpopSigner extends DpopSigner {
  /** The 32-byte private key; keep it in secure storage. */
  readonly secretKey: Uint8Array;
  sha256(data: Uint8Array): Uint8Array;
  randomBytes(length: number): Uint8Array;
}

// NIST P-256 (secp256r1), FIPS 186-4.
const P256 = {
  p: BigInt(
    '0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff',
  ),
  n: BigInt(
    '0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551',
  ),
  h: BigInt(1),
  a: BigInt(
    '0xffffffff00000001000000000000000000000000fffffffffffffffffffffffc',
  ),
  b: BigInt(
    '0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b',
  ),
  Gx: BigInt(
    '0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296',
  ),
  Gy: BigInt(
    '0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5',
  ),
};

// noble blinds scalar multiplication and signing with randomness, by default
// from `crypto.getRandomValues`, which Hermes lacks. The stock `p256` export
// fixes that default at import time, so the curve is built with the Expo
// CSPRNG instead. Building probes the RNG and precomputes the base point, so
// it happens on first use, never on import.
const rng = (length = 32) => getRandomBytes(length);
let curve: ReturnType<typeof ecdsa> | undefined;
function p256() {
  return (curve ??= ecdsa(
    weierstrass(P256, { randomBytes: rng }),
    nobleSha256,
    {
      randomBytes: rng,
    },
  ));
}

const utf8 = (s: string) => new TextEncoder().encode(s);

function b64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const b64json = (v: object) => b64url(utf8(JSON.stringify(v)));

/**
 * An ES256 DPoP signer. Without `secretKey` it generates a new P-256 key
 * from 48 bytes of `expo-crypto` randomness
 * (noble reduces them to a uniform scalar).
 */
export function nativeDpopSigner(
  options: { secretKey?: Uint8Array } = {},
): NativeDpopSigner {
  const curve = p256();
  let secretKey: Uint8Array;
  if (options.secretKey === undefined) {
    secretKey = curve.utils.randomSecretKey(getRandomBytes(48));
  } else {
    // A copy, so the caller mutating its array cannot change the key.
    secretKey = Uint8Array.from(options.secretKey);
    if (!curve.utils.isValidSecretKey(secretKey)) {
      throw new TypeError(
        'nativeDpopSigner: secretKey is not a valid P-256 secret key',
      );
    }
  }
  let jwk: JsonWebKey | undefined;
  return {
    secretKey,
    async publicJwk() {
      if (!jwk) {
        // Uncompressed point: 0x04 || x (32 bytes) || y (32 bytes).
        const point = curve.getPublicKey(secretKey, false);
        jwk = {
          kty: 'EC',
          crv: 'P-256',
          x: b64url(point.slice(1, 33)),
          y: b64url(point.slice(33, 65)),
        };
      }
      return { ...jwk };
    },
    async sign(header, payload) {
      const input = `${b64json(header)}.${b64json(payload)}`;
      // Compact r || s (the JWS form); the message is hashed once (SHA-256).
      const sig = curve.sign(utf8(input), secretKey, {
        prehash: true,
        format: 'compact',
      });
      return `${input}.${b64url(sig)}`;
    },
    sha256: (data) => nobleSha256(data),
    randomBytes: (length) => getRandomBytes(length),
  };
}

/** The RFC 7638 thumbprint (SHA-256, base64url) of an EC public JWK. */
export function jwkThumbprint(jwk: JsonWebKey): string {
  if (
    jwk.kty !== 'EC' ||
    typeof jwk.crv !== 'string' ||
    typeof jwk.x !== 'string' ||
    typeof jwk.y !== 'string'
  ) {
    throw new TypeError('jwkThumbprint: an EC JWK with crv, x and y expected');
  }
  const canonical = JSON.stringify({
    crv: jwk.crv,
    kty: jwk.kty,
    x: jwk.x,
    y: jwk.y,
  });
  return b64url(nobleSha256(utf8(canonical)));
}
