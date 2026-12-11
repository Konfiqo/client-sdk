import type { TokenStore, Tokens } from '@konfiqo/client';
import { deleteItemAsync, getItemAsync, setItemAsync } from 'expo-secure-store';

/** Options of {@link secureTokenStore}. */
export interface SecureTokenStoreOptions {
  /** The thumbprint of the DPoP key the tokens are bound to. */
  jkt: string;
  /** Key prefix in the secure store (default `konfiqo.session`). */
  prefix?: string;
}

/** The default key prefix of the secure store entries. */
export const DEFAULT_PREFIX = 'konfiqo.session';

/**
 * A {@link TokenStore} over `expo-secure-store` (Keychain / Keystore). The
 * access token and the refresh record are two entries so each stays under
 * the 2048-byte limit of a secure store value. Tokens bound to another key
 * (`jkt` differs) or only half stored read as signed out and are cleared.
 *
 * `set` writes the refresh record first, then the access token. A crash
 * between the writes leaves the old access token with the new refresh
 * record: the old access token's 401 triggers a refresh with the new refresh
 * token, so there is no sign-out and no replay of a rotated token. On a first
 * sign-in a crash leaves a refresh record without an access token, which
 * reads as signed out and is cleared.
 */
export function secureTokenStore(options: SecureTokenStoreOptions): TokenStore {
  const prefix = options.prefix ?? DEFAULT_PREFIX;
  const accessKey = `${prefix}.access`;
  const refreshKey = `${prefix}.refresh`;

  const clear = async (): Promise<void> => {
    await deleteItemAsync(accessKey);
    await deleteItemAsync(refreshKey);
  };

  return {
    async get(): Promise<Tokens | null> {
      const [accessToken, record] = await Promise.all([
        getItemAsync(accessKey),
        getItemAsync(refreshKey),
      ]);
      if (accessToken === null && record === null) return null;
      let parsed: unknown;
      try {
        parsed = record === null ? null : JSON.parse(record);
      } catch {
        parsed = null;
      }
      const r = parsed as {
        refreshToken?: unknown;
        expiresAt?: unknown;
        jkt?: unknown;
      } | null;
      if (
        accessToken === null ||
        !r ||
        typeof r.refreshToken !== 'string' ||
        typeof r.expiresAt !== 'number' ||
        r.jkt !== options.jkt
      ) {
        await clear();
        return null;
      }
      return {
        accessToken,
        refreshToken: r.refreshToken,
        expiresAt: r.expiresAt,
      };
    },
    async set(tokens: Tokens): Promise<void> {
      await setItemAsync(
        refreshKey,
        JSON.stringify({
          refreshToken: tokens.refreshToken,
          expiresAt: tokens.expiresAt,
          jkt: options.jkt,
        }),
      );
      await setItemAsync(accessKey, tokens.accessToken);
    },
    clear,
  };
}
