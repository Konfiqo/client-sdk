# Konfiqo client SDK

Client packages for building on the Konfiqo APIs, starting with
storefronts on Konfiqo commerce.

| Package                 | npm                     | Entries                                                                                                       | What it is                                                                                                                        |
| ----------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `packages/client`       | `@konfiqo/client`       | `@konfiqo/client`, `/commerce`, `/identity`, `/loyalty`, `/notifications`, `/wallet`, `/content`, `/branding` | Platform-neutral typed clients (browser, Node ≥ 20, workers, server components, React Native). No dependencies.                   |
| `packages/react`        | `@konfiqo/client-react` | `@konfiqo/client-react`                                                                                       | Provider and hooks for React, on `@konfiqo/client`. No browser-only code.                                                         |
| `packages/web`          | `@konfiqo/web`          | `@konfiqo/web`, `/react`                                                                                      | Browser parts: payment, Turnstile challenges, browser sign-in, and React components (content, consent, pixels).                   |
| `packages/react-native` | `@konfiqo/react-native` | `@konfiqo/react-native`, `/content`                                                                           | React Native and Expo: ES256 DPoP signer in pure JavaScript, secure-store token store, persistent session, content body renderer. |

`@konfiqo/react` 0.x is deprecated and moved to `@konfiqo/client-react`; `@konfiqo/react` 1.x is the Konfiqo design system.

