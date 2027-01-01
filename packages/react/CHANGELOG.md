# Changelog

## 0.26.0

- `useUnreadCount()` (`count`, `refresh`): the unread total for a bell or a
  badge, shared by every use and kept in step with `useInbox()` and
  `useTopics()`.
- Peer dependency `@konfiqo/client` `0.26.0`.

## 0.25.0

- `useBranding({ client, storage?, acceptTheme?, onActive? })` for
  `@konfiqo/client/branding`: the last seen look at once, the current one in the
  background and on each return to the front (`branding`, `restored`, `error`,
  `refresh`).
- Peer dependency `@konfiqo/client` `0.25.0`.

## 0.23.0

- `ContentProvider`, `useContentClient`, `useLayout`, `usePosts`,
  `usePost`, `usePage`, `useStories` and `useBannerSlot` (they return
  `data`, `status`, `error` and `refresh`) for `@konfiqo/client/content`.
  A preview change reads every hook again.
- `usePreview()` (`active`, `token`, `expired`, `enter`, `exit`).
  `expired` is `true` when the service refused the token
  (`preview_invalid`) and the client ended the preview; the hooks then read
  again as public without showing an error. Reads of a signed-in session
  that can no longer refresh fall back to a guest read (in the client).
- Peer dependency `@konfiqo/client` `0.23.0`.

## 0.22.1

No code changes. Peer dependency `@konfiqo/client` `0.22.1`.

## 0.22.0

- `WalletProvider`, `useWalletClient`, `useWallet`, `useWalletMovements`
  (pages by cursor; `type`, `from`, `to` filters) and `useWalletTopup`
  (`start`, `watch`, `result`, `topup`, `watchStatus`, `pending`, `error`,
  `reset`) for `@konfiqo/client/wallet`. `watch(id)` polls the top-up every
  2 s for up to 60 s until `settled`, `failed` or `expired`; it stops on
  unmount, `reset()` and sign-out.
- Peer dependency `@konfiqo/client` `0.22.0`.

## 0.21.0

- `NotificationsProvider`, `useNotificationsClient`, `useInbox` (pages by
  `before`, `markRead`), `useTopics` (`setTopics`) and `useMessageConsents`
  (`update`) for `@konfiqo/client/notifications`.
- Peer dependency `@konfiqo/client` `0.21.0`.

## 0.20.0

- `useAccountOrder(number, { pollUntilFinal })`: the signed-in buyer's own
  order by number (`account.order`), with the polling of `useOrder`.
- `useOrder` and `useAccountOrder` keep polling through `unavailable` and
  `identity_unavailable` (503), like `service_unavailable`.
- Peer dependency `@konfiqo/client` `0.20.0`.

## 0.19.0

No changes; released with the password sign-in of `@konfiqo/client` 0.19.0.
Peer dependency `@konfiqo/client` `0.19.0`.

## 0.18.1

No changes; released with `@konfiqo/react-native` 0.18.1.

## 0.18.0

- `StorefrontProvider` and `defaultCartStorage` no longer throw in React
  Native, where `window` exists without `addEventListener`, `localStorage`
  or a `document`: the provider skips the cross-tab listener, and
  `defaultCartStorage()` answers `null` (pass your own `cartStorage` to keep
  the cart id across restarts).
- Peer dependency `@konfiqo/client` `0.18.0`.

## 0.17.0

- `LoyaltyProvider`, `useLoyaltyClient`, `useLoyalty` and
  `useLoyaltyMovements` for `@konfiqo/client/loyalty` (summary and paged
  point history, following `SessionProvider` like `useAccount`).
- Peer dependency `@konfiqo/client` `0.17.0`.

## 0.16.0

Renamed from `@konfiqo/react`; the old name is deprecated. The exports are
unchanged. Replace `@konfiqo/react` with `@konfiqo/client-react` in your
dependencies and imports. `@konfiqo/react` 1.x is the Konfiqo design system.
Peer dependency `@konfiqo/client` `0.16.0`.

## 0.15.0

- `removeGiftCard(cardId?)` removes one gift card by the `id` in
  `cart.giftCards`, or every card without it. Needs `@konfiqo/client` 0.15.0.
