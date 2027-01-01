# @konfiqo/client

Platform-neutral typed clients for the Konfiqo APIs. No DOM, no React: it
runs in browsers, Node ≥ 20 (global `fetch`), workers, React Server
Components and React Native alike.

- ESM + CJS + `.d.ts`. Zero runtime dependencies. TypeScript ≥ 5.0 for the
  types.
- No `"use client"` directive on any entry: server components may import it.
- No caching, no global state: one function call = one request. The one
  retry is a request refused with 401 under a signed-in `Session`, sent
  again once after the session refreshed.

```bash
npm install @konfiqo/client
```

## Entries

| Entry                           | What it is                                                                                                                                                                             |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@konfiqo/client/commerce`      | The Storefront API client (`createStorefrontClient`): catalog, carts, checkout, buyer order status and accounts, `StorefrontError`, models, money, cart-id storage.                    |
| `@konfiqo/client/identity`      | End-user sign-in against the customer identity service (`createIdentityClient`): code sign-in, sign-out, userinfo, account settings, `IdentityError`.                                  |
| `@konfiqo/client/loyalty`       | The signed-in customer's loyalty summary and point history through the app gateway (`createLoyaltyClient`), `LoyaltyError`.                                                            |
| `@konfiqo/client/wallet`        | The signed-in customer's wallet through the app gateway (`createWalletClient`): balances, history, receipts and card top-ups, `WalletError`.                                           |
| `@konfiqo/client/notifications` | Push device registration, topics, inbox and marketing consent through the app gateway, for guests and signed-in customers (`createNotificationsClient`), `NotificationsError`.         |
| `@konfiqo/client/content`       | An app's published content through the app gateway, for guests and signed-in customers (`createContentClient`): layouts, posts, pages, stories, banner slots, preview, `ContentError`. |
| `@konfiqo/client/branding`      | The name, logo and theme of the app's business through the app gateway, before anyone signs in (`createBrandingClient`), `BrandingError`.                                              |
| `@konfiqo/client`               | `SDK_VERSION`, `DEFAULT_TIMEOUT_MS`, the base error `KonfiqoError`, the request core (`createTransport`) and the end-user session (`createSession`, DPoP, tokens).                     |

Browser-only helpers (presenting payment, the checkout challenge) are in
[`@konfiqo/web`](https://github.com/Konfiqo/client-sdk/tree/main/packages/web#readme); the provider and hooks are in
[`@konfiqo/client-react`](https://github.com/Konfiqo/client-sdk/tree/main/packages/react#readme).

The commerce API (methods, options, error codes, headers, cookies, storage
keys) is unchanged from `@konfiqo/storefront-sdk` 0.12.1; only the import
path moved (see the [import table](https://github.com/Konfiqo/client-sdk#moving-from-konfiqostorefront-sdk-and-konfiqostorefront-react)).

## Quick start

### Browser

```ts
import { createStorefrontClient, formatMoney } from '@konfiqo/client/commerce';

const sf = createStorefrontClient({
  baseUrl: 'https://shop.example.com/api', // your store domain + /api (or '/api' on the same origin)
  publishableKey: 'pk_live_…', // public: safe to ship to browsers
});

const store = await sf.store.get();
const { items } = await sf.products.list({ category: 'tshirts', pageSize: 24 });
console.log(
  formatMoney(items[0].variants[0].priceMinor, store.currency, 'tr-TR'),
);
```

The page's origin must be in the store's `allowedOrigins` (see
[CORS](#cors-and-allowedorigins)).

### Node

```ts
const sf = createStorefrontClient({ baseUrl, publishableKey });
const product = await sf.products.get('basic-tee');
```

A server-side request has no `Origin`, so `allowedOrigins` does not apply.
It is throttled per publishable key **and server IP**: every buyer your
server serves shares one budget (reads: about 120 requests per minute).
For buyer traffic, call the API from the browser (cart, checkout, order
status) and cache server-side catalog reads (see Next.js below). To
report the real buyer IP from your server, use a server key (see Server
usage below). The trusted storefront key is issued only to the hosted
Konfiqo storefront.

### Next.js (App Router)

Read the catalog in Server Components (no `Origin`) **and cache it**; run
the cart and checkout in Client Components (from the buyer's browser):

```tsx
// lib/storefront.ts (server)
import { createStorefrontClient } from '@konfiqo/client/commerce';

export const sf = createStorefrontClient({
  baseUrl: process.env.COMMERCE_URL!,
  publishableKey: process.env.NEXT_PUBLIC_PK!,
  // Next.js caches each catalog response for 60 s and shares it between
  // renders and buyers.
  fetch: (input, init) => fetch(input, { ...init, next: { revalidate: 60 } }),
});

