# @konfiqo/web

The browser parts of the Konfiqo commerce client: presenting a checkout's
payment, the Turnstile checkout challenge, and React components for store
content, cookie consent, analytics and ad pixels.

- ESM + CJS + `.d.ts`. One runtime dependency: `@markdoc/markdoc` (store
  content).
- Peer dependencies: `@konfiqo/client` `0.13.0`; for `@konfiqo/web/react`
  also `@konfiqo/react` `0.13.0` and `react` ≥ 18 (optional otherwise).
  Install them yourself, so your code and this package share one
  `StorefrontError` class and one `<StorefrontProvider>` context.
- Importing is safe on the server: nothing touches `window`, `document` or
  storage at import time or during render. The functions themselves need a
  DOM.

```bash
npm install @konfiqo/web @konfiqo/client
# with the React components
npm install @konfiqo/web @konfiqo/client @konfiqo/react
```

## Entries

| Entry                | What it is                                                                                                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@konfiqo/web`       | `mountPayment` (present a checkout's payment), `loadTurnstile`, `renderTurnstile`, `TURNSTILE_SCRIPT_URL` and their types. No `"use client"` directive.                                                |
| `@konfiqo/web/react` | `<PaymentForm>`, `<CheckoutChallenge>`, `<Content>` / `renderContent`, `<ConsentProvider>` / `useConsent`, analytics (`<AnalyticsTracker>`) and ad pixels (`<AdPixelsLoader>`). Marked `"use client"`. |

The names, props and behaviour are unchanged from
`@konfiqo/storefront-sdk` and `@konfiqo/storefront-react` 0.12.1; only the
import path moved. The API client is in `@konfiqo/client/commerce`; the
provider and hooks are in `@konfiqo/react`.

## Quick start

```tsx
'use client';
import { useCheckout } from '@konfiqo/react';
import { PaymentForm } from '@konfiqo/web/react';

function Pay() {
  const { result } = useCheckout();
  return result ? <PaymentForm presentation={result} /> : null;
}
```

Without React:

```ts
import { mountPayment } from '@konfiqo/web';

mountPayment(document.getElementById('pay')!, checkoutResult);
```

## License

MIT
