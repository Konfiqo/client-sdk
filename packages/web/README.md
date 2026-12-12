# @konfiqo/web

The browser parts of the Konfiqo commerce client: presenting a checkout's
payment, the Turnstile checkout challenge, browser sign-in at the customer
identity service, and React components for store content, cookie consent,
analytics and ad pixels.

- ESM + CJS + `.d.ts`. One runtime dependency: `@markdoc/markdoc` (store
  content).
- Peer dependencies: `@konfiqo/client` `0.20.0`; for `@konfiqo/web/react`
  also `@konfiqo/client-react` `0.20.0` and `react` ≥ 18 (optional otherwise).
  Install them yourself, so your code and this package share one
  `StorefrontError` class and one `<StorefrontProvider>` context.
- Importing is safe on the server: nothing touches `window`, `document` or
  storage at import time or during render. The functions themselves need a
  DOM.

```bash
npm install @konfiqo/web @konfiqo/client
# with the React components
npm install @konfiqo/web @konfiqo/client @konfiqo/client-react
```

## Entries

| Entry                | What it is                                                                                                                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@konfiqo/web`       | `mountPayment` (present a checkout's payment), `loadTurnstile`, `renderTurnstile`, `TURNSTILE_SCRIPT_URL`, `createBrowserIdentity` (browser sign-in) and their types. No `"use client"` directive.                                                   |
| `@konfiqo/web/react` | `<PaymentForm>`, `<CheckoutChallenge>`, `<SignInChallenge>`, `browserSessionAdapter`, `<Content>` / `renderContent`, `<ConsentProvider>` / `useConsent`, analytics (`<AnalyticsTracker>`) and ad pixels (`<AdPixelsLoader>`). Marked `"use client"`. |

The names, props and behaviour are unchanged from
`@konfiqo/storefront-sdk` and `@konfiqo/storefront-react` 0.12.1; only the
import path moved (see the [import table](https://github.com/Konfiqo/client-sdk#moving-from-konfiqostorefront-sdk-and-konfiqostorefront-react)). The API client is in `@konfiqo/client/commerce`; the
provider and hooks are in `@konfiqo/client-react`.

## Quick start

```tsx
'use client';
import { useCheckout } from '@konfiqo/client-react';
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

## Payment

`carts.checkout` (`@konfiqo/client/commerce`) answers how to present payment, by `presentation`:

| `presentation` | Fields                     | Do                                                                                                                                        |
| -------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `embedded`     | `embed: { kind, content }` | render the provider's form in your page                                                                                                   |
| `redirect`     | `url`                      | top-level navigation to `url` (never an iframe)                                                                                           |
| `closed`       | `page` (+ `orderStatus`)   | payment cannot be (re)opened: show the order status page. `page` is `paid`, `cancelled`, `processing`, `expired`, `failed` or `not_found` |

`mountPayment` does each of these:

```ts
import { mountPayment } from '@konfiqo/web';

const result = await sf.carts.checkout(cartId, { agreementsHash });
if (result.token) saveOrderToken(result.orderId, result.token); // returned ONCE
const token = result.token ?? loadOrderToken(result.orderId);

const mount = mountPayment(document.getElementById('payment')!, result, {
  onClosed: () =>
    router.push(`/orders/${result.orderId}?token=${encodeURIComponent(token)}`),
});
// mount.kind: 'embedded' (mount.unmount()), 'redirect', 'closed', or
// 'unsupported' (an embed kind this package cannot render: show a fallback)
```

- **embedded** (`iyzico-checkout-form`): puts the provider's HTML into the
  element and re-creates every `<script>` (attributes + text) so it
  executes; `innerHTML` alone never runs scripts. Mounting the same form
  into the same element again does nothing; a different form replaces the
  old one. Scripts are never injected twice (safe with React Strict Mode).
  Pass `mountPayment` only the **unmodified result of `checkout()`**.
  Never build a presentation, `embed` or redirect `url` from user input,
  URL parameters or storage: the embedded content is executed as script.
  This is the provider's own form: card data goes from it to the provider
  and never through your code. If you use a Content Security Policy, allow
  the provider's script and frame origins.
