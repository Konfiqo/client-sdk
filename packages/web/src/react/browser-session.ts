import type { SessionAdapter } from '@konfiqo/client-react';
import type { BrowserIdentity } from '@konfiqo/web';

/**
 * The `SessionProvider` adapter of a browser identity: `whoami` and
 * `signOut` of the cookie session.
 *
 * ```tsx
 * const identity = createBrowserIdentity({ clientId: store.identity.clientId });
 * const adapter = browserSessionAdapter(identity); // create once
 * <SessionProvider adapter={adapter}>…</SessionProvider>
 * ```
 */
export function browserSessionAdapter(
  identity: Pick<BrowserIdentity, 'whoami' | 'signOut'>,
): SessionAdapter {
  return {
    whoami: () => identity.whoami(),
    signOut: () => identity.signOut(),
  };
}
