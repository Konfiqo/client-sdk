# Changelog

## 0.26.0

No code changes. Peer dependencies `@konfiqo/client` and
`@konfiqo/client-react` `0.26.0`.

## 0.25.0

No code changes. Peer dependencies `@konfiqo/client` and
`@konfiqo/client-react` `0.25.0`.

## 0.24.0

No code changes. Peer dependencies `@konfiqo/client` and
`@konfiqo/client-react` `0.24.0`.

## 0.23.0

- New entry `@konfiqo/react-native/content`: `ContentBody` (props
  `blocks`, `components` and `onLink`) renders a content body (`Block[]`
  from `@konfiqo/client/content`): paragraphs, headings (role `header`), lists,
  quotes, images (`alt` as the accessibility label), videos as a
  tap-to-play poster, dividers and embeds by name (an unknown name renders
  nothing). Every block component can be replaced through `components`;
  `Spans` renders spans and `defaultBlockComponents` holds the defaults for
  your own components.
- Images use `expo-image` when the app has it, otherwise the React Native
  `Image`. The `react-native` export condition gives Metro the CommonJS
  build, where the optional `expo-image` `require` stays as written.
- Links and videos only call `onLink(url)`; nothing is opened by the SDK.
  Link spans with the schemes `javascript`, `data`, `vbscript`, `file`,
  `blob`, `about`, `intent`, `content`, `ws`, `wss`, `ftp` or `view-source`
  render as plain text; videos reach `onLink` only as http(s) uploads or
  https YouTube and Vimeo URLs, and images load only http(s) media URLs.
- New optional peer dependencies `react` (≥ 18), `react-native` and
  `expo-image`; the root entry needs none of them. Peer dependencies
  `@konfiqo/client` and `@konfiqo/client-react` `0.23.0`.

## 0.22.1

No code changes. Peer dependencies `@konfiqo/client` and
`@konfiqo/client-react` `0.22.1`.

## 0.22.0

No code changes. `@konfiqo/client` 0.22.0 adds `@konfiqo/client/wallet` and
`@konfiqo/client-react` 0.22.0 its hooks. Peer dependencies
`@konfiqo/client` and `@konfiqo/client-react` `0.22.0`.

## 0.21.0

No code changes. `@konfiqo/client` 0.21.0 adds `@konfiqo/client/notifications`
and `@konfiqo/client-react` 0.21.0 its hooks. Peer dependencies
`@konfiqo/client` and `@konfiqo/client-react` `0.21.0`.

## 0.20.0

No code changes. `@konfiqo/client` 0.20.0 adds `account.order`, the checkout
`returnUrl` and `numericCode` on its errors. Peer dependencies
`@konfiqo/client` and `@konfiqo/client-react` `0.20.0`.

## 0.19.0

No code changes. The `identity` client of `@konfiqo/client` 0.19.0 adds
password sign-in, `setPassword` and recovery; their tokens go to the native
session like a code sign-in's (see the README). Peer dependencies
`@konfiqo/client` and `@konfiqo/client-react` `0.19.0`.

## 0.18.1

- `nativeSessionAdapter`: `signOut` resolves when revoking the refresh
  token fails after the session was cleared on the device, so
  `SessionProvider` leaves the signed-in state. It still rejects when the
  session is still stored.

## 0.18.0

First release.

- `nativeDpopSigner`, an ES256 DPoP signer in pure JavaScript for React
  Native and Expo (no WebCrypto needed; `sha256` and `randomBytes` are
  supplied), and `jwkThumbprint` (RFC 7638).
- `secureTokenStore`, a `TokenStore` over `expo-secure-store`: the access
  token and the refresh record are separate entries, and tokens bound to
  another key read as signed out.
- `createNativeSession`, a persistent `Session`: the DPoP key and the tokens
  live in `expo-secure-store` under `<prefix>.dpop`, `<prefix>.access` and
  `<prefix>.refresh` (default prefix `konfiqo.session`). A missing or
  invalid key is replaced and the old tokens are cleared: sign in again.
- `nativeSessionAdapter`, a `SessionProvider` adapter for
  `@konfiqo/client-react`; a network failure throws instead of signing out.
- Needs Node >= 20.19 for the CommonJS build (it `require()`s the ESM-only
  `@noble/*` packages).