Start with the [`@konfiqo/client` README](packages/client/README.md), which
includes [building your own storefront](packages/client/README.md#build-your-own-storefront)
on a store domain, then the [`@konfiqo/client-react`](packages/react/README.md) and
[`@konfiqo/web`](packages/web/README.md) READMEs; for React Native and Expo,
[`@konfiqo/react-native`](packages/react-native/README.md).

## Moving from `@konfiqo/storefront-sdk` and `@konfiqo/storefront-react`

These packages replace `@konfiqo/storefront-sdk` and
`@konfiqo/storefront-react`. **0.12.1 is the last release of the old
names**; they get no further versions. 0.13.0 is the first release of the
new ones: a restructure only. Function and type names, signatures, header
names, cookie names, storage keys, error codes and wire formats are
unchanged; only the import paths move.

```sh
npm uninstall @konfiqo/storefront-sdk @konfiqo/storefront-react
npm install @konfiqo/client @konfiqo/client-react @konfiqo/web
```

Every name the old packages exported is exported by exactly one new entry
(`DEFAULT_TIMEOUT_MS` also by the `@konfiqo/client` root, as the same
binding). The full list is [`test/parity/map.json`](test/parity/map.json),
which CI checks against the built packages.

Intentional removals since then are listed in the parity test
(`REMOVED`, `REMOVED_MEMBERS` in `test/export-parity.test.ts`) and in the
changelogs: 0.14.0 removes the commerce email-code sign-in
(`account.requestCode`, `account.signIn`, `account.signOut` and the types
`AccountSession` and `RequestCodeOptions`); buyers sign in at the identity
service instead (see the 0.14.0 entry of
[`packages/client/CHANGELOG.md`](packages/client/CHANGELOG.md)).

| Old import                  | New import                 | Names                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@konfiqo/storefront-sdk`   | `@konfiqo/client`          | `SDK_VERSION`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `@konfiqo/storefront-sdk`   | `@konfiqo/client/commerce` | everything else (120 names)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `@konfiqo/storefront-sdk`   | `@konfiqo/web`             | `ClosedPaymentMount`, `EmbeddedPaymentMount`, `loadTurnstile`, `mountPayment`, `MountPaymentOptions`, `PaymentMount`, `PaymentPresentation`, `RedirectPaymentMount`, `renderTurnstile`, `RenderTurnstileOptions`, `TURNSTILE_SCRIPT_URL`, `TurnstileApi`, `TurnstileWidget`, `UnsupportedPaymentMount`                                                                                                                                                                                                                                                                                                                                    |
| `@konfiqo/storefront-react` | `@konfiqo/client-react`    | `CartSnapshot`, `CheckoutCallOptions`, `CheckoutSnapshot`, `ClientConfig`, `defaultCartStorage`, `isDeadCartError`, `isOrderSettled`, `ORDER_POLL_MAX_MS`, `ORDER_POLL_MIN_MS`, `orderPollDelay`, `ResourceResult`, `StorefrontHookError`, `StorefrontProvider`, `StorefrontProviderProps`, `useAccount`, `UseAccountResult`, `useCart`, `UseCartResult`, `useCartStorage`, `useCategories`, `useCheckout`, `UseCheckoutResult`, `useOrder`, `UseOrderOptions`, `UseOrderResult`, `useProduct`, `useProducts`, `useReturnActions`, `UseReturnActionsOptions`, `UseReturnActionsResult`, `useStore`, `useStorefrontClient`                 |
| `@konfiqo/storefront-react` | `@konfiqo/web/react`       | `AdPixelsLoader`, `AdPixelsLoaderProps`, `AnalyticsEventType`, `AnalyticsExtra`, `AnalyticsTracker`, `AnalyticsTrackerProps`, `CheckoutChallenge`, `CheckoutChallengeHandle`, `CheckoutChallengeProps`, `configureAnalytics`, `configurePixels`, `ConsentProvider`, `ConsentProviderProps`, `ConsentRecord`, `ConsentState`, `Content`, `ContentComponents`, `ContentProps`, `firePixel`, `onSecretPage`, `OPTIONAL_CATEGORIES`, `OptionalCookieCategory`, `PaymentForm`, `PaymentFormProps`, `PixelEvent`, `recordConsent`, `renderContent`, `resetAnalytics`, `resetPixels`, `scrubbedLocation`, `StoredConsent`, `track`, `useConsent` |

## Development

```sh
npm ci
npm run typecheck
npm run lint         # eslint + prettier --check
npm test
npm run build        # client, react, web, then react-native
npm run test:parity  # after build: every 0.12.1 name is still exported (bar intentional removals)
```

`test:parity` reads the built declarations of every entry and compares them
with `test/parity/baseline-0.12.1.json` (the names `@konfiqo/storefront-sdk`
and `@konfiqo/storefront-react` 0.12.1 exported) through
`test/parity/map.json`. The baseline was recorded with
`node scripts/parity-baseline.mjs` (needs network); the test does not.

## Publish

CI publishes all four packages when a tag `vX.Y.Z` is pushed
(`.github/workflows/publish-npm.yml`). The workflow fails unless `X.Y.Z`
equals the version in `packages/client/package.json`,
`packages/react/package.json`, `packages/web/package.json` and
`packages/react-native/package.json`; it then runs
`npm ci`, the tests, the build and the parity test, and publishes
`@konfiqo/client`, then `@konfiqo/client-react`, then `@konfiqo/web`, then
`@konfiqo/react-native`, in separate steps, with npm provenance. Only tags on commits reachable from `main`
publish. The job runs in the `npm-publish` GitHub environment and uses npm
trusted publishing (GitHub OIDC): no npm token is stored in the repository.

To release, bump the version in all four packages (and `SDK_VERSION` in
`packages/client/src/index.ts`, and the exact `@konfiqo/client` /
`@konfiqo/client-react` peer and dev versions in `packages/react`,
`packages/web` and `packages/react-native`), update the changelogs, merge, then:

```sh
git tag vX.Y.Z && git push origin vX.Y.Z
```

Only stable `vX.Y.Z` tags publish; the workflow refuses prerelease tags such
as `v0.14.0-rc.1`. Each publish step first checks the registry and skips a
package whose version already exists, so if a later package fails after an
earlier one published, fix the cause and re-run the failed workflow; the
already-published packages are skipped. Never republish an existing version.

## License

MIT
