/** The tokens of a signed-in end user. */
export interface Tokens {
  /** The DPoP-bound access token (sent as `Authorization: DPoP <token>`). */
  accessToken: string;
  /** The refresh token; rotated on every refresh. */
  refreshToken: string;
  /** When the access token expires, Unix time in milliseconds. */
  expiresAt: number;
}

/**
 * Where a {@link Session} keeps its tokens. Implement it over the platform's
 * secure storage (Keychain / Keystore in an app). The tokens are bound to
 * the session's DPoP key, so store that key pair alongside them: tokens
 * without their key cannot be used.
 */
export interface TokenStore {
  /** The stored tokens, or `null` when signed out. */
  get(): Promise<Tokens | null>;
  /** Replaces the stored tokens. */
  set(tokens: Tokens): Promise<void>;
  /** Forgets the tokens (signed out). */
  clear(): Promise<void>;
}

/** A {@link TokenStore} in memory: the tokens are lost when the process ends. */
export function memoryTokenStore(): TokenStore {
  let tokens: Tokens | null = null;
  return {
    get: async () => (tokens ? { ...tokens } : null),
    set: async (t) => {
      tokens = { ...t };
    },
    clear: async () => {
      tokens = null;
    },
  };
}
