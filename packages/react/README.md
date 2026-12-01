# @konfiqo/storefront-react

React hooks and components for
[`@konfiqo/storefront-sdk`](https://www.npmjs.com/package/@konfiqo/storefront-sdk)
([source](https://github.com/Konfiqo/storefront-sdk/tree/main/packages/sdk)): a provider, read hooks for
the catalog, a shared cart with its writes, checkout, buyer order status,
the payment form and the checkout challenge.

- A thin layer over the SDK: every request is an SDK call, every error a
  `StorefrontError`. Read the SDK README for the API, error codes and the
  "build your own storefront" guide.
- No styling: components render a plain `<div>` you can give a `className`.
- No runtime dependencies. Peer dependencies: `@konfiqo/storefront-sdk`
  `^0.10.0` and `react` ≥ 18. Install the SDK yourself, so your code and this
  package share one copy (`isStorefrontError` also recognises errors from a
  second copy, but one copy keeps the bundle small).
- Server-rendering safe: nothing touches `window`, `document` or storage
  during render; requests start in effects.

```bash
npm install @konfiqo/storefront-react @konfiqo/storefront-sdk
```

## Provider

```tsx
import { StorefrontProvider } from '@konfiqo/storefront-react';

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

| Prop          | Type                    | Description                                                                                                                                                                                                                                                                                            |
| ------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `storeId`     | `string`                | Any string stable for this store (e.g. its publishable key, or one the operator gives you). Namespaces the saved cart id (`storefront:cart:<storeId>`).                                                                                                                                                |
| `config`      | `ClientConfig`          | The SDK's `StorefrontClientOptions` without `serverKey`, `trustedStorefrontKey` and `buyerIp` (the type is exported by this package). The provider also refuses those three at run time (it throws), because props of a client component reach the browser. Use them only in a server-side SDK client. |
| `client`      | `StorefrontClient`      | An existing client, instead of `config`.                                                                                                                                                                                                                                                               |
| `cartStorage` | `CartIdStorage \| null` | Where the cart id is kept. Default `defaultCartStorage()`: the `__Host-konfiqo_cart` cookie backed by `window.localStorage` (read lazily, never during render; see [Cart storage](#cart-storage)). `null`: in memory only. Any `{ getItem, setItem, removeItem }` works.                               |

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

| Hook                  | SDK call                | Notes                                                                                          |
| --------------------- | ----------------------- | ---------------------------------------------------------------------------------------------- |
| `useStore()`          | `store.get()`           | Currency, theme, `company`, `checkoutChallenge`.                                               |
| `useCategories()`     | `categories.list()`     | The category tree.                                                                             |
| `useProducts(params)` | `products.list(params)` | `{ category?, q?, page?, pageSize? }`. Reads again when a value changes (not on a new object). |
| `useProduct(slug)`    | `products.get(slug)`    | `null` / empty slug: reads nothing. Unknown slug: `error.code === 'product_not_found'`.        |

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
with the SDK directly (cacheable, no `Origin`); the hooks are for client
components.

## Blog

Read posts with `client.blog.list()` and `client.blog.get(slug)` on the
server, and render the body with `renderContent`. The `tree` of a post is
the same tree that `<Content>` renders.

```tsx
import { renderContent } from '@konfiqo/storefront-react';

const post = await client.blog.get(slug);
return <article>{renderContent(post.tree)}</article>;
```

`renderContent` needs a `<StorefrontProvider>` for the default components
(`ProductGrid`, `Image` and others).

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
  SDK README).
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
- **Errors** are typed (switch on `error.code`; see the SDK README):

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

## `<PaymentForm>`

```tsx
{
  result && (
    <PaymentForm
      presentation={result}
      onClosed={(page) => router.push(orderStatusUrl)}
      onUnsupported={() => setFallback(true)}
      onError={() => setFallback(true)}
      className="payment"
    />
  );
}
```

Presents payment with the SDK's `mountPayment`: the provider's embedded
form inside the `<div>` (its scripts run once, including under React
Strict Mode, which mounts effects twice), a top-level redirect (`redirect`), or
`onClosed(page)` (`closed`: `paid`, `cancelled`, `processing`, …). The form
is removed on unmount.

- Pass the **unmodified result of `checkout()`**. Never build a
  presentation, `embed` or redirect `url` from user input, URL parameters
  or storage: the embedded content runs as script.
- Card data goes from the provider's form to the provider; it never
  touches your code. Never put a Konfiqo secret (a storefront key, an API
  key) in client code; the browser only ever needs the publishable key.

## `<CheckoutChallenge>`

When `store.checkoutChallenge` is set, checkout needs a Cloudflare
Turnstile token:

```tsx
const { data: store } = useStore();
const [token, setToken] = useState<string | null>(null);
// agreementsHash: from client.carts.agreements(cartId), accepted by the buyer
const { checkout } = useCheckout();

<CheckoutChallenge
  siteKey={store?.checkoutChallenge?.siteKey}
  onToken={setToken}
  onExpired={() => setToken(null)}
  onError={() => setChallengeFailed(true)}
/>
<button
  disabled={!!store?.checkoutChallenge && !token}
  onClick={() => checkout({ agreementsHash, turnstileToken: token })}
>
  {t('checkout.pay')}
</button>
```

- Uses the SDK's `renderTurnstile` (Cloudflare's official script, loaded
  once; a failed load can be retried by mounting again). Without a
  `siteKey` it renders an empty `<div>`.
- Tokens are **single-use**: under the provider the widget resets itself
  after every settled `useCheckout()` call and calls `onExpired` (drop the
  token; a new one arrives through `onToken`). To reset it yourself, use a
  ref: `ref.current.reset()`.
- On your own domain, it must be in the store's domains / allowed origins
  and in the widget's hostname list (see the SDK README).

## `useAccount()`

```tsx
const { account, status, error, refresh } = useAccount();
```

`status` is `loading` until the first read answers, `signedOut` on a 401, and
`signedIn` with the `Account` otherwise. Sign in / out and saves go through
`useStorefrontClient().account` (`requestCode`, `signIn`, `signOut`,
`updateProfile`, `saveAddresses`); call `refresh()` after each. A failure
other than 401 (network, timeout) sets `error` and keeps the last account.
The session is an HttpOnly cookie: use a same-origin `baseUrl`. For
server-side calls forward the buyer's `cookie` (see the SDK README).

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
  `order_unavailable`, `http_error`) keep polling and keep the last
  `order`; other errors (`order_not_found`) stop it. Unmounting stops
  polling and aborts the read.
- The token is the buyer's only key to the order: the hook never logs it.
  Do not send the page URL (which carries it) to analytics.

Also exported: `isOrderSettled(order)`, `orderPollDelay(attempt)`,
`ORDER_POLL_MIN_MS`, `ORDER_POLL_MAX_MS`, `isDeadCartError(e)`.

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
  `order.returns` (see the SDK README).

## Consent, analytics and ad pixels

Logic only: you build the banner, the preferences panel and the footer
link yourself.

```tsx
'use client';
import {
  AdPixelsLoader,
  AnalyticsTracker,
  ConsentProvider,
  recordConsent,
} from '@konfiqo/storefront-react';
import { cookiesForHost } from '@konfiqo/storefront-sdk';
import { usePathname } from 'next/navigation';

// `pixels` and `defaultDomain` come from a server component:
// pixelsForHost(store.adPixels, onDefaultDomain(host, defaultSuffix)).
export function Tracking({
  store,
  baseUrl,
  publishableKey,
  pixels,
  defaultDomain,
}) {
  const pathname = usePathname();
  return (
    <ConsentProvider
      cookies={cookiesForHost(store.cookies ?? [], defaultDomain)}
      version={store.consentVersion ?? ''}
      onDecision={recordConsent}
    >
      <AnalyticsTracker
        baseUrl={baseUrl}
        publishableKey={publishableKey}
        pathname={pathname}
      />
      <AdPixelsLoader
        pixels={pixels}
        hostOnly={defaultDomain}
        currency="EUR"
        pathname={pathname}
      />
      {/* your banner and panel, built on useConsent() */}
    </ConsentProvider>
  );
}
```

- **Consent.** `ConsentProvider` keeps the shopper's choice in the strictly
  necessary `_consent` cookie, per consent version. `useConsent()` gives
  `needed`, `showBar`, `panelOpen`, `categories`, `cookies`, `stored`,
  `known`, `open()`, `close()` and `decide(granted)`. `onDecision` receives
  a `ConsentRecord` for every decision; an error it throws is ignored.
  When the panel closes, focus returns to the element that opened it, or
  to the element with id `main` when there is none (give your main
  content `id="main"` and `tabIndex={-1}`).
- **Store analytics.** `AnalyticsTracker` configures `track` and sends a
  `page_view` for each new `pathname`. Call
  `track('product_view', { productId })`,
  `track('add_to_cart', { productId })` or
  `track('checkout_start')` from your pages. Events are batched, never
  throw, and are not sent from the store editor's preview tab. Each batch
  states whether the shopper granted `analytics`.
- **Ad pixels.** `AdPixelsLoader` loads Meta, TikTok and Google only under
  a `marketing` grant for the current consent version, stops them and
  clears their cookies on withdrawal, and reports a page view per
  `pathname`. Report shop events with `firePixel`:
  `{ name: 'view_item', productId, variantId?, priceMinor }`,
  `{ name: 'add_to_cart', productId, variantId, priceMinor, quantity }`,
  `{ name: 'begin_checkout', valueMinor }` and
  `{ name: 'purchase', orderId, valueMinor, items }` (item `id` is the
  variant id). Ids follow the product feed rows: pass `variantId` as soon
  as a variant is chosen; before that, `view_item` names the product as a
  `product_group`. Prices are in minor units, in the `currency` given to
  `AdPixelsLoader` (ISO 4217, default `'TRY'`). Events fired before the
  shopper's choice is read (for example from a mount effect during
  hydration) are held, up to 20. They are copied when held, so later
  changes to the object you passed do not alter them. The first
  configuration sends them if it carries a `marketing` grant; otherwise
  they are dropped, and a later grant does not send them.
- **Which pixels and cookies a host may use.** On a default store domain,
  filter with the SDK's `onDefaultDomain`, `pixelsForHost` and
  `cookiesForHost`. They are server-safe, so call them in server
  components; this package is client-only.
- **Pages that carry buyer secrets.** The order-status page
  (`/orders/{id}?token=…`) and the cart-recovery link
  (`/cart/recover?t=…`) carry a secret in the URL. Analytics sends
  `/orders/:id` with no query there, and sends no query on
  `/cart/recover`. Pixels load no script and send no event on either path
  (`onSecretPage(path)`). These paths are fixed: serve your order-status
  and cart-recovery pages only at `/orders/…` and `/cart/recover`, or do
  not render `AnalyticsTracker` and `AdPixelsLoader` (and do not call
  `track` or `firePixel`) on them. Open these pages with a full page load
  (`location.assign` or `location.replace`), never a client-side route
  change: pixel scripts already loaded on the previous page read the full
  URL (GA4 history page views, Meta automatic events) and would send the
  secret.
- **Hardening for pixels loaded on an earlier page.** Meta is loaded with
  `fbq('set', 'autoConfig', false, pixelId)` before `fbq('init', pixelId)`,
  so Meta sends no automatic button-click or page-metadata events. Every
  Google `config` call and every Google event the SDK sends carries an
  explicit `page_location` that is the current page URL with the `token`
  query parameter removed, and with the whole query string and fragment
  removed on the secret pages above. Each event reads the URL again, so it
  is right after a client-side route change. `scrubbedLocation()` returns
  that URL.
- **Tests.** `resetAnalytics()` and `resetPixels()` forget the module
  state between tests. They are for tests only; do not call them in
  production code.

## Next.js App Router

- The package is marked `'use client'`: import the provider, hooks and
  components from client components. Put the provider in a small client
  component and render it from your (server) layout:

  ```tsx
  // app/providers.tsx
  'use client';
  import { StorefrontProvider } from '@konfiqo/storefront-react';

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

- Read the catalog in server components with the SDK; use the hooks for
  the cart, checkout and the order status page (they run in the buyer's
  browser, whose origin must be in the store's `allowedOrigins`).
- On the server render, `useCart()` reports `status: 'idle'` and no cart;
  the saved cart is read after hydration. Render a neutral badge until
  `status === 'ready'` to avoid a layout jump.