- **redirect**: `window.location.assign(url)`; only `http(s)` URLs.
- **closed**: calls `onClosed(page)` and returns `{ kind: 'closed', page }`.

## Checkout challenge

A store can require a bot challenge (Cloudflare Turnstile) on checkout.
`store.checkoutChallenge` is then `{ provider: 'turnstile', siteKey }`
(`null` or absent: no challenge).

```ts
import { renderTurnstile } from '@konfiqo/web';

let token: string | null = null;
const challenge = store.checkoutChallenge; // null: skip the widget
const widget = challenge
  ? await renderTurnstile(
      document.getElementById('challenge')!,
      challenge.siteKey,
      {
        onToken: (t) => (token = t),
        onExpired: () => (token = null),
      },
    )
  : null;

async function pay() {
  try {
    return await sf.carts.checkout(cartId, {
      agreementsHash,
      turnstileToken: token ?? undefined,
    });
  } finally {
    token = null;
    widget?.reset(); // tokens are single-use: every checkout call needs a new one
  }
}
```

- `loadTurnstile(document)` injects Cloudflare's official script
  (`https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit`)
  once per document and resolves with `window.turnstile`; nothing else is
  ever injected. `renderTurnstile` calls it for you. If the script fails to
  load, the promise rejects and the failed tag is removed: calling again retries.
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

## Browser sign-in

Buyers sign in at the store's customer identity service with a one-time
code. The store proxies `/auth/*` same-origin to the identity service, so
the session cookie (`__Host-sid`, HttpOnly) and the flow's CSRF cookie are
first-party and the page never sees a token. Commerce reads the same
cookie on the account and checkout calls (use `baseUrl: '/api'`).

```ts
import { createStorefrontClient } from '@konfiqo/client/commerce';
import { createBrowserIdentity } from '@konfiqo/web';

const store = await sf.store.get();
if (store.identity) {
  const identity = createBrowserIdentity({
    clientId: store.identity.clientId, // baseUrl defaults to '/auth'
  });
  const { flow, challenge } = await identity.start();
  // Render challenge.siteKey with <SignInChallenge> (or renderTurnstile).
  await identity.requestCode(flow, 'buyer@acme.example', turnstileToken);
  const result = await identity.verifyCode(flow, '123456');
  if ('state' in result) {
    // 'password_required': no session yet, set a password on the same flow
    await identity.setPassword(flow, 'a long passphrase');
  }
  await identity.whoami(); // { sub, cid }, or null when signed out
  await sf.account.get(); // the signed-in buyer's account
  await identity.signOut();
}
```

- Every request sends `credentials: 'include'` and goes to
  `${baseUrl}/self-service/...` or `${baseUrl}/sessions/whoami`.
- `requestCode` needs a fresh Turnstile token of the flow's challenge
  (single-use: reset the widget after each request). A flow expires
  (`flow.expiresAt`); start a new one then.
- Errors are `IdentityError`s of `@konfiqo/client`: switch on `code`
  (`challenge_failed`, `csrf_failed`, `origin_not_allowed`,
  `invalid_code`, `flow_not_found`, `too_many_code_requests`, …).
  `whoami()` answers null on a 401 and rejects on any other failure.

With React, give `browserSessionAdapter(identity)` to `SessionProvider`
of `@konfiqo/client-react`: `useSession()` and `useAccount()` then follow the
cookie session; call `useSession().refresh()` after `verifyCode`,
`signInWithPassword` or `setPassword`.

### Passwords

Each flow carries the tenant's `passwordPolicy` (`'off'`, `'optional'` or
`'required'`; `'off'` when the server does not say). `password` is in
`flow.methods` when this client may use it.

