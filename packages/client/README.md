# @konfiqo/client

Platform-neutral typed clients for the Konfiqo APIs. No DOM, no React: it
runs in browsers, Node ≥ 20, workers, React Server Components and React
Native alike.

- ESM + CJS + `.d.ts`. Zero runtime dependencies. TypeScript ≥ 5.0.
- No `"use client"` directive on any entry: server components may import it.
- No retries, no caching, no global state: one function call = one request.

```bash
npm install @konfiqo/client
```

## Entries

| Entry                      | What it is                                                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `@konfiqo/client/commerce` | The Storefront API client (`createStorefrontClient`), `StorefrontError`, models, theme, legal keys, money formatting, cart-id storage, pixels. |
| `@konfiqo/client`          | `SDK_VERSION`, `DEFAULT_TIMEOUT_MS`, the base error `KonfiqoError` and the request core (`createTransport`) the areas are built on.            |

Browser-only helpers (payment mounting, the checkout challenge) are in
`@konfiqo/web`; React hooks are in `@konfiqo/react`.

## Quick start

```ts
import { createStorefrontClient, formatMoney } from '@konfiqo/client/commerce';

const sf = createStorefrontClient({
  baseUrl: 'https://shop.example.com/api', // your store domain + /api
  publishableKey: 'pk_live_…', // public: safe to ship to browsers
});

const store = await sf.store.get();
const { items } = await sf.products.list({ category: 'tshirts', pageSize: 24 });
console.log(
  formatMoney(items[0].variants[0].priceMinor, store.currency, 'tr-TR'),
);
```

The commerce API (methods, options, error codes, cookies, server and
trusted keys) is unchanged from `@konfiqo/storefront-sdk` 0.12.1; only the
import path moved.

## Errors

Every error a client throws extends `KonfiqoError`. Commerce calls reject
with `StorefrontError`; switch on `e.code`, never on `e.message`, and narrow
with `isStorefrontError(e)`, which also recognises an error from another
installed copy.

```ts
import { KonfiqoError } from '@konfiqo/client';
import { isStorefrontError } from '@konfiqo/client/commerce';

try {
  await sf.carts.get(cartId);
} catch (e) {
  if (isStorefrontError(e) && e.code === 'cart_not_found') {
    // forget the cart id
  } else if (e instanceof KonfiqoError) {
    // any other client failure
  }
}
```

## License

MIT