- Released with `@konfiqo/client` and `@konfiqo/web` 0.15.0 (`@konfiqo/web`
  has no change of its own).

## 0.14.0

- Peer dependency `@konfiqo/client` `0.14.0`. **Breaking** through it: the
  commerce email-code sign-in (`account.requestCode`, `signIn`, `signOut`)
  is removed; buyers sign in at the identity service.
- New `SessionProvider` (takes a `SessionAdapter`: `whoami()` and
  `signOut()`) and `useSession()`, which answers `status`, `cid`, `error`,
  `signOut` and `refresh`. In a browser, build the adapter with
  `browserSessionAdapter` of `@konfiqo/web/react`. A failed first
  `whoami` stays `loading` (with `error`) and is retried once after 2 s.
- `useAccount()` under a `SessionProvider` follows the session: `loading`
  while it is, `signedOut` without a read when signed out, and a fresh read
  when the signed-in buyer changes. Without a `SessionProvider` it behaves
  as before (a 401 is `signedOut`).
- `StorefrontProvider`'s `config` passes `session` to the client.

## 0.13.0

First release as `@konfiqo/react`, which replaces the hooks of
`@konfiqo/storefront-react` (0.12.1 is its last release). A restructure
only: no behaviour change.

- Peer dependency `@konfiqo/client` `0.13.0` (was
  `@konfiqo/storefront-sdk` `^0.12.0`).
- The provider, hooks, cart storage and order helpers keep their names.
- `<PaymentForm>`, `<CheckoutChallenge>`, `<Content>` / `renderContent`,
  consent, analytics and ad pixels move to `@konfiqo/web/react`.
- New exports: `useResource(key, deps, fetcher)`, the read hook the catalog
  hooks and `<Content>` are built on, and `useCheckoutAttempts()`, the
  number of settled checkout calls under the provider.

## 0.12.1

- No changes. Released together with `@konfiqo/storefront-sdk` 0.12.1, which the
  publish workflow requires to share one version.

## 0.12.0

- Requires `@konfiqo/storefront-sdk` `^0.12.0` (gift cards).
- `useCart()` gains `applyGiftCard(code)` and `removeGiftCard()`. Like every
  cart write they replace the cart with the server's view and reject with a
  `StorefrontHookError` (also set in `error`); a refused card is
  `gift_card_invalid`.

## 0.11.0

- Requires `@konfiqo/storefront-sdk` `^0.11.0` (invoice choice on the cart
  customer, KDV on net prices). The re-exported types carry the new fields.

## 0.10.0

- Requires `@konfiqo/storefront-sdk` `^0.10.0` (coupon codes and campaign
  discounts).
- `useCart()` gains `applyCode(code)` and `removeCode()`. Like every cart
  write they replace the cart with the server's view and reject with a
  `StorefrontHookError` (also set in `error`); a refused code is
  `coupon_invalid`.

## 0.9.0

- Requires `@konfiqo/storefront-sdk` `^0.9.0` (order returns).
- New `useReturnActions(orderId, token, { onDone })`: returns `create(input)`,
  `cancel(returnId)`, `pending` and `error`. Both actions resolve with the
  return and reject with the error, which is also kept in `error` (a
  `StorefrontError`; `return_not_allowed` carries `details.reason`). A call
  while another is in flight shares its promise, so a double click sends one
  request. `onDone` runs after a success: use it to read the order again.

## 0.8.0

- Requires `@konfiqo/storefront-sdk` `^0.8.0` (marketing consent fields on the
  store info and the customer input).
- `ClientConfig` no longer offers `buyerUserAgent`: like `buyerIp`, it only
  works with a secret key, which the provider never takes.

## 0.7.0

- **Breaking:** `useCheckout().checkout()` requires `{ agreementsHash }`
  and passes it to `carts.checkout`. Load the agreements with
  `client.carts.agreements(cartId)`, show them, then check out with the
  hash; on `agreements_changed`, load them again.
- **Breaking:** the SDK's `Store.legal` is removed (see the SDK changelog);
  `useStore()` now returns `company`. Requires `@konfiqo/storefront-sdk`
  `^0.7.0`.
- Documented rendering a blog post body (`client.blog.get(slug).tree`)
  with `renderContent`.

## 0.6.2