```ts
const { flow } = await identity.start();
const { registered, passwordSet } = await identity.signInWithPassword(
  flow,
  'buyer@acme.example',
  password,
  turnstileToken, // a fresh token of the flow's challenge, like requestCode
);

// "Şifremi unuttum": code, then a new password.
const recovery = await identity.start({ intent: 'recover' });
await identity.requestCode(recovery.flow, email, turnstileToken);
await identity.verifyCode(recovery.flow, code); // { state: 'password_required' }
await identity.setPassword(recovery.flow, newPassword); // session cookie set
```

- `signInWithPassword(flow, identifier, password, turnstileToken)` sends
  the CSRF token and the Turnstile token. One `invalid_credentials` (400)
  covers an unknown identifier, a missing or wrong password and a blocked
  password path; `method_not_allowed` when the flow does not offer
  `password`. It resolves `{ registered, passwordSet }`
  (`BrowserSignInResult`).
- `verifyCode` resolves `{ state: 'password_required' }`
  (`BrowserPasswordRequired`) instead of a sign-in when a password must be
  set first: a recovery, or policy `'required'` on an account without one.
  No session cookie is set yet.
- `setPassword(flow, password)` completes that step (CSRF token only, no
  Turnstile) and sets the session cookie. Rule refusals:
  `password_too_short`, `password_too_long` (8 to 128 characters),
  `password_too_common`, `password_contains_identifier`;
  `password_not_allowed` after the tenant turned passwords off.
- `start({ intent: 'recover' })` (`BrowserLoginStartOptions`) is refused
  with `password_not_allowed` where the flow does not offer `password`.
  Setting a password ends the buyer's other sessions.

### Password settings

The account page sets, changes or removes the signed-in buyer's password
through a browser settings flow (cookie session, CSRF token; no Turnstile).

```ts
const flow = await identity.startSettings();
// flow.passwordSet: show "Şifre belirle", or "Şifreyi değiştir" and
// "Şifreyi kaldır"; flow.passwordPolicy: hide removal unless 'optional'.

// Set (or replace without the current one), or remove: re-verify first.
await identity.requestReverifyCode(flow, 'buyer@acme.example');
await identity.checkCode(flow, code); // { state: 'reverified' }
await identity.setSettingsPassword(flow, password); // { state: 'done', passwordSet: true }
// or: await identity.removePassword(flow); // { state: 'done', passwordSet: false }

// Change with the current password (no code needed).
const changing = await identity.startSettings();
await identity.changePassword(changing, { current, next });
```

- `startSettings()` (`POST /self-service/settings/browser`) answers a
  `BrowserSettingsFlow`: `id`, `expiresAt`, `methods`, `passwordPolicy`,
  `passwordSet` and `csrfToken`. Signed out, it rejects with
  `session_invalid` (401).
- `requestReverifyCode(flow, identifier)` sends a code to one of the
  buyer's own identifiers (`intent: 'reverify'`); `checkCode(flow, code)`
  resolves `{ state: 'reverified' }` and keeps the flow open.
- `setSettingsPassword(flow, password)`,
  `changePassword(flow, { current, next })` and `removePassword(flow)`
  resolve `{ state: 'done', passwordSet }` (`BrowserPasswordResult`) and
  end the flow: start a new one for the next change. Every password write ends the buyer's other
  sessions; this one stays signed in.
- Errors: `reverification_required` (403, set or remove without
  `checkCode`), `invalid_credentials` (wrong current password),
  `password_not_allowed` (the flow does not offer `password`, or removal
  under policy `'required'`), the rule errors of `setPassword` above,
  `invalid_code`, `csrf_failed`, `origin_not_allowed`.
- The settings call is named `setSettingsPassword` because `setPassword`
  is the login flow's `password_required` step.

## React components (`@konfiqo/web/react`)

