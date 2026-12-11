# @konfiqo/react-native

Konfiqo client support for React Native and Expo.

- `nativeDpopSigner()`: an ES256 DPoP signer in pure JavaScript
  (`@noble/curves`), for runtimes without WebCrypto. Pass it to the client
  wherever a `DpopSigner` is expected. `sha256` and `randomBytes` are
  provided, so `createDpopProof` never touches `crypto.subtle`.
- `jwkThumbprint(jwk)`: the RFC 7638 thumbprint of a public JWK.

Peer dependencies: `@konfiqo/client` `0.17.0`, `expo-crypto` and
`expo-secure-store`. No side effects on import and no global polyfills.

```ts
import { nativeDpopSigner } from '@konfiqo/react-native';

const signer = nativeDpopSigner(); // or { secretKey } to restore a stored key
```