- Pixels loaded on an earlier page no longer send a secret from a later one.
  Meta is loaded with `autoConfig` off, so it sends no automatic button or
  metadata events. Every Google `config` call and `page_view` carries a
  `page_location` without the `token` query parameter. Every Google event
  reports the current page, so it stays correct after a client-side route
  change. On order-status and cart-recovery pages no query string or
  fragment is kept. The new `scrubbedLocation()` returns that URL.
- `firePixel` copies an event it holds before the first `configurePixels`,
  so changing the object afterwards does not change what is sent.
- `ConsentProvider` no longer writes to a ref during render; behaviour is
  unchanged.
- Documentation: wording fixes, and no em dashes in the READMEs.
  Requires `@konfiqo/storefront-sdk` `^0.6.2`.

## 0.6.1

- `firePixel` holds events fired before the page's first `configurePixels`
  (for example a `view_item` from a product page's mount effect during
  hydration, before the consent is read). Up to 20 are held, the oldest
  dropped first. The first configuration sends them in order when it
  carries a `marketing` grant, and drops them otherwise; a later grant
  never sends them. Events held or flushed on an order-status or
  cart-recovery page are not sent. `resetPixels` also clears them.
  Requires `@konfiqo/storefront-sdk` `^0.6.1`.

## 0.6.0

- Cookie consent, store analytics and ad-pixel logic for custom storefronts
  (no UI; bring your own banner and panel). Requires
  `@konfiqo/storefront-sdk` `^0.6.0`.
  - Consent: `ConsentProvider` and `useConsent()` hold the shopper's choice
    in the shared `_consent` cookie. `onDecision` receives a
    `ConsentRecord` for every decision; an error it throws is ignored.
  - Store analytics: `configureAnalytics`, `track`, `recordConsent` and
    `AnalyticsTracker`, which sends a `page_view` for each new `pathname`.
  - Ad pixels (Meta, TikTok, Google): `configurePixels`, `firePixel`,
    `onSecretPage` and `AdPixelsLoader`, which loads the pixels only under
    a `marketing` grant. The host helpers `onDefaultDomain`,
    `pixelsForHost` and `cookiesForHost` are in `@konfiqo/storefront-sdk`,
    so server components can call them.
  - `resetAnalytics` and `resetPixels` reset the module state between
    tests (tests only).
- Order-status (`/orders/…`) and cart-recovery (`/cart/recover`) pages
  carry buyer secrets in the URL: analytics scrubs their URLs and pixels
  send nothing there. Serve those pages only at these paths, and open them
  with a full page load, never a client-side route change.
- Pixel currency: `configurePixels(pixels, granted, { currency })` and
  `<AdPixelsLoader currency>` set the ISO 4217 currency of every pixel
  event (default `'TRY'`).
- Pixel event ids follow the product feed rows, which are variants.
  `PixelEvent` `view_item` takes an optional `variantId` and `add_to_cart`
  a required `variantId`; `purchase` item ids are variant ids. Before a
  variant is chosen, `view_item` names the product as the group
  (`content_type: 'product_group'`).
- `AnalyticsTracker` and `AdPixelsLoader` take the current route as a
  `pathname` prop, so the package imports no router.

## 0.5.0

- `useCart().addLine` accepts `personalization` and passes it through to the
  SDK; `updateLine` / `removeLine` take a line id (`CartLine.id`). Requires
  `@konfiqo/storefront-sdk` `^0.5.0`.

## 0.4.0

- First release on npm. Requires `@konfiqo/storefront-sdk` `^0.4.0`; no
  change to the hooks or components.

## 0.3.0

- `<Content contentKey="home.hero" />` and `renderContent` render store
  content (Markdoc tags `ProductGrid`, `Product`, `CategoryLink`, `Image`,
  `Button`).
- The default cart storage reads the `__Host-konfiqo_cart` cookie first, then
  `localStorage`. Each cookie read renews the cookie; an expired cookie (Safari
  keeps script-written cookies 7 days) is rewritten from `localStorage`. A cart
  cleared with `removeItem` is not restored from `localStorage`.
- Requires `@konfiqo/storefront-sdk` `^0.3.0`.

## 0.2.0

- Initial public release of the React hooks and components.
