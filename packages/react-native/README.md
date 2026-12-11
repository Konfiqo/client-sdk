# @konfiqo/react-native

Konfiqo client support for React Native and Expo: a persistent end-user
session with DPoP-bound tokens, in `expo-secure-store`, working in Expo Go.

```sh
npm install @konfiqo/react-native @konfiqo/client @konfiqo/client-react
npx expo install expo-crypto expo-secure-store
```

Peer dependencies: `@konfiqo/client` `0.19.0` (exact), `expo-crypto` and
`expo-secure-store`; `@konfiqo/client-react` `0.19.0` is optional (types of
`nativeSessionAdapter` only). No side effects on import, no global
polyfills.

```tsx
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';
import { createIdentityClient } from '@konfiqo/client/identity';
import { SessionProvider } from '@konfiqo/client-react';
import {
  createNativeSession,
  nativeSessionAdapter,
} from '@konfiqo/react-native';

const issuer = 'https://id.acme.example';
const clientId = 'acme-app'; // a native client of that issuer

// Created once; Metro app modules have no top-level await.
const ready = createNativeSession({ issuer, clientId }).then((session) => {
  const identity = createIdentityClient({ issuer, clientId, session });
  return {
    session,
    identity,
    adapter: nativeSessionAdapter(identity, session),
  };
});

export function App() {
  const [native, setNative] = useState<Awaited<typeof ready> | null>(null);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    ready.then(setNative, setError);
  }, []);

  if (error)
    return <Text>Could not start: {error.message}. Restart the app.</Text>;
  if (!native) return <ActivityIndicator />;
  return (
    <SessionProvider adapter={native.adapter}>
      {/* your screens */}
    </SessionProvider>
  );
}
```

Sign in with the `identity` client (`startLogin()`, `requestCode`, `verifyCode`; see
`@konfiqo/client`); pass `session` to `createStorefrontClient` or
`createLoyaltyClient` to sign their calls. Where the tenant allows passwords
(`flow.passwordPolicy`), `signInWithPassword(flow, identifier, password)`
signs in directly, `startLogin({ intent: 'recover' })` starts "Şifremi
unuttum", and `setPassword(flow, password)` completes a `verifyCode` that
answered `{ state: 'password_required' }`; all of them store the tokens in
this session (the set step must use the same session, so the same key, as
the code check). Call `useSession().refresh()` afterwards.

## Exports

- `createNativeSession({ issuer, clientId, fetch?, prefix? })`: a `Session`
  whose DPoP key and tokens persist in the secure store. The key is created
  on first use. Tokens are bound to the key by its JWK thumbprint; if the key
  is missing, unreadable or invalid, a new one is made and the old tokens are cleared
  (the user signs in again).
- `secureTokenStore({ jkt, prefix? })`: the `TokenStore` alone.
- `nativeDpopSigner({ secretKey? })`: an ES256 `DpopSigner` in pure
  JavaScript (`@noble/curves`), with `sha256` and `randomBytes` supplied so
  `createDpopProof` never touches `crypto.subtle`.
- `jwkThumbprint(jwk)`: the RFC 7638 thumbprint of a public JWK.
- `nativeSessionAdapter(identity, session)`: the `SessionProvider` adapter.
  `whoami` is `null` when signed out; a network error throws, so the
  provider retries instead of signing the user out.

## Storage and security

Entries in `expo-secure-store` (Keychain / Keystore), default prefix
`konfiqo.session`: `<prefix>.dpop` (the private key), `<prefix>.access` and
`<prefix>.refresh` (`{ refreshToken, expiresAt, jkt }`). Each stays under
the 2048-byte limit of a secure store value.

The key is generated and used in JavaScript: it is protected by the secure
store at rest, but it is **not hardware-backed** and is present in app memory
while signing. This is the price of working in Expo Go; a token stolen
without the key stays useless, but code running inside the app can use the
key.

`@konfiqo/react-native` needs Node ^20.19.0 or >=22.12.0 for the CommonJS build (tooling
only; apps are bundled by Metro).
