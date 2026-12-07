// DPoP proofs (RFC 9449) with WebCrypto: ES256 only, no dependencies.

/** Signs DPoP proofs with one key pair. */
export interface DpopSigner {
  /** The public key, as a JWK with only `kty`, `crv`, `x` and `y`. */
  publicJwk(): Promise<JsonWebKey>;
  /** A compact JWS (ES256) of `header` and `payload`. */
  sign(header: object, payload: object): Promise<string>;
}

/** A {@link DpopSigner} over a WebCrypto key pair. */
export interface WebCryptoDpopSigner extends DpopSigner {
  /**
   * The key pair. The private key is not extractable; store the
   * `CryptoKeyPair` itself (IndexedDB keeps it as is) to keep using the
   * tokens bound to it after a restart.
   */
  readonly keyPair: CryptoKeyPair;
}

const ALG = { name: 'ECDSA', namedCurve: 'P-256' } as const;

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new TypeError('DPoP: WebCrypto (crypto.subtle) is required');
  return s;
}

function b64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const utf8 = (s: string) => new TextEncoder().encode(s);
const b64json = (v: object) => b64url(utf8(JSON.stringify(v)));

/**
 * An ES256 DPoP signer. Without `keyPair` it generates a new P-256 key pair
 * whose private key is not extractable.
 *
 * @throws TypeError when WebCrypto is not available.
 */
export async function webCryptoDpopSigner(
  keyPair?: CryptoKeyPair,
): Promise<WebCryptoDpopSigner> {
  const keys =
    keyPair ??
    ((await subtle().generateKey(ALG, false, [
      'sign',
      'verify',
    ])) as CryptoKeyPair);
  let jwk: Promise<JsonWebKey> | undefined;
  return {
    keyPair: keys,
    publicJwk() {
      jwk ??= subtle()
        .exportKey('jwk', keys.publicKey)
        .then(({ kty, crv, x, y }) => ({ kty, crv, x, y }));
      return jwk.then((k) => ({ ...k }));
    },
    async sign(header, payload) {
      const input = `${b64json(header)}.${b64json(payload)}`;
      // WebCrypto answers r || s, the JWS form of an ES256 signature.
      const sig = await subtle().sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        keys.privateKey,
        utf8(input),
      );
      return `${input}.${b64url(new Uint8Array(sig))}`;
    },
  };
}

/** One request a proof is made for. */
export interface DpopRequest {
  /** The HTTP method, exactly as sent. */
  method: string;
  /** The absolute request URL; query and fragment are left out of `htu`. */
  url: string;
  /** The access token sent with the request (adds `ath`). */
  accessToken?: string;
}

function randomId(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return b64url(bytes);
}

/** A DPoP proof for `req`, signed by `signer`. */
export async function createDpopProof(
  signer: DpopSigner,
  req: DpopRequest,
): Promise<string> {
  const payload: Record<string, unknown> = {
    jti: randomId(),
    htm: req.method.toUpperCase(),
    // Split, not parsed: the path is compared byte for byte.
    htu: req.url.split(/[?#]/, 1)[0],
    iat: Math.floor(Date.now() / 1000),
  };
  if (req.accessToken !== undefined) {
    const digest = await subtle().digest('SHA-256', utf8(req.accessToken));
    payload.ath = b64url(new Uint8Array(digest));
  }
  const header = {
    typ: 'dpop+jwt',
    alg: 'ES256',
    jwk: await signer.publicJwk(),
  };
  return signer.sign(header, payload);
}
