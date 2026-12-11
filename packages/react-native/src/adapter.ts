import { IdentityError } from '@konfiqo/client';
import type { IdentityClient } from '@konfiqo/client/identity';
import type { Session } from '@konfiqo/client';
import type { SessionAdapter } from '@konfiqo/client-react';

/**
 * A `SessionProvider` adapter over an identity client and a native session.
 * `whoami` is null when signed out (also when the session expired or the
 * server answers 401); any other failure, a network error included, throws
 * so the provider retries instead of signing the user out. `signOut`
 * resolves once this device holds no session, even if revoking the refresh
 * token on the server failed.
 */
export function nativeSessionAdapter(
  identity: Pick<IdentityClient, 'userinfo' | 'signOut'>,
  session: Pick<Session, 'signedIn'>,
): SessionAdapter {
  return {
    async whoami() {
      if (!(await session.signedIn())) return null;
      try {
        const info = await identity.userinfo();
        if (typeof info.cid !== 'string') {
          throw new IdentityError(
            'invalid_response',
            200,
            'userinfo has no cid claim',
          );
        }
        return { sub: info.sub, cid: info.cid };
      } catch (error) {
        if (
          error instanceof IdentityError &&
          (error.code === 'session_expired' ||
            error.code === 'not_signed_in' ||
            error.status === 401)
        ) {
          return null;
        }
        throw error;
      }
    },
    async signOut() {
      try {
        await identity.signOut();
      } catch (error) {
        // identity.signOut clears the stored session before it revokes the
        // refresh token. When only the revoke failed, this device is signed
        // out: resolve so SessionProvider leaves the signed-in state.
        if (await session.signedIn()) throw error;
      }
    },
  };
}