Client components (the build is marked `"use client"`) for use under a
`<StorefrontProvider>` from `@konfiqo/client-react`. No styling: components render
a plain `<div>` you can give a `className`.

### `<PaymentForm>`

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

Presents payment with `mountPayment`: the provider's embedded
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

### `<CheckoutChallenge>`

When `store.checkoutChallenge` is set, checkout needs a Cloudflare
Turnstile token:

```tsx
import { useCheckout, useStore } from '@konfiqo/client-react';
import { CheckoutChallenge } from '@konfiqo/web/react';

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

- Uses `renderTurnstile` (Cloudflare's official script, loaded
  once; a failed load can be retried by mounting again). Without a
  `siteKey` it renders an empty `<div>`.
- Tokens are **single-use**: under the provider the widget resets itself
  after every settled `useCheckout()` call and calls `onExpired` (drop the
  token; a new one arrives through `onToken`). To reset it yourself, use a
  ref: `ref.current.reset()`.
- On your own domain, it must be in the store's domains / allowed origins
  and in the widget's hostname list (see [`@konfiqo/client` README](https://github.com/Konfiqo/client-sdk/tree/main/packages/client#readme)).

### `<SignInChallenge>`

```tsx
const challengeRef = useRef<SignInChallengeHandle>(null);

<SignInChallenge
  ref={challengeRef}
  siteKey={started.challenge.siteKey}
  onToken={setTurnstileToken}
  onExpired={() => setTurnstileToken(null)}
/>;

await identity.requestCode(started.flow, email, turnstileToken);
challengeRef.current?.reset(); // tokens are single-use
```

The Turnstile widget of a browser login flow, rendered with
`renderTurnstile` like `<CheckoutChallenge>`; an empty `siteKey` renders an
empty `<div>`. It does not reset itself: call `reset()` after every code
request or password sign-in. The widget is removed on unmount.

### Store content and blog

`<Content contentKey="home.hero" />` reads a piece of store content
(Markdoc written in the console) by key with `client.getContent` and
renders it; it renders nothing while loading, or when the key does not
exist or cannot be read. `renderContent(tree, components?)` renders a tree
you already have (a legal text, a blog post, the `documents` of
`carts.agreements`). Only plain text tags and the known components are
rendered, through `Markdoc.renderers.react`, never as HTML. The default
components (`ProductGrid`, `Product`, `CategoryLink`, `Image`, `Button`)
need a `<StorefrontProvider>`; `components` replaces or adds components.

Read posts with `client.blog.list()` and `client.blog.get(slug)` on the
server, and render the body with `renderContent`. The `tree` of a post is
the same tree that `<Content>` renders.

```tsx
import { renderContent } from '@konfiqo/web/react';

const post = await client.blog.get(slug);
return <article>{renderContent(post.tree)}</article>;
```

`renderContent` needs a `<StorefrontProvider>` for the default components
(`ProductGrid`, `Image` and others).

### Consent, analytics and ad pixels

Logic only: you build the banner, the preferences panel and the footer
link yourself.

```tsx
'use client';
import {
  AdPixelsLoader,
  AnalyticsTracker,
  ConsentProvider,
  recordConsent,
} from '@konfiqo/web/react';
import { cookiesForHost } from '@konfiqo/client/commerce';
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
  filter with `onDefaultDomain`, `pixelsForHost` and
  `cookiesForHost` from `@konfiqo/client/commerce`. They are server-safe,
  so call them in server components; `@konfiqo/web/react` is client-only.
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
  Google `config` call and every Google event this package sends carries an
  explicit `page_location` that is the current page URL with the `token`
  query parameter removed, and with the whole query string and fragment
  removed on the secret pages above. Each event reads the URL again, so it
  is right after a client-side route change. `scrubbedLocation()` returns
  that URL.
- **Tests.** `resetAnalytics()` and `resetPixels()` forget the module
  state between tests. They are for tests only; do not call them in
  production code.

## License

MIT
