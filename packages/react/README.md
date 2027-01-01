# @konfiqo/client-react

This package was `@konfiqo/react` up to 0.15.0. `@konfiqo/react` 0.x is deprecated and moved to `@konfiqo/client-react`; `@konfiqo/react` 1.x is the Konfiqo design system.

React hooks for the Konfiqo commerce client
([`@konfiqo/client/commerce`](https://github.com/Konfiqo/client-sdk/tree/main/packages/client#readme)): a provider, read hooks
for the catalog, a shared cart with its writes, checkout, buyer accounts,
buyer order status and returns.

- A thin layer over `@konfiqo/client/commerce`: every request is a client
  call, every error a `StorefrontError`. Read the [`@konfiqo/client` README](https://github.com/Konfiqo/client-sdk/tree/main/packages/client#readme) for the API, error
  codes and the "build your own storefront" guide.
- No browser-only code and no components that render markup: the payment
  form, the checkout challenge, store content, consent, analytics and ad
  pixels are in [`@konfiqo/web/react`](https://github.com/Konfiqo/client-sdk/tree/main/packages/web#readme).
- No runtime dependencies. Peer dependencies: `@konfiqo/client` `0.26.0`
  and `react` ≥ 18. Install the client yourself, so your code and this
  package share one copy (`isStorefrontError` also recognises errors from a
  second copy, but one copy keeps the bundle small and `instanceof` exact).
- Server-rendering safe: nothing touches `window`, `document` or storage
  during render; requests start in effects. The build is marked
  `"use client"`.

```bash
npm install @konfiqo/client-react @konfiqo/client
```

The names and behaviour are unchanged from `@konfiqo/storefront-react`
0.12.1; only the import path moved, and the payment form, checkout
challenge, content, consent, analytics and pixel exports moved to
`@konfiqo/web/react` (see the [import table](https://github.com/Konfiqo/client-sdk#moving-from-konfiqostorefront-sdk-and-konfiqostorefront-react)).

## Provider

```tsx
import { StorefrontProvider } from '@konfiqo/client-react';

<StorefrontProvider
  storeId={storeId}
  config={{
    baseUrl: 'https://commerce.example.com',
    publishableKey: 'pk_live_…',
  }}
>
  <App />
</StorefrontProvider>;
```

| Prop          | Type                    | Description                                                                                                                                                                                                                                                                                                              |
| ------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `storeId`     | `string`                | Any string stable for this store (e.g. its publishable key, or one the operator gives you). Namespaces the saved cart id (`storefront:cart:<storeId>`).                                                                                                                                                                  |
| `config`      | `ClientConfig`          | `StorefrontClientOptions` from `@konfiqo/client/commerce` without `serverKey`, `trustedStorefrontKey` and `buyerIp` (the type is exported by this package). The provider also refuses those three at run time (it throws), because props of a client component reach the browser. Use them only in a server-side client. |
| `client`      | `StorefrontClient`      | An existing client, instead of `config`.                                                                                                                                                                                                                                                                                 |
| `cartStorage` | `CartIdStorage \| null` | Where the cart id is kept. Default `defaultCartStorage()`: the `__Host-konfiqo_cart` cookie backed by `window.localStorage` (read lazily, never during render; see [Cart storage](#cart-storage)). `null`: in memory only. Any `{ getItem, setItem, removeItem }` works.                                                 |

Everything under one provider shares one cart: a header badge and the cart
page see the same state. The cart state is keyed by `storeId` only: a new
client (e.g. a `config.fetch` with a new identity) is picked up for the
next request without dropping the cart. With the default storage, a cart
id changed in another tab (`storage` event for this store's key) is
followed: the cart is read again (or cleared). `useStorefrontClient()`
returns the client for calls the hooks do not cover (e.g.
`client.media.url(key)`).

## Catalog hooks

Each returns `{ data, error, isLoading, refetch }`. Every read has its own
`AbortSignal`: changing a parameter or unmounting cancels the previous
read, and a stale answer never replaces a newer one.

| Hook                                | Client call             | Notes                                                                                          |
| ----------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------- |
| `useStore()`                        | `store.get()`           | Currency, theme, `company`, `checkoutChallenge`.                                               |
| `useAddressProfile(country)`        | `addresses.countries()` | How a country's addresses are asked for; null: take typed names.                               |
| `useAddressPlaces(country, parent)` | `addresses.children()`  | The places under a place (`null`: the top level).                                              |
| `useCategories()`                   | `categories.list()`     | The category tree.                                                                             |
| `useProducts(params)`               | `products.list(params)` | `{ category?, q?, page?, pageSize? }`. Reads again when a value changes (not on a new object). |
| `useProduct(slug)`                  | `products.get(slug)`    | `null` / empty slug: reads nothing. Unknown slug: `error.code === 'product_not_found'`.        |

```tsx
function Category({ slug }: { slug: string }) {
  const [page, setPage] = useState(1);
  const { data, error, isLoading } = useProducts({ category: slug, page });
  if (error) return <p>{t('errors.catalog')}</p>;
  if (isLoading || !data) return <Spinner />;
  return <Grid products={data.items} />;
}
```

In the Next.js App Router, prefer reading the catalog **on the server**
with `@konfiqo/client/commerce` directly (cacheable, no `Origin`); the hooks are for client
components.

`useResource(key, deps, fetcher)` is the building block of these hooks
(and of `<Content>` in `@konfiqo/web/react`): it calls
`fetcher(signal)` whenever `key` or `deps` (compared by identity, e.g. the
client) changes, reads nothing while `key` is `null`, and returns the same
`ResourceResult<T>` (`{ data, error, isLoading, refetch }`).

## `useCart()`

```tsx
const {
  cart, // Cart | null. The server's view; null until the buyer has one
  status, // 'idle' (before the first read, and on the server) | 'loading' | 'ready'
  isUpdating, // a write is in progress
  error, // the last read / write error, or null
  previousCartId, // string | null. An ordered cart a write moved away from (see below)
  itemCount, // total units (for a badge)
  addLine, // ({ variantId, quantity, personalization? }) => Promise<Cart>
  updateLine, // (lineId, { quantity }) => Promise<Cart>, lineId = cart line `id`
  removeLine, // (lineId) => Promise<Cart>
  setCustomer, // (CustomerInput) => Promise<Cart>
  setAddress, // ({ shipping, billing? }) => Promise<Cart>
  setShippingOption, // (optionId) => Promise<Cart>
  applyCode, // (code) => Promise<Cart>. One coupon code per cart; refused: coupon_invalid
  removeCode, // () => Promise<Cart>
  applyGiftCard, // (code) => Promise<Cart>. Up to 5 per cart, paid in order; refused: gift_card_invalid
  removeGiftCard, // (cardId?) => Promise<Cart>; one card by its id in cart.giftCards, or all
  shippingOptions, // (options?) => Promise<ShippingOptionList>, { items: [] } without a cart
  refresh, // () => Promise<void>. Reads the cart again
  reset, // () => void. Forgets the cart (e.g. after its order is paid)
} = useCart();
```

- **Lazy cart.** The saved cart id is read after mount. No cart is created
  until the first write: browsing never makes one. The new id is saved in
  `cartStorage`.
- **Server view only.** Every write answers the updated cart and replaces
  the state: prices and totals are never computed in the browser. Writes
  run one at a time in call order.
- **Errors.** A write rejects with the `StorefrontError` (and sets
  `error`); catch it where you call it:

  ```tsx
  try {
    await addLine({ variantId, quantity: 1 });
  } catch (e) {
    if (isStorefrontError(e) && e.code === 'insufficient_stock')
      showOnlyLeft(e.details.available);
  }
  ```

- **Expired or unknown cart.** `cart_not_found`, `cart_read_only` with
  `status: "expired"`, or a cart read as `expired`: the id is cleared and
  `cart` becomes `null`; the next write starts a new cart.
- **Ordered cart.** A **read** that answers `status: "ordered"` keeps the
  cart: show the order / payment state (its payment may still be open).
  A **write** that gets `cart_read_only` with `status: "ordered"` (the
  buyer keeps shopping after checking out) moves on: the ordered cart's id
  goes to `previousCartId` (offer "continue your payment" for it), a fresh
  cart is created and the write is replayed on it **once**; the promise
  resolves with the fresh cart. Call `reset()` once the order is paid
  (it also clears `previousCartId`).
- **`reset()`** wins over anything in flight: a read, write or checkout
  that started before it does not bring the old cart (or its checkout
  result) back, and does not save its id again. A write that was still
  creating the cart rejects with `aborted` and is not applied to that cart.
- **Another tab** changing the cart id drops reads and writes in flight on
  the old cart, but not a checkout in flight: its result (and the
  once-only `token`) is kept.
- **Failed payment.** Reading a cart whose payment failed reopens it on the
  server: after the buyer comes back, `refresh()` (or a fresh mount) shows
  `status: "open"` again and the buyer can check out again.

## Cart storage

- **`defaultCartStorage()`** is the provider's default storage (null on a
  server). `getItem` reads the `__Host-konfiqo_cart` cookie first and
  rewrites it on every read, renewing its expiry; when the cookie is gone
  (Safari keeps script-written cookies 7 days) it reads `localStorage` and
  writes the id back into the cookie. `setItem` writes both. `removeItem`
  clears both and writes a `storefront:cart:<storeId>:cleared` tombstone in
  `localStorage`; while it is there no frontend on the store origin restores
  the old id from `localStorage`. The next `setItem` removes it.
- **`useCartStorage()`** is a getter for the storage this provider uses
  (call it in an effect or handler, never during render). Use it to save a
  cart id learned out of band (`saveCartId(getStorage(), storeId, id)`) or
  to clear one (`clearCartId(getStorage(), storeId)`).
- Clear a cart only this way (or with `reset()`). Deleting the cookie by
  hand or with `cookieCartStorage()` alone writes no tombstone, and the
  hosted storefront restores the old cart from `localStorage`.

## `useCheckout()`

```tsx
const { checkout, isPending, result, error, attempts, reset } = useCheckout();

const result = await checkout({ agreementsHash, turnstileToken }); // CheckoutResult
```

- Calls `carts.checkout(cartId, { agreementsHash, turnstileToken })` for the
  provider's cart. `agreementsHash` is required: load the agreements with
  `client.carts.agreements(cartId)`, show them, and pass the hash. On
  `agreements_changed`, load them again, show the new texts and call
  `checkout()` with the new hash (see "Legal texts and agreements" in the
  [`@konfiqo/client` README](https://github.com/Konfiqo/client-sdk/tree/main/packages/client#readme)).
  Without a cart it rejects with `checkout_incomplete`
  (`details.missing: ['lines']`) without a request. A second call while one
  is in flight returns the same promise.
- **Never aborted.** The server may place the order even if the browser
  stops waiting, so a checkout keeps running when the component unmounts.
  The state lives in the provider: when a component using `useCheckout()`
  mounts again it sees the result, and the cart is read again. The cart is
  also read again after every checkout (now `ordered`, or the new prices).
- **Keep `result.token`.** It is returned only once (by the checkout that
  placed the order) and is the buyer's only key to `useOrder`. Build the
  order status URL from it; do not log it or send it to analytics.
- **Errors** are typed (switch on `error.code`; see [`@konfiqo/client` README](https://github.com/Konfiqo/client-sdk/tree/main/packages/client#readme)):

  ```tsx
  if (isStorefrontError(error)) {
    switch (error.code) {
      case 'cart_changed':
        // error.details: { lines, subtotalMinor, shippingMinor, totalMinor, shippingOptions }
        // Show the new totals and let the buyer confirm; then checkout() again.
        // Never re-submit silently.
        break;
      case 'out_of_stock': // error.details.variantIds
      case 'checkout_incomplete': // error.details.missing
      case 'agreements_changed': // load the agreements again, show them
      case 'legal_not_confirmed': // the store takes no orders yet
      case 'invalid_buyer_details': // error.details.field
      case 'checkout_in_progress':
      case 'challenge_required':
      case 'challenge_failed':
      case 'too_many_open_orders':
      case 'payment_unavailable':
    }
  }
  ```

`useCheckoutAttempts()` returns the number of settled checkout calls under
the provider (`0` outside one). `<CheckoutChallenge>` in
`@konfiqo/web/react` uses it to reset its widget after every attempt.

Present `result` with `<PaymentForm>` from `@konfiqo/web/react`, and render
`<CheckoutChallenge>` from there when `store.checkoutChallenge` is set
([`@konfiqo/web` README](https://github.com/Konfiqo/client-sdk/tree/main/packages/web#readme)).

## `useAccount()`

```tsx
const { account, status, error, refresh } = useAccount();
```

`status` is `loading` until the first read answers, `signedOut` on a 401, and
`signedIn` with the `Account` otherwise. Saves go through
`useStorefrontClient().account` (`updateProfile`, `saveAddresses`); call
`refresh()` after each. A failure other than 401 (network, timeout) sets
`error` and keeps the last account. Buyers sign in at the identity service
(see `useSession()` below), not through this client. In a browser the
session is an HttpOnly cookie: use a same-origin `baseUrl`. For
server-side calls forward the buyer's `cookie` (see [`@konfiqo/client` README](https://github.com/Konfiqo/client-sdk/tree/main/packages/client#readme)).

Under a `SessionProvider`, `useAccount()` follows the session: `loading`
while the session is, `signedOut` without a read when signed out, and a
fresh read whenever the signed-in buyer (`cid`) changes.

## `SessionProvider` and `useSession()`

```tsx
<SessionProvider adapter={adapter}>
  <App />
</SessionProvider>;

const { status, cid, error, signOut, refresh } = useSession();
```

`adapter` is a `SessionAdapter`: `whoami()` (the signed-in buyer
`{ sub, cid }`, or null) and `signOut()`. Create it once. In a browser use
`browserSessionAdapter(createBrowserIdentity({ clientId }))` from
`@konfiqo/web` / `@konfiqo/web/react`; in an app, wrap your
`@konfiqo/client/identity` client and pass the `Session` to the Storefront
client (`config.session` or your own `client`).

`status` is `loading` until the first `whoami` answers, then `signedIn`
(with `cid`) or `signedOut`. Call `refresh()` after a sign-in. `signOut()`
ends the session (and rejects, keeping it, when that fails). A `whoami`
failure sets `error`; a signed-in session stays signed in on one. A failed
first `whoami` keeps `loading` (with `error`) and is asked again once after
`SESSION_RETRY_MS` (2 s); if that fails too, the status is `signedOut`.
`useSession()` throws outside a `SessionProvider`.

## `LoyaltyProvider`, `useLoyalty()` and `useLoyaltyMovements()`

```tsx
import { createLoyaltyClient } from '@konfiqo/client/loyalty';

const loyalty = createLoyaltyClient({ session }); // create once

<LoyaltyProvider client={loyalty}>
  <App />
</LoyaltyProvider>;

function Points() {
  const { summary, status, error, refresh } = useLoyalty();
  // …
}

function History() {
  const { items, status, error, hasMore, loadingMore, loadMore, refresh } =
    useLoyaltyMovements({ limit: 20 });
  // …
}
```

- `useLoyalty()` reads `client.me()`. `summary` is null while loading, signed
  out, or when loyalty is not set up for the store (`status` is still
  `signedIn` then). A customer without a loyalty account has a summary with
  zeros and `tier: null`.
- `useLoyaltyMovements({ limit })` loads the first page, newest first;
  `loadMore()` appends the next one (a no-op without `hasMore`, while a
  `loadMore` is in flight, or while the first page is being read again) and
  `refresh()` reloads the first page and replaces the list.
- `status` is `loading` until the first read answers, and `signedOut` when a
  read finds no signed-in customer: a 401, `not_signed_in` (no tokens), or
  `IdentityError` `session_expired` (the refresh was refused); the data is
  cleared then. Under a `SessionProvider` it follows `useSession()`: nothing
  is read while signed out, and the data is cleared when the customer changes
  or signs out. Any other failure sets `error` and keeps the last data; a
  customer who was signed in stays `signedIn`.
- `useLoyaltyClient()` returns the provider's client. All three hooks throw
  outside a `LoyaltyProvider`.

## `WalletProvider`, `useWallet()`, `useWalletMovements()` and `useWalletTopup()`

```tsx
import { createWalletClient } from '@konfiqo/client/wallet';

const wallet = createWalletClient({ session }); // create once

<WalletProvider client={wallet}>
  <App />
</WalletProvider>;

function Balance() {
  const { summary, status, error, refresh } = useWallet();
  const { items, hasMore, loadMore } = useWalletMovements({ limit: 20 });
  const topup = useWalletTopup();
  // topup.start({ amountMinor, buyer }) -> { id, presentation, url | embed }
}
```

- `useWallet()` reads `client.me()`; `summary` is null while loading and
  signed out. A store without a wallet leaves `summary` null and sets
  `error` (`WalletError`, code `190103001`). Follows the session like
  `useLoyalty()`.
- `useWalletMovements({ limit, type, from, to })` loads the first page,
  newest first; `loadMore()` appends the next, `refresh()` reloads.
- `useWalletTopup()` wraps `client.startTopup`: `start(params)` resolves the
  started top-up (also kept in `result`), `pending` is true meanwhile,
  `error` keeps the last failure, `reset()` clears everything. A second
  `start` while one is in flight returns the same promise (one request, one
  Idempotency-Key); each new start uses a new key unless
  `params.idempotencyKey` is given.
- `watch(id)` (call it when the buyer returns from the payment page) reads
  `client.topup(id)` at once and then every 2 s for at most 60 s. `topup` is
  the latest read; `watchStatus` is `idle`, `watching`, `done` (the state is
  `settled`, `failed` or `expired`; read `topup.state`), `timedOut` (60 s
  without a final state) or `error` (a 4xx, in `error`). A 5xx or network
  failure does not stop it. Polling also stops on unmount, `reset()` and
  sign-out, and sign-out or another customer clears `result`, `topup` and
  `error`. Refresh `useWallet()` when `watchStatus` is `done`.
- `useWalletClient()` returns the provider's client. All hooks throw outside
  a `WalletProvider`.

## `NotificationsProvider`, `useInbox()`, `useUnreadCount()`, `useTopics()` and `useMessageConsents()`

```tsx
import { createNotificationsClient } from '@konfiqo/client/notifications';

const notifications = createNotificationsClient({
  session,
  clientId,
  deviceStore,
}); // create once

<NotificationsProvider client={notifications}>
  <App />
</NotificationsProvider>;

function Inbox() {
  const { items, status, error, hasMore, loadMore, refresh, markRead } =
    useInbox();
  // …
}

function Bell() {
  const { count, refresh } = useUnreadCount(); // null while not known
  // …
}

function Topics() {
  const { topics, status, setTopics } = useTopics();
  // …
}

function MessagePreferences() {
  const { consents, status, update } = useMessageConsents();
  // update({ email: true, textVersion: 'v3' })
}
```

- `useInbox()` and `useTopics()` work for guests and signed-in customers.
  `status` is `loading` until the first read answers, `unregistered` when
  the service does not know this device (register it with the client, then
  call `refresh()`), and `ready` otherwise. Another failure sets `error` and
  keeps the data.
- `useInbox()` loads the first page; `loadMore()` appends the page before the
  last item (a no-op without `hasMore`, while a `loadMore` is in flight, or
  while the first page is read again). `markRead(id)` marks the item read
  and shows it read. Under a `SessionProvider` it waits for the session, and
  clears the list and reads again when the customer changes or signs out.
- `useUnreadCount()` tells how many items of the inbox are unread. It reads
  once for all its uses, again when the customer changes, and follows
  `useInbox()` (a page it reads, an item it marks read) and
  `setTopics()`. Call `refresh()` when the app comes back to the front, when a
  push arrives and after `client.refresh()`. A failed read leaves the count;
  `count` is `null` while it is not known.
- `useTopics()` reads the topics; `setTopics(keys)` makes the subscriptions
  exactly `keys` and shows them (it rejects, keeping the topics, when the
  service refuses).
- `useMessageConsents()` follows the session like `useLoyalty()`: nothing is
  read while signed out (`status` `signedOut`), and the consents are cleared
  when the customer changes or signs out. `update(patch)` calls
  `setConsents` and shows the state it answers.
- After a sign-in or sign-out, call `client.refresh()` first (it links the
  device to the customer, or unlinks it), then the hook's `refresh()`;
  `useInbox()` re-reads by itself on a session change under a
  `SessionProvider`, but personal items only appear once the device is
  linked, so call its `refresh()` after `client.refresh()` resolves.
- `useNotificationsClient()` returns the provider's client. All five hooks
  throw outside a `NotificationsProvider`.

## `ContentProvider`, the content hooks and `usePreview()`

```tsx
import { createContentClient } from '@konfiqo/client/content';

const content = createContentClient({ clientId, session }); // create once

<ContentProvider client={content}>
  <App />
</ContentProvider>;

function News() {
  const { data, status, error, refresh } = usePosts({ tag: 'news' });
  const preview = usePreview(); // { active, token, expired, enter, exit }
}
```

- `useLayout(key)`, `usePosts(params)`, `usePost(slug)`, `usePage(key)`,
  `useStories()` and `useBannerSlot(key)` read the client and return
  `{ data, status, error, refresh }`. `data` is `null` while the first read
  loads and when there is nothing with that key; `status` is `loading`,
  `ready` or `error`. New arguments drop the shown data; `refresh()` and a
  preview change keep it while reading again. `usePosts` compares its
  params by value.
- `usePreview()`: `enter(token)` starts a preview (from a preview link) and
  `exit()` ends it; every content hook reads again on either. When the
  service refuses the token (`preview_invalid`), the client ends the
  preview, `expired` turns `true` (until the next `enter`) and the hooks
  read again as public without showing an error.
- `useContentClient()` returns the provider's client. All hooks throw
  outside a `ContentProvider`.

## `useBranding({ client, storage, acceptTheme, onActive })`

The name, logo and theme of the app's business. The app opens with the last seen
look, reads the current one in the background, and again each time it comes back
to the front. On React Native:

```tsx
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { createBrandingClient } from '@konfiqo/client/branding';
import { validateThemeDocument } from '@konfiqo/theme';

const client = createBrandingClient({ clientId }); // create once

const onActive = (listener: () => void) => {
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') listener();
  });
  return () => sub.remove();
};

function Root() {
  const { branding, restored } = useBranding({
    client,
    storage: AsyncStorage,
    acceptTheme: (theme) => validateThemeDocument(theme).ok,
    onActive,
  });
  if (!restored) return null; // keep the splash screen
  return <App theme={branding?.theme ?? appTheme} />;
}
```

- `branding` is `null` while nothing is known. Its `theme` is `null` when the
  business chose none and absent when it is not known: use the app's own.
- `restored` turns `true` once the storage was read; it does not wait for the
  network.
- A failed read, or a theme `acceptTheme` refuses, leaves the look as it is;
  `error` says why, and `refresh()` reads again.
- `storage` has `getItem` and `setItem` as `localStorage` and AsyncStorage do.
  The entry is per app client id, so another business's look is never used.
  The logo is not stored: its address ends within hours.
- Without `onActive` a web page reads again when it becomes visible.

## `useOrder(orderId, token, { pollUntilFinal })`

```tsx
// app/orders/[id]/page.tsx renders <OrderStatus id={id} token={token} />
const { order, error, isLoading, isPolling, refetch } = useOrder(id, token, {
  pollUntilFinal: true,
});
```

- Reads `orders.get(orderId, token)`. Missing `orderId` or `token`: reads
  nothing.
- `pollUntilFinal`: reads again with a growing delay (2 s, 4 s, 8 s, then every
  15 s) until the order is settled (`isOrderSettled`): any status past
  `pendingPayment` (`paid`, `fulfilling`, `shipped`, `delivered`,
  `cancelled`, `refunded`, …), or a pending order whose payment `failed` /
  `expired` (the buyer checks out again). Transient errors
  (`network_error`, `timeout`, `rate_limited` (honouring `retryAfter`),
  `order_unavailable`, `http_error`, `internal_error`,
  `service_unavailable`, `too_many_failures`) keep polling and keep the last
  `order`; other errors (`order_not_found`) stop it. Unmounting stops
  polling and aborts the read.
- The token is the buyer's only key to the order: the hook never logs it.
  Do not send the page URL (which carries it) to analytics.

Also exported: `isOrderSettled(order)`, `orderPollDelay(attempt)`,
`ORDER_POLL_MIN_MS`, `ORDER_POLL_MAX_MS`, `isDeadCartError(e)`.

## `useAccountOrder(number, { pollUntilFinal })`

```tsx
const { order, error, isLoading, isPolling, refetch } = useAccountOrder(
  '261115-ABC',
  { pollUntilFinal: true },
);
```

The signed-in buyer's own order (`account.order(number)`, by `order.number`),
with no order token, so an order placed on the web or another device opens
too. Same result and polling as `useOrder`. A `null` number reads nothing;
`error` is `not_signed_in` without a session and `order_not_found` for a
number that is not the buyer's.

## `useReturnActions(orderId, token, { onDone })`

```tsx
const { create, cancel, pending, error } = useReturnActions(id, token, {
  onDone: refetch, // the `refetch` of useOrder
});
await create({
  lines: [{ lineId, quantity: 1, reason: 'changedMind' }],
  note: 'Optional note',
});
await cancel(returnId);
```

- Both actions resolve with the `OrderReturn` and reject with the error,
  which `error` also holds (a `StorefrontError`). `error` is cleared when the
  next action starts. For `return_not_allowed`, `error.details.reason` says why.
- A call while another is in flight returns that call's promise, so a double
  click sends one request. `pending` is true meanwhile.
- `onDone` runs after a success. Show the form from `order.returnable` and
  `order.returns` (see [`@konfiqo/client` README](https://github.com/Konfiqo/client-sdk/tree/main/packages/client#readme)).

## Next.js App Router

- The package is marked `'use client'`: import the provider, hooks and
  components from client components. Put the provider in a small client
  component and render it from your (server) layout:

  ```tsx
  // app/providers.tsx
  'use client';
  import { StorefrontProvider } from '@konfiqo/client-react';

  export function Providers({
    storeId,
    publishableKey,
    children,
  }: {
    storeId: string;
    publishableKey: string;
    children: React.ReactNode;
  }) {
    return (
      <StorefrontProvider
        storeId={storeId}
        config={{
          baseUrl: process.env.NEXT_PUBLIC_COMMERCE_URL!,
          publishableKey,
        }}
      >
        {children}
      </StorefrontProvider>
    );
  }
  ```

- Read the catalog in server components with `@konfiqo/client/commerce`; use the hooks for
  the cart, checkout and the order status page (they run in the buyer's
  browser, whose origin must be in the store's `allowedOrigins`).
- On the server render, `useCart()` reports `status: 'idle'` and no cart;
  the saved cart is read after hydration. Render a neutral badge until
  `status === 'ready'` to avoid a layout jump.

## License

MIT