// app/products/[slug]/page.tsx (server)
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const product = await sf.products.get((await params).slug);
  return <ProductView product={product} />;
}
```

Why the cache matters: server-side reads are throttled per publishable key
**and your server's IP**, about **120 reads per minute** for all your
buyers together (and a page often makes two or three reads: store,
categories, products). Uncached server rendering starts failing with
`rate_limited` at a few dozen page views per minute. With the cache above,
each distinct read reaches the API about once a minute. Alternatives:
wrap the calls in `unstable_cache(fn, keyParts, { revalidate: 60 })` (or
`'use cache'` with `cacheLife`). Only cache catalog reads (`store`,
`categories`, `products`): never carts, checkout or orders,
which belong in the buyer's browser anyway. Prices and stock in a cached
page can be up to a minute old; the cart and checkout always show the
server's current totals.

[`@konfiqo/client-react`](https://github.com/Konfiqo/client-sdk/tree/main/packages/react#readme) wraps the browser side in a provider and
hooks; [`@konfiqo/web`](https://github.com/Konfiqo/client-sdk/tree/main/packages/web#readme) presents payment and the checkout
challenge.

### Base URL

On every store domain, `/api/*` is the commerce API. Set `baseUrl` to
`https://<store domain>/api`, or to the relative `/api` in a browser app
served from the same domain. Do not add `/v1`: the client adds it, so
requests go to `/api/v1/...`.
Buyer accounts need the same-origin setup (see
[Accounts](#accounts-and-cart-recovery)).

### Server usage (server key)

A seller's own server can report the real buyer IP with the store's server
key, which the store operator mints and revokes. Keep it in server
environment variables, never in a browser bundle.

```ts
createStorefrontClient({
  baseUrl: 'https://shop.example.com/api',
  publishableKey,
  serverKey: process.env.KONFIQO_SERVER_KEY, // never in a browser
  buyerIp: request.headers.get('cf-connecting-ip')!, // required with serverKey
});
```

Sends `x-konfiqo-server-key` and `x-konfiqo-buyer-ip` next to the
publishable key. Create one client per incoming request. The constructor
throws when `serverKey` has no `buyerIp`, when it is combined with
`trustedStorefrontKey`, or when it runs in a browser-like host (the same
rules as `trustedStorefrontKey` below).

### Trusted storefront key (hosted storefront only)

The trusted storefront key is issued **only to the hosted Konfiqo
storefront**. Third-party sellers never get one: call the API from the
buyer's browser, or from your server with only the publishable key (then
throttled per key + server IP, as above).

```ts
createStorefrontClient({
  baseUrl,
  publishableKey,
  trustedStorefrontKey: process.env.COMMERCE_STOREFRONT_API_KEY, // never in a browser
  // Required with it: the buyer's IP as written by YOUR trusted edge.
  buyerIp: request.headers.get('cf-connecting-ip')!, // origin reachable only from Cloudflare
});
```

`buyerIp` must be an address that a proxy **you control** wrote, never one
the client can choose: `CF-Connecting-IP` when the origin accepts traffic
from Cloudflare only, or the Nth `X-Forwarded-For` entry **counted from the
right** (N = the number of your proxies that append to it). Never the first
(leftmost) `X-Forwarded-For` entry: the client writes that one, so any
buyer could pose as any IP and dodge throttling.

Sends `x-konfiqo-storefront-key`, `x-konfiqo-buyer-ip` and
`x-konfiqo-buyer-user-agent` so throttling and the payment provider see the
buyer instead of your server. Create one client per incoming request. Without
`trustedStorefrontKey` or `serverKey`, none of these headers is ever sent
(`buyerIp` and `buyerUserAgent` are ignored).

The constructor **throws** when `trustedStorefrontKey` is given in a
browser-like host: `window` or `document` defined, or a web worker. Hosts
that define `window` on the server (jsdom, Electron renderers, React
Native) are refused too; keep the trusted key in a plain server process.

## Client options

| Option                 | Default        |                                                                |
| ---------------------- | -------------- | -------------------------------------------------------------- |
| `baseUrl`              | none           | `https://<store domain>/api`, or `/api` on the same origin     |
| `publishableKey`       | none           | `pk_live_…` / `pk_test_…`                                      |
| `fetch`                | global `fetch` | any `fetch`-compatible function                                |
| `timeoutMs`            | `15000`        | per request; on expiry the request is aborted → `timeout`      |
| `trustedStorefrontKey` | none           | server only, see above                                         |
| `serverKey`            | none           | server only, see Server usage                                  |
| `buyerIp`              | none           | required with `serverKey` or `trustedStorefrontKey`            |
| `buyerUserAgent`       | none           | optional; sent only with `serverKey` or `trustedStorefrontKey` |
| `session`              | none           | apps: signs `account` calls and checkout (see Accounts)        |

**`pk_test_` is not a test mode**: it places real orders against the
tenant's payment connection. Test against a store whose payments are in the
provider's sandbox.

## API reference

Every method takes an optional last argument `{ signal?: AbortSignal }`
(combined with the timeout; aborting rejects with `aborted`) and resolves
with the response body or rejects with a [`StorefrontError`](#errors).
Path arguments (slugs, ids) that are empty, `.` or `..` reject with a
`TypeError` (`invalid_path_segment`) without a request.

| Method                                                                                  | Route                                          | Resolves with                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `store.get()`                                                                           | `GET /v1/store`                                | `Store`: name, `defaultLanguage`, `currency`, `logo`/`logoUrl`, `theme` (`ThemeV1`, as stored), contact, `company`, shipping rules, `hasCodeCampaigns`, `companyInvoice`, `pricesIncludeTax`, `hasGiftCards` |
| `categories.list()`                                                                     | `GET /v1/categories`                           | `{ items: Category[] }` (active tree, sorted)                                                                                                                                                                |
| `products.list({ category?, q?, page?, pageSize? })`                                    | `GET /v1/products`                             | `{ items: Product[], pagination }` (`pageSize` 1–100, default 20)                                                                                                                                            |
| `products.get(slug)`                                                                    | `GET /v1/products/:slug`                       | `Product`                                                                                                                                                                                                    |
| `blog.list({ page?, pageSize? })`                                                       | `GET /v1/blog`                                 | `{ items: BlogPostSummary[], pagination }` (newest first, `pageSize` 1–50, default 12)                                                                                                                       |
| `blog.get(slug)`                                                                        | `GET /v1/blog/:slug`                           | `BlogPost`: the summary fields, `metaDescription` and the body `tree`                                                                                                                                        |
| `carts.create()`                                                                        | `POST /v1/carts`                               | `Cart`                                                                                                                                                                                                       |
| `carts.get(cartId)`                                                                     | `GET /v1/carts/:id`                            | `Cart`                                                                                                                                                                                                       |
| `carts.addLine(cartId, { variantId, quantity, personalization? })`                      | `POST /v1/carts/:id/lines`                     | `Cart`                                                                                                                                                                                                       |
| `carts.updateLine(cartId, lineId, { quantity })`                                        | `PATCH /v1/carts/:id/lines/:lineId`            | `Cart`                                                                                                                                                                                                       |
| `carts.removeLine(cartId, lineId)`                                                      | `DELETE /v1/carts/:id/lines/:lineId`           | `Cart`                                                                                                                                                                                                       |
| `carts.setCustomer(cartId, { email, name, surname, phone, identityNumber?, invoice? })` | `PUT /v1/carts/:id/customer`                   | `Cart`                                                                                                                                                                                                       |
| `addresses.countries()`                                                                 | `GET /v1/address-areas/countries`              | How addresses of each country with a list are asked for                                                                                                                                                      |
| `addresses.children(country, parent)`                                                   | `GET /v1/address-areas`                        | `Place[]` under a place (`null`: the top level)                                                                                                                                                              |
| `addresses.search(country, text, options?)`                                             | `GET /v1/address-areas/search`                 | `PlaceMatch[]`, each with the places above it                                                                                                                                                                |
| `addresses.check(address)`                                                              | `POST /v1/address-areas/check`                 | Whether the address may be saved, and as what                                                                                                                                                                |
| `carts.setAddress(cartId, { shipping, billing? })`                                      | `PUT /v1/carts/:id/address`                    | `Cart`                                                                                                                                                                                                       |
| `carts.shippingOptions(cartId)`                                                         | `GET /v1/carts/:id/shipping-options`           | `{ items: { id, priceMinor }[] }`                                                                                                                                                                            |
| `carts.setShippingOption(cartId, optionId)`                                             | `PUT /v1/carts/:id/shipping-option`            | `Cart`                                                                                                                                                                                                       |
| `carts.applyCode(cartId, code)`                                                         | `PUT /v1/carts/:id/coupon`                     | `Cart` with the code applied (see [Discount codes](#discount-codes))                                                                                                                                         |
| `carts.removeCode(cartId)`                                                              | `DELETE /v1/carts/:id/coupon`                  | `Cart` without the code                                                                                                                                                                                      |
| `carts.applyGiftCard(cartId, code)`                                                     | `PUT /v1/carts/:id/gift-card`                  | `Cart` with every card's share (see [Gift cards](#gift-cards))                                                                                                                                               |
| `carts.removeGiftCard(cartId, cardId?)`                                                 | `DELETE /v1/carts/:id/gift-card[/:cardId]`     | `Cart` without the card (or without any card)                                                                                                                                                                |
| `carts.agreements(cartId)`                                                              | `POST /v1/carts/:id/agreements`                | `CartAgreements` (see [Legal texts and agreements](#legal-texts-and-agreements))                                                                                                                             |
| `carts.checkout(cartId, { agreementsHash, turnstileToken? })`                           | `POST /v1/carts/:id/checkout`                  | `CheckoutResult` (see [Checkout challenge](#checkout-challenge))                                                                                                                                             |
| `orders.get(orderId, token)`                                                            | `GET /v1/orders/:id?token=`                    | `Order`                                                                                                                                                                                                      |
| `orders.createReturn(orderId, token, { lines, note? })`                                 | `POST /v1/orders/:id/returns`                  | `OrderReturn` (see [Returns](#returns)); the token goes in the body                                                                                                                                          |
| `orders.cancelReturn(orderId, returnId, token)`                                         | `POST /v1/orders/:id/returns/:returnId/cancel` | `OrderReturn`, now `cancelled`                                                                                                                                                                               |
| `carts.recover(token)`                                                                  | `POST /v1/carts/recover`                       | `{ cartId }`: a **new** cart with the abandoned cart's lines (see [Accounts](#accounts-and-cart-recovery))                                                                                                   |
| `account.get(page?)`                                                                    | `GET /v1/account`                              | `Account`: profile, `savedAddresses`, one page of `orders` (20, newest first)                                                                                                                                |
| `account.order(number)`                                                                 | `GET /v1/account/orders/:number`               | `Order`: one of the signed-in buyer's own orders by `order.number`, no token (`order_not_found` for another buyer's)                                                                                         |
| `account.updateProfile({ name, surname, phone })`                                       | `PUT /v1/account/profile`                      | nothing                                                                                                                                                                                                      |
| `account.saveAddresses(list)`                                                           | `PUT /v1/account/addresses`                    | `SavedAddress[]` as stored (max 5, one default)                                                                                                                                                              |
| `media.url(key)`                                                                        | none                                           | absolute image URL (synchronous)                                                                                                                                                                             |

### Accounts and cart recovery

Buyers sign in at the store's **customer identity service**
(`store.identity`: `{ issuer, clientId }`, or null when the store has no
sign-in), not at commerce. The account calls (`account.get`,
`updateProfile`, `saveAddresses`) and `carts.checkout` then act as that
buyer; `account.*` reject `not_signed_in` (401) without a valid sign-in.
Save a profile (`updateProfile`) before `saveAddresses`, else
`profile_required` (409). `phone` must be a Turkish mobile number
(`invalid_request` otherwise). `Account.email` is the store's email for
the buyer, else their verified one, and null when there is neither.

A signed-in checkout orders with the buyer's verified email and links the
order to their account; a credential that does not verify is 401
`not_signed_in` (never a silent guest order).

**Browser (cookie session).** Sign in with `createBrowserIdentity` of
[`@konfiqo/web`](../web/README.md#browser-sign-in): identity sets an
HttpOnly `__Host-sid` cookie through the store's same-origin `/auth` proxy,
and the browser sends it with the account and checkout calls. Run the
storefront on the store domain with `baseUrl: '/api'`; no `session` option.
A storefront on another origin with a cross-origin `baseUrl` (for example
`https://shop.example.com/api` from `https://my-app.example.net`) can use
the catalog, carts and guest checkout, but not accounts: the cookie belongs
to the store host and the API does not allow credentialed cross-origin
requests.

**App (token session).** Sign in with `@konfiqo/client/identity` (see
[End-user sessions and sign-in](#end-user-sessions-and-sign-in)) and pass
the session to the client:

```ts
const sf = createStorefrontClient({ baseUrl, publishableKey, session });
const account = await sf.account.get(); // Authorization: DPoP + DPoP proof
```

The `session` option needs the public `https://<store domain>/api` base:
commerce checks the DPoP proof's URL against it, so `localhost` or a
path-rewriting proxy is refused.

A 401 `not_signed_in` is retried once after a token refresh; a refresh
identity refuses rejects `IdentityError` `session_expired` (sign in again).

**Server-side.** A server that renders for the buyer must forward the
buyer's cookie: every method accepts `cookie` in its options.

```ts
const sf = createStorefrontClient({ baseUrl, publishableKey });
const account = await sf.account.get(1, {
  cookie: request.headers.get('cookie') ?? undefined,
});
```

The `cookie` option is a plain request header: browsers ignore it (they send
the session cookie themselves). Forward it only from the buyer's own request,
never store it or share a client's cookie across buyers.

**Cart recovery.** An abandoned-cart e-mail links to
`<store>/cart/recover?t=<token>`. Pass `t` to `carts.recover(token)`: it
answers a **new** cart id holding the same lines (no buyer data); save it as
the buyer's cart. `invalid_recovery_token` (400) = bad link,
`cart_not_recoverable` (410) = the cart was ordered, expired or deleted.

Money is always integer **minor units** (kuruş for `TRY`). Prices you send
are ignored; every cart response is priced by the server.

**Images.** `image`, `logo` and the theme's `logo` / `favicon` / section
`image` are storage keys. `imageUrl` / `logoUrl` in responses are
**relative** (`/v1/media/<key>?pk=…`); prefix `baseUrl`, or call
`sf.media.url(key)`, which returns
`${baseUrl}/v1/media/<each segment encoded>?pk=<publishable key>` (a key
with an empty, `.` or `..` segment throws `invalid_path_segment`). The key
rides in the query because `<img>` cannot send headers; it is public.

**Cart lines** carry `purchasable` (false = no longer sold) and `inStock`
(false = fewer units left than the line asks for). Checkout refuses both:
show them and let the buyer remove or reduce.

**Line personalization.** A product can ask the buyer for one short text per
line (an engraving, a pet's name). When it does, `product.personalization` is
`{ label, required, minLength, maxLength }` (absent otherwise; lengths count
characters). Pass the text to `carts.addLine(cartId, { variantId, quantity,
personalization: 'Sarı' })`; a refused text rejects with
`invalid_personalization` (400). The same variant with a different text is a
separate line, so address lines by `line.id` in `updateLine` / `removeLine`:
it is the variant id for a line without text and `<variantId>~<12 hex>` for a
line with text (a variant id still matches a line without text). Each line
carries `personalization: string | null` and `personalizationValid`, which is
false when the stored text no longer satisfies the product's current rule;
checkout then rejects with `invalid_personalization` and `details.lineIds`:
remove those lines and add them again. `id`, `personalization` and
`personalizationValid` are required in the types and need a Konfiqo commerce
API that returns them; an older server omits them, and against one treat `id`
as `variantId`, `personalization` as null and `personalizationValid` as true.
Order lines carry `personalization?: string | null`.

### Returns

`order.returnable` says whether the buyer can open a return now:
`{ eligible, reason, deadline }`. `deadline` is 14 days after the latest
delivery, or null when no delivery date is known. Show the return form only
when `eligible` is true. Each order line has an `id` (the `lineId` to send) and
`returnableQuantity` (units still open for return). Lines with a
personalization text cannot be returned.

```ts
const returned = await client.orders.createReturn(order.id, token, {
  lines: [{ lineId: order.lines[0].id, quantity: 1, reason: 'defective' }],
  note: 'The lid is cracked.',
});
```

`order.returns` lists the returns, oldest first. A return starts as
`requested`. The store may approve it at once or leave that to the seller.
From `approved` on, the return carries `carrier`, `returnCode` and
`instructions` for sending the parcel back. Later statuses are `received`,
`refunded`, `rejected` (see `rejectionReason`) and `cancelled`. The buyer can
cancel while a return is `requested` or `approved`.

Errors: `invalid_return` (400) for a line that is not of this order, a repeated
line or too many units. `return_not_allowed` (409) when the order takes no
return now; `details.reason` is one of `unpaid`, `refunded`, `cancelled`,
`window_closed`, `open_return`, `too_many_returns` or `nothing_left`, and it is
absent when a cancel is refused because the return is no longer open.
`return_not_found` (404) for a return of another order.

### Discount codes

A cart carries one code. `carts.applyCode(cartId, code)` enters it (a second
code replaces the first) and answers the cart with the discount applied;
`carts.removeCode(cartId)` takes it off. Codes are matched without regard to
case or surrounding spaces.

```ts
try {
  const cart = await client.carts.applyCode(cartId, 'SUMMER10');
  if (cart.codeReason)
    showCodeReason(cart.codeReason); // kept, not applied
  else showApplied(cart.appliedCampaigns);
} catch (e) {
  if (isStorefrontError(e) && e.is('coupon_invalid')) {
    showCodeReason(e.details.reason); // 'unknown' | 'used_up'
  } else throw e;
}
```

A known code whose conditions do not hold now (a minimum subtotal, a date)
is kept on the cart with `codeReason` set and no discount; it applies once
they hold. `codeReason` is `expired`, `not_started`, `min_subtotal`,
`min_quantity`, `first_order_only`, `used_up`, `not_combinable_better` or
`unknown`. A code found no longer usable at checkout (another order used it,
it was switched off) stays on the cart with `codeReason` `used_up` or
`unknown` until the buyer applies a code again.

The cart is priced without the buyer: a campaign that needs the buyer (first
order only, a per-customer limit) is listed in `pendingCampaigns` until the
agreements are loaded. `carts.agreements` answers with `quote`, the totals
for this buyer: show those at the review step. Offer the code field only
when `store.hasCodeCampaigns` is true.

### Gift cards

A cart carries up to 5 gift cards. `carts.applyGiftCard(cartId, code)` adds
one after those already on the cart (the same card entered again keeps its
place) and answers the cart with every card's share; `carts.removeGiftCard(cartId, cardId)`
takes one card off (`cardId` from `cart.giftCards`), and without `cardId`
every card. Codes are matched without regard to case, dashes or spaces
(`XXXX-XXXX-XXXX-XXXX` or `XXXXXXXXXXXXXXXX`).

A gift card is a payment, not a discount: `totalMinor` stays the total. The
cards pay in the order they were entered, each up to what is left of the
total (its balance or the rest, whichever is less); `giftCards` lists them
as `{ id, last4, amountMinor }`, `giftCardMinor` is what they pay together
and `amountDueMinor = totalMinor - giftCardMinor` is what the buyer pays by
card. `giftCardLast4` is the first card's last four characters (kept for
code written for one card; `giftCards[0].last4` is the same); the full code
is never returned. `giftCardMinor`, `amountDueMinor`, `giftCardLast4` and
`giftCards` are on the `carts.agreements` `quote` too; `Order` has them with
`giftCardLast4s`, the last four of every card used (its cards' own shares
are not itemised). A fully covered order (`amountDueMinor` 0) completes at
checkout without a payment step. Absent on older APIs: read as 0,
`totalMinor` and null; `giftCards` is then the single card (with an empty
`id`, which `removeGiftCard` reads as "every card") or `[]`.

```ts
try {
  const cart = await client.carts.applyGiftCard(cartId, code);
  showGiftCard(cart.giftCardLast4, cart.giftCardMinor, cart.amountDueMinor);
} catch (e) {
  if (isStorefrontError(e) && e.is('gift_card_invalid')) {
    showGiftCardReason(e.details.reason); // 'unknown' | 'expired' | 'empty' | 'inactive' | 'too_many'
  } else throw e;
}
```

If a card stops paying after it was applied (expired, switched off,
balance used by another order), the agreements call reports it: its
`quote` carries the new `giftCards`, `giftCardMinor` and `amountDueMinor`, and
`quote.giftCardReason` (`GiftCardReason`) says why the first card that
cannot pay does not, or is null when only the shares changed; show it at the review step. A card
found `empty` stays on the cart (its balance may come back, e.g. from the
buyer's own cancelled order) and pays nothing until it does. Checkout
answers `cart_changed` only for a change after the agreements call: its
details carry the same `giftCards`, `giftCardMinor`, `amountDueMinor` and
`giftCardReason`. Offer the gift card field only when `store.hasGiftCards` is true.

**Customer.** `phone` must be a Turkish mobile number (`05XX…`, `5XX…`,
`+90…`, `0090…`; spaces, dashes, parentheses allowed); it comes back as
`90XXXXXXXXXX`. Addresses use `{ name?, phone?, email?, address | line1 +
line2?, district, city, zipCode | postalCode, country: 'TR' }`.

**Company invoice.** Offer "Bireysel / Kurumsal fatura" only when
`store.companyInvoice` is true; otherwise send no `invoice` (a person
invoice). A company invoice takes no TC kimlik no:

```ts
await client.carts.setCustomer(cartId, {
  email,
  name,
  surname,
  phone,
  invoice: {
    kind: 'company',
    title: 'Örnek Ticaret A.Ş.',
    taxNumber: '1234567890', // or a sole trader's TC kimlik no; leave out to keep the one on file
    taxOffice: 'Kadıköy',
  },
});
```

The cart shows the tax number only as `customer.invoice.taxNumberLast4`. When that
is not empty, a later save may leave `taxNumber` out to keep the stored one.

**KDV display.** `store.pricesIncludeTax` is `false` on a net-price store:
show "+ KDV" next to catalog prices. The cart then adds KDV on top
(`cart.taxMinor`, included in `totalMinor`).

**Theme.** `store.theme` is passed through as the seller stored it and is
not validated: every field is optional, unknown keys are kept. Narrow
homepage sections with `isKnownThemeSection(section)` and skip the rest;
render `richText` as text or sanitised markdown, never raw HTML.

## Errors

Every failure is a `StorefrontError` with `code`, `status` (HTTP status, `0`
without a response), `message` (for logs, not for logic) and `details`
(typed per code). `StorefrontError` extends `KonfiqoError` from
`@konfiqo/client`, the base of every error a Konfiqo client throws. Switch
on `code`. `numericCode` is the 9-digit pool code (`number | null`): the
server's `error.code`, or the SDK's own `21…` code for errors it raises
itself (`network_error` 210105001, `timeout` 210107001, `aborted`
210101003, `invalid_response` 210105002, `http_error` 210105003,
`unknown_error` 210105004, `rate_limited` 210106001, `unauthorized`
210102001, local `invalid_request` 210101001 and `checkout_incomplete`
210101002; the table is `SDK_ERROR_CODES`). Against an older API that
sends only a string key, it is the SDK's code when that key is also an SDK
key (for example `not_signed_in`), else `null`. Show
messages by `numericCode`. The API's status-level keys (`unauthorized`,
`forbidden`, `not_found`, `service_unavailable`, `internal_error`,
`too_many_failures`) are `code`s too:

```ts
import { isStorefrontError } from '@konfiqo/client/commerce';

try {
  const result = await sf.carts.checkout(cartId, { agreementsHash });
} catch (e) {
  if (!isStorefrontError(e)) throw e;
  switch (e.code) {
    case 'cart_changed':
      showNewTotals(e.details.totalMinor, e.details.lines);
      break;
    case 'out_of_stock':
      markLines(e.details.variantIds);
      break;
    case 'invalid_personalization':
      askAgain(e.details.lineIds ?? []);
      break;
    case 'checkout_incomplete':
      ask(e.details.missing);
      break;
    case 'agreements_changed':
      reloadAgreements(); // carts.agreements again, show, then checkout
      break;
    case 'legal_not_confirmed':
      showNotTakingOrders();
      break;
    case 'invalid_buyer_details':
      focusField(e.details.field);
      break;
    case 'rate_limited':
      retryIn(e.details.retryAfter ?? 5);
      break;
    default:
      showGenericError();
  }
}
```

`e.is('cart_changed')` narrows a single code the same way. `isStorefrontError(e)`
also recognises an error thrown by another installed copy of the package.
To tell any client failure from other errors, use
`e instanceof KonfiqoError` (`import { KonfiqoError } from '@konfiqo/client'`).

### API error codes

| Code                      | Status   | `details`                                                                                                                                                                                                                                          | Meaning / what to do                                                                                                                                                          |
| ------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `store_not_found`         | 404      |                                                                                                                                                                                                                                                    | bad / revoked publishable key, or the store is disabled                                                                                                                       |
| `origin_not_allowed`      | 403      |                                                                                                                                                                                                                                                    | browser `Origin` not in the store's `allowedOrigins`                                                                                                                          |
| `invalid_request`         | 400      | `{ issues: [{ path, message }] }`                                                                                                                                                                                                                  | a body or query field is invalid (e.g. `path: "phone"`)                                                                                                                       |
| `invalid_buyer_ip`        | 400      |                                                                                                                                                                                                                                                    | trusted key sent without a valid `buyerIp`                                                                                                                                    |
| `catalog_unavailable`     | 503      |                                                                                                                                                                                                                                                    | the catalog could not be read; retry later                                                                                                                                    |
| `product_not_found`       | 404      |                                                                                                                                                                                                                                                    | no sellable product with that slug                                                                                                                                            |
| `cart_not_found`          | 404      |                                                                                                                                                                                                                                                    | unknown cart (or another store's): start a new cart                                                                                                                           |
| `variant_not_found`       | 404      |                                                                                                                                                                                                                                                    | the variant is not sold                                                                                                                                                       |
| `insufficient_stock`      | 409      | `{ available }`                                                                                                                                                                                                                                    | only `available` units can be added                                                                                                                                           |
| `quantity_out_of_range`   | 400      |                                                                                                                                                                                                                                                    | a line holds 1–99 units                                                                                                                                                       |
| `too_many_lines`          | 400      |                                                                                                                                                                                                                                                    | a cart holds at most 50 lines                                                                                                                                                 |
| `line_not_found`          | 404      |                                                                                                                                                                                                                                                    | no line with that id                                                                                                                                                          |
| `invalid_shipping_option` | 400      |                                                                                                                                                                                                                                                    | the option is not offered for this cart                                                                                                                                       |
| `cart_read_only`          | 409      | `{ status: 'ordered' \| 'expired' }`                                                                                                                                                                                                               | the cart can no longer change: `expired` → start a new cart; `ordered` → show the order, or re-open payment with `REOPEN_AGREEMENTS_HASH` (step 9)                            |
| `checkout_in_progress`    | 409      |                                                                                                                                                                                                                                                    | another checkout of this cart is running: retry in a few seconds                                                                                                              |
| `checkout_incomplete`     | 400      | `{ missing: ('lines' \| 'customer' \| 'identityNumber' \| 'shippingAddress' \| 'shippingOption')[] }`                                                                                                                                              | collect what is missing                                                                                                                                                       |
| `legal_not_confirmed`     | 409      |                                                                                                                                                                                                                                                    | the store has not confirmed its legal texts and takes no orders yet: show a clear "not taking orders" message                                                                 |
| `agreements_changed`      | 409      |                                                                                                                                                                                                                                                    | the cart or a legal text changed after `carts.agreements`: load the agreements again, show them, then check out with the new hash                                             |
| `cart_incomplete`         | 409      | `{ missing }` (as `checkout_incomplete`)                                                                                                                                                                                                           | `carts.agreements` on a cart without lines, customer or address: collect what is missing, then load the agreements                                                            |
| `cart_changed`            | 409      | `{ lines, subtotalMinor, discountMinor, shippingMinor, shippingDiscountMinor, taxMinor, pricesIncludeTax, totalMinor, giftCardMinor, amountDueMinor, giftCards, giftCardReason, shippingOptions, appliedCampaigns, pendingCampaigns, codeReason }` | prices, shipping, a discount or the gift card's share changed: show the new totals, let the buyer confirm, then call checkout again. Never re-submit silently.                |
| `coupon_invalid`          | 422      | `{ reason: 'unknown' \| 'used_up' }`                                                                                                                                                                                                               | `carts.applyCode`: no such active code (`unknown`), or a single-use code already used or reserved (`used_up`). The cart is unchanged.                                         |
| `gift_card_invalid`       | 422      | `{ reason: 'unknown' \| 'expired' \| 'empty' \| 'inactive' \| 'too_many' }`                                                                                                                                                                        | `carts.applyGiftCard`: no such card, past its expiry, balance 0, switched off, or the cart holds 5 cards already. The cart is unchanged.                                      |
| `out_of_stock`            | 409      | `{ variantIds }`                                                                                                                                                                                                                                   | remove / reduce those lines                                                                                                                                                   |
| `invalid_personalization` | 400, 409 | `{ lineIds? }` (409 at checkout)                                                                                                                                                                                                                   | 400: the text breaks the product's rule (or the product asks for none). 409: those lines' stored text is no longer valid: remove each line and add it again with a valid text |
| `amount_out_of_range`     | 400      |                                                                                                                                                                                                                                                    | total not representable                                                                                                                                                       |
| `nothing_to_pay`          | 400      |                                                                                                                                                                                                                                                    | total is zero                                                                                                                                                                 |
| `invalid_buyer_details`   | 422      | `{ field }`                                                                                                                                                                                                                                        | the payment provider refused `name`, `surname`, `email`, `phone`, `identityNumber`, `shippingAddress.<f>` or `billingAddress.<f>`: let the buyer fix it, check out again      |
| `payment_unavailable`     | 502      |                                                                                                                                                                                                                                                    | payments refused or unreachable; the order was cancelled, the cart is still open                                                                                              |
| `checkout_unavailable`    | 503      |                                                                                                                                                                                                                                                    | store backend unreachable; the cart is still open, retry                                                                                                                      |
| `order_not_found`         | 404      |                                                                                                                                                                                                                                                    | unknown order or wrong token                                                                                                                                                  |
| `order_unavailable`       | 503      |                                                                                                                                                                                                                                                    | order status temporarily unavailable; poll again                                                                                                                              |
| `media_not_found`         | 404      |                                                                                                                                                                                                                                                    | (image route) key not referenced by the catalog                                                                                                                               |
| `media_unavailable`       | 503      |                                                                                                                                                                                                                                                    | (image route) image temporarily unavailable                                                                                                                                   |
| `challenge_required`      | 400      |                                                                                                                                                                                                                                                    | the store requires a checkout challenge and no token was sent: render the widget, check out with its token                                                                    |
| `challenge_failed`        | 403      |                                                                                                                                                                                                                                                    | the token was invalid, expired or already used: `reset()` the widget, check out with the new token                                                                            |
| `challenge_unavailable`   | 503      |                                                                                                                                                                                                                                                    | the challenge could not be verified right now: retry in a moment                                                                                                              |
| `too_many_open_orders`    | 429      |                                                                                                                                                                                                                                                    | too many unpaid orders from this buyer: finish or wait out a pending payment                                                                                                  |
| `too_many_orders`         | 429      |                                                                                                                                                                                                                                                    | too many orders from this buyer in a short time (mobile checkouts): wait and retry later                                                                                      |
| `not_signed_in`           | 401      |                                                                                                                                                                                                                                                    | no valid session cookie: sign in                                                                                                                                              |
| `profile_required`        | 409      |                                                                                                                                                                                                                                                    | save the profile before saving addresses                                                                                                                                      |
| `invalid_recovery_token`  | 400      |                                                                                                                                                                                                                                                    | the recovery link is malformed or not for this store                                                                                                                          |
| `cart_not_recoverable`    | 410      |                                                                                                                                                                                                                                                    | the abandoned cart was ordered, expired or deleted: start a new cart                                                                                                          |
| `unavailable`             | 503      |                                                                                                                                                                                                                                                    | the account could not be read or saved right now: retry                                                                                                                       |

### Codes the SDK assigns

| Code               | Status | `details`                   | When                                                                                                                        |
| ------------------ | ------ | --------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `rate_limited`     | 429    | `{ retryAfter? }` (seconds) | throttled (`checkout`: 5/min per key + IP); a 429 with a known code (`too_many_open_orders`) keeps that code                |
| `unauthorized`     | 401    |                             | a wrong `trustedStorefrontKey`                                                                                              |
| `http_error`       | any    |                             | an error response without an `error` code                                                                                   |
| `unknown_error`    | any    | `{ error }`                 | an `error` code this SDK version does not know                                                                              |
| `invalid_response` | 2xx    |                             | the response body is not JSON                                                                                               |
| `network_error`    | 0      |                             | the API was unreachable (DNS, TLS, offline), or the page's origin is allowed by no store (`cause` holds the original error) |
| `timeout`          | 0      | `{ timeoutMs }`             | no response within `timeoutMs`                                                                                              |
| `aborted`          | 0      |                             | your `signal` aborted the request                                                                                           |

**In browsers.** Error responses (status ≥ 400) carry CORS headers for
any origin that some store allows, and expose `Retry-After` /
`Retry-After-ip`: a browser reads every error code, including
`rate_limited` with its `retryAfter`, `store_not_found` and
`origin_not_allowed`. A `network_error` in a browser means the API could
not be reached at all, or the page's origin is in **no** store's
`allowedOrigins` (the browser then hides the response). Treat a
`network_error` on checkout as "try again in a moment", not as a decline.

**No retries.** The SDK never retries. Writes are not safely repeatable. In
particular, checking out a cart whose payment failed places a **new**
order, so retrying is your decision, per code (`checkout_in_progress`,
`checkout_unavailable`, `catalog_unavailable`, `rate_limited`).

## Payment

`carts.checkout` answers how to present payment, by `presentation`:

| `presentation` | Fields                                   | Do                                                                                                                                        |
| -------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `embedded`     | `embed: { kind, content }`, `returnUrl?` | render the provider's form in your page                                                                                                   |
| `redirect`     | `url`, `returnUrl?`                      | top-level navigation to `url` (never an iframe)                                                                                           |
| `closed`       | `page` (+ `orderStatus`)                 | payment cannot be (re)opened: show the order status page. `page` is `paid`, `cancelled`, `processing`, `expired`, `failed` or `not_found` |

`returnUrl` (on `embedded` and `redirect`) is the exact URL commerce gave the
provider to come back to. A native app that shows payment in a web view
closes it on the first navigation whose URL, without query and fragment,
equals `returnUrl`'s, then reads the order (`account.order`): the order's
status decides the outcome, never the URL. It is absent when the caller is
not the order's buyer (a reopen) or commerce could not read it back, and
`closed` never has it.

Present it with `mountPayment` from
[`@konfiqo/web`](https://github.com/Konfiqo/client-sdk/tree/main/packages/web#payment), or with `<PaymentForm>` from
`@konfiqo/web/react`. Pass it only the **unmodified result of
`checkout()`**: the embedded content is executed as script. Keep the
returned `token` (with the `orderId`): it is returned only once and is the
buyer's only key to the order page.

## Blog

`blog.list` pages through the published posts, newest first. A post
carries `slug`, `title`, `summary`, `coverImage`, `coverImageUrl`,
`publishedAt` and `updatedAt`. `blog.get(slug)` adds `metaDescription`
(the summary when the seller wrote none) and `tree`, the body as a Markdoc
tree you render like store content. An unknown, draft or not yet published
post rejects with `blog_post_not_found`.

`coverImageUrl` is relative (`/v1/media/<key>?pk=<key>`): prefix the API
origin, or use `client.media.url(post.coverImage)`.

```ts
const { items, pagination } = await sf.blog.list({ page: 1, pageSize: 12 });
const post = await sf.blog.get(items[0].slug);
```

## Legal texts and agreements

`Store.legal` is gone. The six legal texts are store content under fixed
keys, listed in `LEGAL_KEYS` (type `LegalKey`): `legal.kvkk`,
`legal.privacy`, `legal.preliminary-information`, `legal.distance-sales`,
`legal.returns` and `legal.cookies`. Build each public legal page with
`getContent`; the answer is a Markdoc tree you render (`<Content>` from
`@konfiqo/web/react`). A text the seller has not written is answered with
`content_not_found`: show a "missing" notice on that page.

```ts
import { LEGAL_KEYS } from '@konfiqo/client/commerce';

const pages = await Promise.all(
  LEGAL_KEYS.map((key) => sf.getContent(key).catch(() => null)),
);
```

`store.company` holds the seller's title, address, tax office, tax number,
MERSIS number and KEP address (each `string | null`) for an imprint or
footer.

Two of the texts are order documents: the preliminary information and the
distance sales agreement. They contain the buyer's name, address and
items, so they must be shown **filled in for the cart** before payment:

1. Once the cart has lines, a customer and an address, call
   `carts.agreements(cartId)`. It answers `{ orderNumber, documents,
agreementsHash, quote }`. The `documents` are `{ key, title, tree }`;
   `quote` holds the totals for this buyer (see
   [Discount codes](#discount-codes)), null on older APIs.
2. Show the documents and ask the buyer to accept them. Call
   `carts.agreements` again after every change to the cart.
3. Check out with the hash:
   `carts.checkout(cartId, { agreementsHash, turnstileToken? })`.
4. If the cart or a legal text changed in between, checkout fails with
   `agreements_changed` and creates no order. Load the agreements again,
   show the new texts and let the buyer accept them. Never reuse the old
   hash.
5. A store that has not confirmed its legal texts refuses both calls with
   `legal_not_confirmed`: tell the buyer the store is not taking orders.

The order the buyer opens later (`orders.get`) carries `agreements`, the
documents exactly as the buyer accepted them.

## Checkout challenge

A store can require a bot challenge (Cloudflare Turnstile) on checkout.
`store.checkoutChallenge` is then `{ provider: 'turnstile', siteKey }`
(`null` or absent: no challenge).

Render the widget with `renderTurnstile` from
[`@konfiqo/web`](https://github.com/Konfiqo/client-sdk/tree/main/packages/web#checkout-challenge) (or `<CheckoutChallenge>`
from `@konfiqo/web/react`) and pass its token to
`carts.checkout(cartId, { agreementsHash, turnstileToken })`.

- Tokens are **single-use** and expire after about 5 minutes: reset the
  widget after every checkout call, successful or not
  (`challenge_failed` = used, expired or invalid token).
- On your own site, the widget only works on hostnames Cloudflare knows
  for the store's site key: your domain must be one of the store's domains
  / `allowedOrigins` **and** in the widget's hostname list (ask the store
  operator).
- Re-opening payment on an already ordered cart needs no token.
- With a Content Security Policy, allow `https://challenges.cloudflare.com`
  in `script-src` and `frame-src`.

## Cookies

`store.cookies` lists the cookies the store uses (`CookieInfo`: `name`,
`category` of `'necessary' | 'analytics' | 'marketing'`, `purpose` in the
store's language, `durationDays`). It is empty when the store uses no
optional cookie: then nothing needs the shopper's consent.
`store.consentVersion` identifies the set of optional cookies ('' when
none); a consent given for another version should be asked again.
The cookie policy text is the content `legal.cookies` (see
[Legal texts and agreements](#legal-texts-and-agreements)). `cookies` and
`consentVersion` are absent from API versions before cookie consent: treat
them as `[]` and `''`.

Server-safe helpers for a store's own host (no browser API, so they run in
server components):

- `onDefaultDomain(host, suffix)` tells whether `host` is the default store
  domain suffix or a subdomain of it (case-insensitive; `false` without a
  suffix).
- `pixelsForHost(adPixels, defaultDomain)` keeps only Google on a default
  domain: Meta and TikTok write their cookies to the registrable
  domain, which every default store domain shares.
- `cookiesForHost(cookies, defaultDomain)` drops the `customDomainOnly`
  cookies on a default domain, and returns an empty list when no optional
  cookie is left (then no consent is needed).

`@konfiqo/web/react` has the consent state, store analytics and the
ad-pixel loader that use them.

## Helpers

- `formatMoney(minor, currency, locale?)` formats with `Intl.NumberFormat`
  and the currency's own minor digits: `formatMoney(14990, 'TRY', 'tr-TR')` →
  `₺149,90`.
- `loadCartId(storage, storeId)`, `saveCartId(storage, storeId, cartId)` and
  `clearCartId(storage, storeId)` remember the cart per store in
  `localStorage` (or any `{ getItem, setItem, removeItem }`). Key
  `storefront:cart:<storeId>`. They never throw: no storage (SSR), a
  throwing storage (private mode) → `null` / `false`.
- `cookieCartStorage()` offers the same interface over the first-party
  `__Host-konfiqo_cart` cookie, which the hosted checkout on a store domain
  reads too.
- **Clearing a cart on a store domain.** A frontend served on the store's
  own domain shares both the cookie and `localStorage` with the hosted
  storefront, which restores a cart id from `localStorage` whenever the
  cookie is missing (Safari expires script-written cookies after 7 days).
  `clearCartId(localStorage, …)` or `cookieCartStorage().removeItem` on
  their own are therefore not enough: neither writes the
  `storefront:cart:<storeId>:cleared` tombstone, so the old cart comes back.
  Clear through `@konfiqo/client-react`'s `defaultCartStorage()` (or
  `useCartStorage()`), e.g. `clearCartId(defaultCartStorage(), storeId)`,
  which clears the cookie and `localStorage` and writes the tombstone. On
  your own domain (not a store domain) `localStorage` alone is fine.
- **`storeId`** is any string that is stable for one store and different
  between stores: it only names the storage key. The API does not return a
  store id; use the publishable key (it is public anyway), or a string the
  store operator gives you. Changing it later forgets carts saved under the
  old value.

## Build your own storefront

1. **Operator setup.** Ask the store operator to:
   - mint a `pk_live_…` publishable key for you;
   - list your site's exact origins (`https://shop.example.com`, plus
     `http://localhost:3000` for development) in the store's
     `allowedOrigins` (not as a store _domain_: store domains are routed
     to the hosted storefront);
   - set the store's `orderStatusUrl` to **your** order page, e.g.
     `https://shop.example.com/orders/{orderId}?token={token}` (step 8);
   - add your origin to the tenant's payments connection **allowed return
     addresses** (`allowedReturnOrigins`), else checkout fails with
     `payment_unavailable`;
   - if the store uses a checkout challenge, add your hostname to its
     Turnstile widget's hostname list, else checkout fails with
     `challenge_failed`.

2. **CORS and `allowedOrigins`.** <a id="cors-and-allowedorigins"></a>
   Browser requests must come from one of those origins, else 403
   `origin_not_allowed` (an origin that no store allows at all sees
   `network_error` instead). The API
   allows only the `content-type`, `x-konfiqo-publishable-key` and (on
   checkout) `x-konfiqo-turnstile-token` request headers cross-origin. Server-side requests (no `Origin`) are always
   allowed.

3. **Catalog.** `store.get()` for name, currency, language, theme and company
   details; legal pages through `getContent(LEGAL_KEYS…)`;
   `categories.list()`, `products.list()`, `products.get(slug)`. Build
   variant pickers from `variant.optionValues`; disable variants with
   `available === 0`.

4. **Cart.** `carts.create()` once, `saveCartId(localStorage, storeId, cart.id)`.
   The cart id is a bearer capability; keep it in the buyer's browser
   only. On `cart_not_found` or `cart_read_only` with `status: 'expired'`,
   `clearCartId` and create a new cart (on a store domain, through
   `@konfiqo/client-react`'s storage: see "Clearing a cart on a store domain").
   Carts live 7 days.

5. **Checkout form.** `setCustomer` (Turkish mobile number; the **identity
   number** (TC kimlik no, 11 digits) is required by the payment
   provider, is stored sealed, is never returned (`identityNumberProvided`
   tells you one is on file) and can be omitted on later calls to keep the
   one on file; show a KVKK notice next to the field), `setAddress`,
   `shippingOptions` + `setShippingOption`.

6. **Agreements.** Call `carts.agreements(cartId)`, show its `documents`
   next to a confirmation checkbox, and keep its `agreementsHash`. Call it
   again after any cart change. `legal_not_confirmed` means the store takes
   no orders yet.

7. **Pay.** If `store.checkoutChallenge` is set, render the challenge
   widget first ([below](#checkout-challenge)). `carts.checkout(cartId, { agreementsHash, turnstileToken })`. Handle
   `agreements_changed` by loading the agreements again. Store the returned `token` with the
   `orderId`; it is returned only once and is the buyer's only key to the
   order page. Then `mountPayment` (`@konfiqo/web`). Handle `cart_changed` by showing the
   new totals and asking the buyer to confirm before calling checkout
   again; never charge silently.

8. **Return URL.** The store's `orderStatusUrl`
   (`https://shop.example.com/orders/{orderId}?token={token}`) is where the
   payment provider sends the buyer back. Serve that page: read
   `orders.get(orderId, token)` and poll with backoff until the order is
   settled: `status` is anything past `pendingPayment` (`paid`,
   `fulfilling`, `shipped`, `delivered`, `cancelled`, `refunded`, …), or it
   is still `pendingPayment` but `paymentStatus` is `failed` or `expired`
   (offer to check out again, step 9). `paymentStatus: 'processing'` means
   the payment succeeded and the order is being updated: keep polling.
   `isOrderSettled(order)` in `@konfiqo/client-react` implements this
   rule. Do not send the token to analytics or logs.

9. **Failed payments.** A declined, failed or expired payment cancels the
   order, but the cart is **not** lost: the next `carts.get` or
   `carts.checkout` reopens it (`status: 'open'`). The buyer re-enters
   nothing, including the identity number, which stays sealed on the cart
   until the order is paid or the cart expires. The new order gets a new
   order number, so the agreements the buyer accepted no longer match:
   checkout answers `agreements_changed`. Call `carts.agreements(cartId)`
   again, show the documents, ask the buyer to accept them, and check out
   with the new `agreementsHash`. That checkout places a new order (new
   `orderId`, new `token`) with the same lines, buyer and addresses.

   **Re-opening a pending payment.** On an `ordered` cart whose payment is
   still pending, `carts.agreements` answers `cart_read_only`, so there is
   no new hash. Call
   `carts.checkout(cartId, { agreementsHash: REOPEN_AGREEMENTS_HASH })`
   (exported by `@konfiqo/client/commerce`). Commerce re-opens the same payment (no new
   order) and does not read the hash on this path. If the old order was
   cancelled in the meantime, checkout answers `agreements_changed`:
   handle it as above. Stock is reserved for a pending order for up to
   24 h.

10. **Secrets.** The publishable key is the only key that belongs in client
    code. The tenant API key, the operator key and the trusted storefront
    key are server secrets: never put them in a browser bundle, a mobile
    app or a public repository.

11. **Errors.** Map every code in the [table](#api-error-codes) to copy in
    your languages; never show `message` to buyers.

## End-user sessions and sign-in

A native app (or a server acting for one) signs a customer in with a code
and keeps a `Session` (a browser uses cookie sessions instead:
`createBrowserIdentity` of `@konfiqo/web`): DPoP-bound tokens (RFC 9449) and the key they are
bound to. The session signs every request (`Authorization: DPoP <token>`
plus a `DPoP` proof) and refreshes the tokens when they expire.

```ts
import {
  createSession,
  memoryTokenStore,
  webCryptoDpopSigner,
} from '@konfiqo/client';
import { createIdentityClient } from '@konfiqo/client/identity';

const session = createSession({
  issuer: 'https://id.acme.example', // the identity issuer origin
  clientId: 'acme-app', // a native client of that issuer
  tokenStore: memoryTokenStore(), // use secure storage in an app
  dpop: await webCryptoDpopSigner(),
});
const identity = createIdentityClient({
  issuer: 'https://id.acme.example',
  clientId: 'acme-app',
  session,
});

const flow = await identity.startLogin();
await identity.requestCode(flow, 'buyer@acme.example'); // or a phone number
const result = await identity.verifyCode(flow, '123456');
if ('state' in result) {
  // 'password_required': no session yet, set a password on the same flow
  await identity.setPassword(flow, 'a long passphrase');
}
await identity.userinfo(); // { sub, email, email_verified, … }
await identity.signOut(); // revokes the refresh token, clears the store
```

- **Passwords.** Each flow carries the tenant's `passwordPolicy`
  (`'off'`, `'optional'` or `'required'`; `'off'` when the server does not
  say). `password` is in `flow.methods` when this client may use it.
  - `identity.signInWithPassword(flow, identifier, password)` signs in with
    a DPoP proof of the session's key and stores the tokens like
    `verifyCode`. It resolves `{ registered, passwordSet }`
    (`SignInResult`). One `invalid_credentials` (400) covers an unknown
    identifier, a missing or wrong password and a blocked password path;
    `method_not_allowed` when the flow does not offer `password`.
  - `identity.verifyCode(flow, code)` resolves
    `{ state: 'password_required' }` (`PasswordRequired`) instead of a
    sign-in when a password must be set first: a recovery, or policy
    `'required'` on an account without one. Nothing is stored yet.
  - `identity.setPassword(flow, password)` completes that step with the
    same session (identity binds the step to the key that checked the
    code; another key gets `invalid_request`) and stores the tokens. Rule
    refusals: `password_too_short`, `password_too_long` (8 to 128
    characters), `password_too_common`, `password_contains_identifier`;
    `password_not_allowed` after the tenant turned passwords off.
  - `identity.startLogin({ intent: 'recover' })` ("Şifremi unuttum") starts
    a recovery: `requestCode`, `verifyCode` (answers `password_required`),
    then `setPassword`. It is refused with `password_not_allowed` where the
    flow does not offer `password`. Setting a password ends the user's
    other sessions.
  - Types: `PasswordPolicy`, `PasswordRequired`, `SignInResult`,
    `StartLoginOptions` (`intent` plus `signal`).
- **React Native.** `@konfiqo/react-native` provides `createNativeSession`
  (key and tokens in `expo-secure-store`, no WebCrypto). A custom
  `DpopSigner` may also supply `sha256(data)` and `randomBytes(length)`,
  which `createDpopProof` then uses instead of `crypto`.
- **Keys.** `webCryptoDpopSigner()` makes an ES256 (P-256) key pair whose
  private key is not extractable. Tokens only work with the key they were
  issued for: keep `signer.keyPair` (a `CryptoKeyPair`, storable as is in
  IndexedDB) next to the tokens, and pass it back,
  `webCryptoDpopSigner(keyPair)`, after a restart.
- **Token store.** `TokenStore` is `get` / `set` / `clear` of `Tokens`
  (`accessToken`, `refreshToken`, `expiresAt` in Unix milliseconds).
  `memoryTokenStore()` keeps them in memory only.
- **Signing other requests.** `session.authorize({method, url})` answers the
  `authorization` and `dpop` headers for one request (`{}` when signed out),
  refreshing an access token that expires within 30 s first. Give the
  session as `auth` to `createTransport` and every request is signed; a
  request refused as unauthenticated (401 with `WWW-Authenticate: DPoP …`,
  or the code `not_signed_in` or `invalid_token`) is sent again once after
  `session.refresh()`. Any other 401 is not retried.
- **Refresh.** `session.refresh()` rotates the refresh token
  (`POST /oauth2/token`); concurrent calls of one session share one
  request. When identity refuses the stored refresh token
  (`invalid_grant`, `invalid_client`), the tokens are cleared and it throws
  `IdentityError` `session_expired`: sign in again. Any other failure (no
  answer, a 429, another 4xx, a 5xx) keeps the tokens and throws identity's
  error; try again later. A refresh still running when the session is
  cleared or signed in again does not write its tokens.
- **Lost responses.** Identity rotates the refresh token on every use. If
  the answer is lost (the app was killed, the network dropped), the old
  token stays stored; using it again within 10 seconds is refused without
  harm, but later it counts as a reuse and identity revokes the whole
  session: the user must sign in again.
- **Several tabs or processes on one store.** Each `Session` coordinates
  only its own refreshes. When a persistent store is shared (tabs,
  workers), the loser of a refresh race keeps the winner's tokens instead
  of signing out, but both send the same refresh token. Serialize refreshes
  across contexts, for example with the Web Locks API:

  ```ts
  const session = createSession({ issuer, clientId, tokenStore, dpop });
  const refresh = session.refresh.bind(session);
  session.refresh = (rejected) =>
    navigator.locks.request('acme-identity-refresh', () => refresh(rejected));
  ```

- **Commerce.** Pass the session to
  `createStorefrontClient({ ..., session })`: the account calls and
  checkout are signed (see [Accounts](#accounts-and-cart-recovery)).
  `scripts/native-smoke.mjs` in the repository runs the whole path against
  a live store.
- **Settings.** `identity.startSettings()` and
  `identity.submitSettings(flow, step)` change an email or phone, re-verify
  or delete the account (`{method: 'delete_account', code}` also clears the
  tokens). A settings flow also has `passwordSet` (whether the user has a
  password). The password steps answer `{ state: 'done', passwordSet }`:
  - `{method: 'password', password}` sets or replaces the password. It
    needs a code re-verification in the same flow first
    (`{method: 'code', identifier, intent: 'reverify'}`, then the code),
    else 403 `reverification_required`.
  - `{method: 'password', password, current_password}` changes it; a wrong
    current password is `invalid_credentials`.
  - `{method: 'password', remove: true}` removes it (needs the
    re-verification; `password_not_allowed` unless the policy is
    `'optional'`).
  - Every password step is `password_not_allowed` where the flow does not
    offer `password`. A write ends the user's other sessions.
- **Errors.** Every failure is an `IdentityError` (a `KonfiqoError`) with
  `code` (the identity `error` code, such as `invalid_code`,
  `flow_not_found`, `too_many_code_requests`, `invalid_credentials` or
  `password_too_short`, or one of the SDK's:
  `session_expired`, `not_signed_in`, `http_error`, `invalid_response`,
  `network_error`, `timeout`, `aborted`), `status` (`0` without a
  response) and `numericCode`: the 9-digit pool code from identity's
  `error.code` (`error_code` on the OAuth routes), or the SDK's `21…` code
  for its own errors; `null` against an older identity.

## Loyalty

`@konfiqo/client/loyalty` reads the signed-in customer's loyalty summary and
point history from the app gateway. Every call is signed by the customer's
`Session` (see above), so sign in first; without tokens a call throws
`not_signed_in` and sends nothing.

```ts
import { createLoyaltyClient, isLoyaltyError } from '@konfiqo/client/loyalty';

const loyalty = createLoyaltyClient({ session }); // baseUrl: DEFAULT_GATEWAY_URL

const me = await loyalty.me(); // LoyaltySummary | null
if (me) {
  me.balance; // points the customer can spend
  me.pending; // earned, not yet available
  me.expiringSoon; // { points, by } (`by` is null when nothing expires)
  me.tier; // { name, label } (`label` may be null), or null without a tier
  me.nextTier; // { name, pointsToGo }, or null at the top tier
  me.program; // { currency } (`currency` may be null), or null
}

let page = await loyalty.movements({ limit: 20 });
const all = [...page.items];
while (page.nextCursor) {
  page = await loyalty.movements({ limit: 20, cursor: page.nextCursor });
  all.push(...page.items);
}
```

- **`me()`** answers `null` only when loyalty is not set up for this store
  (code `120103001`, `LOYALTY_NOT_FOUND`); every other failure throws. A
  customer without a loyalty account is not `null`: they get a summary with
  zeros and `tier: null`.
- **`movements({ limit?, cursor? })`** (`LoyaltyMovementsParams`) returns
  `{ items, nextCursor }`, newest first; `nextCursor` is `null` on the last
  page. `limit` is an integer from 1 to 50 (anything else rejects with a
  `TypeError` before a request is sent); `cursor` is the previous page's
  `nextCursor`. A movement has `type` (`earn`, `release`, `reverse`,
  `expire`, `adjust`, `convert`; unknown values pass through), `points`,
  `occurredAt` and, when they apply, `availableAt`, `expiresAt` and
  `orderId`.
- **Options.** `baseUrl` (default `DEFAULT_GATEWAY_URL`), `fetch` and
  `timeoutMs`; both calls take `{ signal }`. `baseUrl` must be the gateway's
  public origin: the gateway checks the DPoP proof's URL against it, so a
  call through another origin (a proxy) gets 401 every time.
- **React Native.** Use [`@konfiqo/react-native`](../react-native/README.md):
  `createNativeSession` gives a `Session` with a DPoP signer that works in
  the app and tokens in `expo-secure-store`, as `webCryptoDpopSigner()`
  needs the Web Crypto API.
- **Errors.** A failed call rejects with a `LoyaltyError` (a `KonfiqoError`;
  test with `isLoyaltyError`, which also recognises one from another copy of
  the SDK) with `key`, `code` (the 9-digit pool code: the service's, or the
  SDK's `21…` code for SDK failures, e.g. `network_error` 210105001) and
  `status` (`0` without a response). Switch on `code` or `key`, never on
  `message`. The SDK's own keys: `network_error`, `timeout`, `aborted`,
  `invalid_response`, `not_signed_in`, `http_error`. A 401 is retried once
  after a token refresh; a refresh identity refuses rejects `IdentityError`
  `session_expired` (sign in again), and a refresh that fails otherwise
  rejects identity's error (e.g. `network_error`, `timeout`).

  | `code`      | `key`                  | When                                                          |
  | ----------- | ---------------------- | ------------------------------------------------------------- |
  | `110102001` | `unauthorized`         | The session is not accepted (401).                            |
  | `110105001` | `identity_unavailable` | The gateway could not reach identity (503).                   |
  | `110109001` | `internal_error`       | The gateway failed (500).                                     |
  | `110303001` | `not_found`            | The gateway has no such route (404).                          |
  | `110406001` | `rate_limited`         | Too many requests.                                            |
  | `110305001` | `upstream_unavailable` | The gateway could not reach loyalty.                          |
  | `120101001` | `invalid_limit`        | `limit` outside 1 to 50.                                      |
  | `120101002` | `invalid_cursor`       | A `cursor` that loyalty does not accept.                      |
  | `120103001` | `not_found`            | Loyalty is not set up for this store (`me()` answers `null`). |
  | `120105001` | `loyalty_unavailable`  | The loyalty service cannot answer for now.                    |

## Wallet

`@konfiqo/client/wallet` reads the signed-in customer's wallet from the app
gateway and starts card top-ups. Every call is signed by the customer's
`Session` (see above); there is no guest wallet, so without tokens a call
throws `not_signed_in` and sends nothing. Money is integer minor units of
`currency` (`TRY`).

```ts
import { createWalletClient, isWalletError } from '@konfiqo/client/wallet';

const wallet = createWalletClient({ session }); // baseUrl: DEFAULT_GATEWAY_URL

const me = await wallet.me();
me.mainMinor; // spendable money
me.bonusMinor; // bonus balance
me.availableMinor; // main + bonus - held
me.limits; // { topupMinMinor, topupMaxMinor, dailyTopupMaxMinor, maxBalanceMinor, presetAmountsMinor }

const page = await wallet.movements({ limit: 20, type: 'topup' });
const receipt = await wallet.movement(page.items[0].id);

const top = await wallet.startTopup({
  amountMinor: 5000,
  buyer: {
    name: 'Ada',
    surname: 'Lovelace',
    gsmNumber: '05321234567',
    identityNumber: '10000000146',
    email: 'ada@example.com',
    address: 'Somewhere 1',
    city: 'Istanbul',
  },
});
// top.presentation === 'redirect' ? open top.url : render top.embed
// after the provider returns the customer:
const state = await wallet.topup(top.id); // state.state: pending | settled | failed | expired
```

- **`me()`** returns zeros for a customer without a wallet (none is created).
  A store that has not enabled the wallet rejects with `wallet_not_enabled`
  (`190103001`, `WALLET_NOT_ENABLED`).
- **`movements({ limit?, cursor?, type?, from?, to? })`** returns
  `{ items, nextCursor }`, newest first. `limit` is an integer from 1 to 50
  (anything else rejects with a `TypeError` before a request); `from` and
  `to` are RFC 3339 instants. **`movement(id)`** is one receipt: the item
  plus `reference.kind`, `issuerName` and `tenantName`.
- **`startTopup({ amountMinor, buyer, idempotencyKey? })`** sends the
  `Idempotency-Key` header the service requires: yours (1 to 128 visible
  ASCII characters) or a generated UUID. The SDK's own retry after a token
  refresh reuses the key. To retry safely after a lost response, pass your
  own key and repeat the call: the same key and body return the first
  answer; the same key with another body is `idempotency_conflict`. The
  buyer data goes to the payment provider and is not stored by the service.
  `amountMinor` must be a positive integer (else `TypeError`) and within the
  store's limits.
- **Options and React Native** as for loyalty: `baseUrl`, `fetch`,
  `timeoutMs`, `{ signal }` per call; use `createNativeSession` from
  [`@konfiqo/react-native`](../react-native/README.md) in an app.
- **Errors.** `WalletError` (`isWalletError`) with `key`, `code` and `status`,
  coded like `LoyaltyError`; SDK keys are `network_error`, `timeout`,
  `aborted`, `invalid_response`, `not_signed_in`, `http_error`. A 401 is
  retried once after a token refresh. Wallet service codes:

  | `code`      | `key`                      | When                                      |
  | ----------- | -------------------------- | ----------------------------------------- |
  | `190101001` | `invalid_amount`           | `amountMinor` missing or not positive.    |
  | `190101002` | `amount_below_minimum`     | Below the store's minimum.                |
  | `190101003` | `amount_above_maximum`     | Above the store's maximum.                |
  | `190101004` | `idempotency_key_required` | No usable `Idempotency-Key`.              |
  | `190101005` | `invalid_buyer`            | A buyer field is missing or malformed.    |
  | `190101006` | `invalid_cursor`           | A `cursor` the service does not accept.   |
  | `190101007` | `invalid_limit`            | `limit` outside 1 to 50.                  |
  | `190103001` | `wallet_not_enabled`       | The store has no wallet.                  |
  | `190103002` | `topup_not_found`          | No such top-up of this customer.          |
  | `190103003` | `movement_not_found`       | No such movement of this customer.        |
  | `190104001` | `idempotency_conflict`     | The key was used with another body.       |
  | `190104002` | `topup_return_url_missing` | The store has no top-up return URL.       |
  | `190105001` | `payments_unavailable`     | The payment provider cannot be reached.   |
  | `190105002` | `tenant_unavailable`       | The store cannot be reached.              |
  | `190106001` | `daily_topup_limit`        | The day's top-up limit would be exceeded. |
  | `190106002` | `balance_limit`            | The maximum balance would be exceeded.    |

  The gateway's own codes (`110102001` unauthorized, `110305001`
  upstream unavailable, ...) are the ones listed under Loyalty.

## Notifications

`@konfiqo/client/notifications` registers this app install as a push device
and reads its topics and inbox through the app gateway, for guests and
signed-in customers alike, and reads or changes the signed-in customer's
marketing consent per channel.

```ts
import {
  createNotificationsClient,
  isNotificationsError,
} from '@konfiqo/client/notifications';

const notifications = createNotificationsClient({
  session, // optional: signed in, calls are DPoP-signed
  clientId: '<app client id (a UUID)>',
  deviceStore, // { get, set, clear } of the device secret, e.g. secure storage
}); // baseUrl: DEFAULT_GATEWAY_URL

if ((await deviceStore.get()) === null) {
  await notifications.register({
    expoPushToken,
    platform: 'ios', // or 'android'
    appVersion: '1.4.0',
  });
} else {
  // platform lets the client register again if the device was removed.
  await notifications.refresh({
    expoPushToken,
    appVersion: '1.4.0',
    platform: 'ios',
  });
}

const topics = await notifications.topics(); // [{ key, label, subscribed }]
await notifications.setTopics(['news']); // exactly these subscriptions

let page = await notifications.inbox(); // { items, unread }, newest first
const older = page.items.at(-1);
if (older) page = await notifications.inbox({ before: older.at });
await notifications.markRead(page.items[0]!.id);

// Signed in only:
const consents = await notifications.consents();
// { email, sms, whatsapp, push, textVersion }
await notifications.setConsents({ email: true, textVersion: 'v3' });
```

- **Guest or signed in.** While the `session` is signed in, every call
  carries the session's DPoP headers and nothing else names the app. Without
  a session, or signed out, calls are guest calls: they send
  `x-konfiqo-client: <clientId>` and no `Authorization` or `DPoP`. A
  signed-in call whose token is refused is refreshed and retried once, never
  sent again as a guest. Guests may register, refresh, read and set topics,
  and read and mark the inbox; `consents()` and `setConsents()` reject
  `not_signed_in` without a request.
- **The device secret.** `register` creates a device and stores its secret
  with `deviceStore.set`; the secret is in that one answer only, so keep it
  where the app keeps credentials. Every later call sends it as
  `x-device-secret`. Register once per install; afterwards call
  `refresh({ expoPushToken?, appVersion?, platform? })` at every start, when
  the token or version changes, and after every sign-in and sign-out (it
  links the device to the signed-in customer, or unlinks it for a guest).
  `platform` is not sent; it only lets the client register again (below).
  Topics stay.
- **An unknown device.** A device call answered `device_unknown` (404,
  `220102003`, `NOTIFICATIONS_DEVICE_UNKNOWN`; for example a device removed
  after 60 days unseen) clears the stored secret, registers again once with
  the last registration input this client knows, and retries the call once.
  The input comes from `register`, or from a `refresh` with
  `expoPushToken`, `appVersion` and `platform` (so pass all three at start),
  and later refreshes update it. Without known input, or when that
  registration fails, the `device_unknown` is surfaced (the hooks show
  `unregistered`), and the app registers.
- **The inbox** answers at most `NOTIFICATIONS_INBOX_PAGE_SIZE` (50) items
  per page; a shorter page is the last. The next page is
  `inbox({ before: <last item's at> })`. An item
  (`NotificationsInboxItem`) has `id`, `kind` (`topic` or `personal`),
  `topic` (the topic key of a topic item, `null` for a personal one, and
  `null` when an older service leaves it out), `title`, `body`, `link` (or
  `null`), `at` and `read`. A `topic` that is neither a string nor `null`
  rejects `invalid_response`. `unread` of the page is the total of the whole
  inbox, the same on every page (`null` when an older service leaves it out).
  A guest sees the items of their subscribed
  topics of the last 30 days, a signed-in customer also their own items
  (once the device is linked).
- **Consent.** `setConsents({ email?, sms?, whatsapp?, push?, textVersion })`
  grants (`true`) or withdraws (`false`) per channel; omitted channels stay.
  `textVersion` names the consent text the customer was shown (required).
  It answers the state after the change, as `consents()` does.
- **Options.** `baseUrl` (default `DEFAULT_GATEWAY_URL`), `fetch` and
  `timeoutMs`; every call takes `{ signal }`. As for loyalty, `baseUrl` must
  be the gateway's public origin.
- **Errors.** A failed call rejects with a `NotificationsError` (a
  `KonfiqoError`; test with `isNotificationsError`) with `key`, `code` and
  `status`, as `LoyaltyError` does; the SDK's own keys are the same
  (`network_error`, `timeout`, `aborted`, `invalid_response`,
  `not_signed_in`, `http_error`). The gateway's codes are those of the
  loyalty table above. The notifications service answers:

  | `code`      | `key`                          | When                                                  |
  | ----------- | ------------------------------ | ----------------------------------------------------- |
  | `220101001` | `invalid_request`              | A malformed body or query parameter (400).            |
  | `220101002` | `unknown_topic`                | `setTopics` names an unknown or inactive topic (400). |
  | `220102003` | `device_unknown`               | The device secret names no device (404); see above.   |
  | `220103001` | `inbox_item_not_found`         | `markRead` names no item this device can see (404).   |
  | `220105001` | `topics_unavailable`           | The topics could not be read for now (502).           |
  | `220105002` | `notifications_not_configured` | Notifications are not set up for this store (503).    |
  | `220301001` | `invalid_consent_body`         | A malformed consent body or `textVersion` (400).      |
  | `220305001` | `consents_not_configured`      | Consent is not set up for this store (503).           |
  | `220305002` | `consents_unavailable`         | Consent could not be read or written for now (502).   |
  | `220305003` | `consent_write_refused`        | The store refused the consent change (502).           |
  | `220909001` | `internal_error`               | The notifications service failed (500).               |

## Branding

`@konfiqo/client/branding` reads the public look of the business an app belongs
to from the app gateway (`/v1/branding`), as it was set in the panel. It needs
no signed-in customer.

```ts
import { createBrandingClient } from '@konfiqo/client/branding';

const branding = createBrandingClient({ clientId }); // the app client id
const { name, logoUrl, theme } = await branding.read();
```

- `theme` is a `@konfiqo/theme` document, unchecked: pass it to
  `validateThemeDocument`. `null` means the business chose none (use the
  app's own); absent means it is not known right now (keep the one in use).
- `logoUrl` is a signed address that stops working within hours: do not
  store it.
- A failure is a `BrandingError` (`isBrandingError`), for example
  `upstream_unavailable` (503) while the business's look is not known yet.

`useBranding` of `@konfiqo/client-react` keeps the last seen look and reads it
again when the app comes back to the front.

## Content

`@konfiqo/client/content` reads an app's published content from the app
gateway (`/v1/content`): screen layouts, posts, pages (for example legal
texts), stories and banner slots. Content is the same for guests and
signed-in customers.

```ts
import { createContentClient, isContentError } from '@konfiqo/client/content';

const content = createContentClient({
  clientId: '00000000-0000-4000-8000-000000000000', // the app client id
  session, // optional; signed in, calls carry its DPoP headers
  locale: 'tr', // optional: 'tr' or 'en'; omitted, the service answers 'tr'
});

const home = await content.layout('home'); // Layout | null
const page1 = await content.posts({ tag: 'news', limit: 20 });
const page2 = await content.posts({ tag: 'news', cursor: page1.nextCursor! });
const post = await content.post('season-opener'); // Post | null
const terms = await content.page('legal.terms'); // Page | null
const stories = await content.stories();
const slot = await content.bannerSlot('home-top'); // BannerSlot | null
```

- **Every call** sends `x-konfiqo-client`. With a signed-in `session` it
  also sends the session's DPoP headers; when the session can no longer
  refresh (`session_expired`), the read is sent again once as a guest and
  the session is left as it is. Options: `baseUrl` (default
  `DEFAULT_GATEWAY_URL`), `fetch`, `timeoutMs`; every call takes
  `{ signal }`.
- **Keyed reads** (`layout`, `post`, `page`, `bannerSlot`) resolve `null`
  when there is nothing with that key (`content_not_found`). `posts` pages
  newest first by `nextCursor` (`null` on the last page); `limit` is 1 to
  `CONTENT_POSTS_MAX_LIMIT` (50).
- **Bodies.** `Post.body` and `Page.body` are `Block[]`: `paragraph`,
  `heading` (level 2 or 3), `list`, `quote` (spans with `bold`, `italic`,
  `link`), `image`, `video` (uploaded `media`, or an https YouTube or Vimeo
  `url`), `divider` and `embed` (`name` and `props`, rendered by your app;
  skip a name you do not know). In React Native, `ContentBody` from
  `@konfiqo/react-native/content` renders them.
- **Media.** `Media.url` is the gateway's media URL, which redirects to the
  file: load it as is, with no header of your own.
- **Preview.** `setPreviewToken(token)` starts a preview of drafts and
  scheduled items (from a preview link
  `<appScheme>://preview?token=<token>&path=<path>`), `setPreviewToken(null)`
  ends it; `previewToken()` reads it and `onPreviewChange(listener)` follows
  it. An expired, revoked or unknown token is refused with
  `preview_invalid` (`CONTENT_PREVIEW_INVALID`): the client clears the token,
  tells the listeners `{ token: null, expired: true }` and the read rejects;
  read again for the public answer. `preview_unavailable`
  (`CONTENT_PREVIEW_UNAVAILABLE`) rejects and keeps the token.
- **Errors.** A failed call rejects with a `ContentError` (a `KonfiqoError`;
  test with `isContentError`) with `key`, `code` and `status`; the SDK's own
  keys are `network_error`, `timeout`, `aborted`, `invalid_response` and
  `http_error`. The content service answers:

  | `code`      | `key`                 | When                                                      |
  | ----------- | --------------------- | --------------------------------------------------------- |
  | `240101001` | `invalid_query`       | A bad query parameter, such as `locale` or `limit` (400). |
  | `240103001` | `content_not_found`   | Nothing with this key or slug (404; keyed reads `null`).  |
  | `240302001` | `preview_invalid`     | The preview token expired or is unknown (403).            |
  | `240305001` | `preview_unavailable` | The preview read could not be finished (502).             |

## The `@konfiqo/client` root

```ts
import {
  SDK_VERSION,
  DEFAULT_TIMEOUT_MS,
  KonfiqoError,
  createTransport,
} from '@konfiqo/client';
```

- `SDK_VERSION`: the version of this package (`'0.26.0'`).
- `DEFAULT_TIMEOUT_MS`: the default per-request timeout, `15000`. The same
  binding is also exported by `@konfiqo/client/commerce`.
- `KonfiqoError`: the base class of every error a client throws.
  `StorefrontError` extends it.
- `createTransport(options)`: the request core an API area is built on:
  base headers, a per-request timeout raced against the fetch and the body
  read, caller abort and JSON parsing. No retries, no caching. It throws a
  `TypeError` when `timeoutMs` is not a positive finite number. Its types
  are `Transport`, `TransportOptions`, `TransportCallOptions`,
  `TransportFlags`, `TransportErrors` and `TransportMethod`. Storefront
  code needs `createStorefrontClient`, not this. With `auth` (a
  `TransportAuth`, such as a `Session`) it signs every request and retries
  a 401 once after a refresh.
- `createSession`, `memoryTokenStore`, `webCryptoDpopSigner`,
  `createDpopProof`, `REFRESH_LEEWAY_MS` and `IdentityError`: the end-user
  session (see [above](#end-user-sessions-and-sign-in)), with the types
  `Session`, `SessionOptions`, `Tokens`, `TokenStore`, `DpopSigner`,
  `WebCryptoDpopSigner`, `DpopRequest`, `TransportAuth`,
  `IdentityClientErrorCode` and `IdentityApiErrorCode`.

## License

MIT
