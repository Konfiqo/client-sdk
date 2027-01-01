# Changelog

## 0.26.0

- `NotificationsInboxPage.unread`: how many items of the whole inbox are
  unread, the same on every page; `null` from a service that does not send it.

## 0.25.0

- New entry `@konfiqo/client/branding`: `createBrandingClient(options)`
  (`clientId`, and optionally `baseUrl`, `fetch`, `timeoutMs`) with `read()`,
  which answers `name`, `logoUrl` and `theme` of the app's business. Errors are
  `BrandingError` (`isBrandingError`).
- `Store.businessTheme` (optional): the business's theme, for a store without a
  main colour of its own.

## 0.23.0

An app's published content through the app gateway.

- New entry `@konfiqo/client/content`: `createContentClient(options)`
  (`clientId`, and optionally `session`, `locale`, `baseUrl`, `fetch`,
  `timeoutMs`) with `layout`, `posts`, `post`, `page`, `stories` and
  `bannerSlot`. Keyed reads resolve `null` for `content_not_found`;
  `posts` pages by `nextCursor`.
  - Every call sends `x-konfiqo-client`; with a signed-in session also its
    DPoP headers. When the session can no longer refresh
    (`session_expired`), the read is sent again once as a guest.
  - Preview: `setPreviewToken`, `previewToken` and `onPreviewChange`. A
    token refused with `preview_invalid` (`240302001`) is cleared and the
    listeners get `{ token: null, expired: true }`; `preview_unavailable`
    (`240305001`) keeps it.
  - Errors are `ContentError` (`isContentError`): `CONTENT_NOT_FOUND`
    `240103001`, `CONTENT_INVALID_QUERY` `240101001`,
    `CONTENT_PREVIEW_INVALID`, `CONTENT_PREVIEW_UNAVAILABLE`.
  - Types of the content JSON: `Layout`, `LayoutBlock`, `Post`,
    `PostSummary`, `PostList`, `Page`, `Story`, `BannerSlot`, `Banner`,
    `Block`, `Span`, `Media`.

## 0.22.1

No code changes. `@konfiqo/web` 0.22.1 fixes the Turnstile widget on a quick
remount.

## 0.22.0

The customer wallet through the app gateway.

- New entry `@konfiqo/client/wallet`: `createWalletClient({ session, baseUrl?,
fetch?, timeoutMs? })` with `me`, `movements({ limit?, cursor?, type?, from?,
to? })`, `movement(id)`, `startTopup({ amountMinor, buyer, idempotencyKey? })`
  and `topup(id)`. Signed-in only (`not_signed_in` without a request), DPoP
  session and 401 refresh as `@konfiqo/client/loyalty`.
  - `startTopup` sends an `Idempotency-Key`: the given one, or a generated
    UUID (also without `crypto.randomUUID`, as in React Native) that the
    client's own retry after a token refresh reuses.
  - Errors are `WalletError` (`isWalletError`), coded like `LoyaltyError`;
    `WALLET_NOT_ENABLED` is `190103001`.

## 0.21.0

Push notifications through the app gateway.

- New entry `@konfiqo/client/notifications`: `createNotificationsClient({
session?, clientId, deviceStore, baseUrl?, fetch?, timeoutMs? })` with
  `register`, `refresh`, `topics`, `setTopics`, `inbox`, `markRead`,
  `consents` and `setConsents`.
  - Guest calls (no session, or signed out) send `x-konfiqo-client` and no
    `Authorization` or `DPoP`; signed-in calls send the session's DPoP
    headers only and are never retried as a guest.
  - `register` stores the device secret in `deviceStore`; every later call
    sends it as `x-device-secret`.
  - A `device_unknown` answer (404, `220102003`) clears the stored secret,
    registers again once with the last known registration input and retries
    the call once; without known input, or when that registration fails,
    the `device_unknown` is surfaced. `refresh` takes an optional `platform`
    (not sent) so a client that has not registered in this run can register
    again.
  - `consents()` and `setConsents()` reject `not_signed_in` for a guest
    without a request.
  - Inbox items carry `topic`: the topic key of a topic item, `null` for a
    personal item (also `null` when the service does not send it).
  - Errors are `NotificationsError` (`isNotificationsError`), coded like
    `LoyaltyError`.

## 0.20.0

Order detail through the account, the checkout `returnUrl`, and numeric
error codes.

- `@konfiqo/client/commerce`:
  - `account.order(number)`: `GET /v1/account/orders/:number`, the
    signed-in buyer's own order, normalized like `orders.get`; rejects
    `not_signed_in` or `order_not_found`.
  - `RedirectCheckoutResult` and `EmbeddedCheckoutResult` gain optional
    `returnUrl`: the URL the payment provider returns to (absent on a
    reopen by someone who is not the buyer, or when commerce could not read
    it back; `closed` never has it).
  - New error code `too_many_orders` (429).
  - New error code `identity_unavailable` (503): the account route could
    not ask identity to check the signed-in buyer.
  - `StorefrontError.numericCode: number | null`: the 9-digit pool code read
    from the new body `{ "error": { "code", "key" }, ...extras }`. `code`
    stays the string key. The status-level keys the API now answers
    (`unauthorized`, `forbidden`, `not_found`, `service_unavailable`,
    `internal_error`, `too_many_failures`) are error codes. Without a
    server number (a throttler 429, a legacy `{ "error": "<key>" }` body)
    `numericCode` is the SDK's own code for that `code` (for example
    `rate_limited` 210106001, `unknown_error` 210105004); a legacy body whose
    key is also an SDK key (for example `not_signed_in`) gets that SDK code,
    any other key gets null.
- `IdentityError.numericCode: number | null`, from identity's
  `error.code`, or `error_code` on the OAuth routes; `code` stays the string.
- SDK-own errors (`network_error`, `timeout`, `aborted`, `invalid_response`,
  `http_error`, `unknown_error`, `rate_limited`, `unauthorized`,
  `not_signed_in`, `session_expired`, a locally refused `invalid_request`,
  `checkout_incomplete`) carry codes `21 01 TT NNN`, declared in
  `SDK_ERROR_CODES` (exported from the root).
- `LoyaltyError.code` is now the SDK's `21` code for SDK-side failures
  (`network_error`, `timeout`, `aborted`, `invalid_response`,
  `not_signed_in`, `http_error`), where it was `0`.
- Requires the commerce and identity versions that answer the coded bodies
  (older ones still work, with `numericCode` null).

## 0.19.0

Password sign-in, the password-required step, recovery and password
settings, for tenants whose identity password policy is not `off`.

- `@konfiqo/client/identity`:
  - `IdentityFlow` gains `passwordPolicy` (`'off'`, `'optional'` or
    `'required'`; `'off'` when the server does not say) and, on settings
    flows, `passwordSet`.
  - `startLogin({ intent: 'recover' })` (`StartLoginOptions`) starts a
    recovery ("Şifremi unuttum").
  - `signInWithPassword(flow, identifier, password)` signs in with a DPoP
    proof and stores the tokens like `verifyCode`.
  - `verifyCode` now resolves `SignInResult | PasswordRequired`:
    `{ state: 'password_required' }` (nothing stored) when a password must
    be set first; `setPassword(flow, password)` then completes the sign-in with the
    same key and stores the tokens.
  - `SignInResult` gains `passwordSet`.
  - New `SettingsStep` variants
    `{method: 'password', password, current_password?}` and
    `{method: 'password', remove: true}`;
    `SettingsResult` gains `passwordSet` (from the answer's
    `password_set`).
  - New types `PasswordPolicy`, `PasswordRequired`, `StartLoginOptions`.
  - Identity's error codes pass through as `IdentityError.code`:
    `invalid_credentials`, `password_too_short`, `password_too_long`,
    `password_too_common`, `password_contains_identifier`,
    `password_not_allowed`, `method_not_allowed`.
- `@konfiqo/web` (`createBrowserIdentity`): `start({ intent: 'recover' })`,
  `signInWithPassword(flow, identifier, password, turnstileToken)` (CSRF and
  Turnstile tokens), `setPassword(flow, password)` (CSRF token only);
  `verifyCode` resolves `BrowserSignInResult | BrowserPasswordRequired`;
  `BrowserLoginFlow` gains `passwordPolicy`. New types `PasswordPolicy`,
  `BrowserSignInResult`, `BrowserPasswordRequired`,
  `BrowserLoginStartOptions`.
- `@konfiqo/web` password settings for the account page:
  - `startSettings()`: a `BrowserSettingsFlow` with `passwordSet`,
    `passwordPolicy`, `methods` and `csrfToken`;
  - `requestReverifyCode(flow, identifier)` and `checkCode(flow, code)`;
  - `setSettingsPassword(flow, password)`,
    `changePassword(flow, { current, next })` and `removePassword(flow)`,
    which resolve `BrowserPasswordResult`, `{ state: 'done', passwordSet }`.
- Migrating: code that reads `verifyCode(...).registered` must first check
  for `'state' in result`; a flow literal typed `BrowserLoginFlow` needs
  `passwordPolicy`.

## 0.18.1

No changes; released with `@konfiqo/react-native` 0.18.1.

## 0.18.0

- `DpopSigner` has two optional members, `sha256(data)` and
  `randomBytes(length)`. `createDpopProof` uses them for the `ath` hash and
  the `jti` when present, and `crypto.subtle` / `crypto.getRandomValues`
  otherwise, so a signer for a runtime without WebCrypto (React Native) can
  supply its own. Browser and Node behaviour without them is unchanged.
- New companion package `@konfiqo/react-native` (see its changelog).

## 0.17.0

New entry `@konfiqo/client/loyalty`: the signed-in customer's loyalty summary
and point history through the app gateway.

- `createLoyaltyClient({ session, baseUrl?, fetch?, timeoutMs? })` with
  `me()` (the summary, or `null` when loyalty is not set up for the store; a
  customer without a loyalty account gets zeros and `tier: null`) and
  `movements({ limit?, cursor? })` (a page, newest first, with `nextCursor`).
- `LoyaltyError` (`key`, `code`, `status`), `isLoyaltyError` (also true for
  an error from another copy of the SDK), `LOYALTY_NOT_FOUND` and
  `DEFAULT_GATEWAY_URL`.
- Types `LoyaltySummary`, `LoyaltyMovement`, `LoyaltyMovementType`,
  `LoyaltyMovementsPage`, `LoyaltyMovementsParams`, `LoyaltyClientOptions`
  and `LoyaltyCallOptions`.

## 0.16.0

Version aligned with `@konfiqo/client-react` 0.16.0 (the hooks package, renamed
from `@konfiqo/react`); no API changes.

## 0.15.0

Several gift cards on one cart (up to 5, paying in the order entered). Needs
the commerce service with multi-card checkout; against an older API the
fields below are derived from the single card, so nothing breaks.

- `Cart`, `AgreementsQuote` and the `cart_changed` details gain `giftCards`
  (`GiftCardShare[]`: `{ id, last4, amountMinor }`, each card's share).
  `giftCardMinor` is what all cards pay together and `giftCardLast4` the first
  card's, as before.
- `Order` gains `giftCardLast4s`, the last four characters of every card used.
- `carts.removeGiftCard(cartId, cardId?, options?)` removes one card by id, or
  every card without it. `removeGiftCard(cartId, options)` still works.
- `GiftCardReason` gains `too_many` (`carts.applyGiftCard` on a cart that
  holds 5 cards). `carts.applyGiftCard` now adds a card instead of replacing
  the first.
- New type `GiftCardShare`.

## 0.14.0

Buyers sign in at the store's customer identity service instead of
commerce. **Breaking**: the commerce email-code sign-in is removed (the API
no longer has its routes or the `konfiqo_session` cookie).

- Removed: `account.requestCode`, `account.signIn` and `account.signOut` of
  the Storefront client, the types `AccountSession` and
  `RequestCodeOptions`, and the error codes `invalid_code` and
  `too_many_code_requests` (they belong to the identity service now, as
  `IdentityError` codes).
- `createStorefrontClient` takes `session` (a `Session`): the `account`
  calls and `carts.checkout` then carry `Authorization: DPoP` and a `DPoP`
  proof, and a 401 `not_signed_in` is retried once after a refresh. In a
  browser leave it out: the identity cookie `__Host-sid` (set through the
  store's same-origin `/auth` proxy) signs the buyer in.
- `carts.checkout` from a signed-in buyer orders with their verified email
  and links the order to their account; a credential that does not verify
  is 401 `not_signed_in`.
- `Store.identity` (`StoreIdentity`: `{ issuer, clientId }`, or null): the
  store's identity service and web client id.
- `Account.email` is `string | null` (null for a buyer who signed in with a
  phone number and has no email at the store).

Migration:

- Browser: replace `account.requestCode` / `signIn` / `signOut` with
  `createBrowserIdentity({ clientId: store.identity.clientId })` of
  `@konfiqo/web` (`start`, `requestCode(flow, email, turnstileToken)`,
  `verifyCode`, `whoami`, `signOut`), render the flow's challenge with
  `<SignInChallenge>` of `@konfiqo/web/react`, and keep calling
  `account.get()` and the other account routes as before.
- App or other native caller: sign in with `@konfiqo/client/identity`
  (`createIdentityClient` over a `createSession`), then pass the session to
  `createStorefrontClient({ ..., session })`.
- Server rendering: forward the `__Host-sid` cookie with the `cookie` call
  option (it was `konfiqo_session`).
- Handle `email === null` on `Account`.

### Also in 0.14.0 (end-user sessions)

- New end-user session in the `@konfiqo/client` root: `createSession`
  (DPoP-bound tokens, `authorize`, single-flight `refresh` with rotation,
  `signedIn`, `clear`), `memoryTokenStore`, `webCryptoDpopSigner` (ES256,
  non-extractable WebCrypto key), `createDpopProof`, `REFRESH_LEEWAY_MS` and
  `IdentityError`.
- New entry `@konfiqo/client/identity`: `createIdentityClient` with
  `startLogin`, `requestCode`, `verifyCode`, `signOut`, `userinfo`,
  `startSettings` and `submitSettings` (api flows of the customer identity
  service).
- `createTransport` takes `auth` (a `TransportAuth`, such as a `Session`):
  every request is signed, and a 401 that refuses the access token
  (`WWW-Authenticate: DPoP`, `not_signed_in` or `invalid_token`) is retried
  once after a refresh. A refresh token identity refuses (`invalid_grant`,
  `invalid_client`) clears the tokens and throws `IdentityError`
  `session_expired`; other failures keep them. New `TransportFlags.form` sends a form-encoded body.

## 0.13.0

First release as `@konfiqo/client`, which replaces `@konfiqo/storefront-sdk`
(0.12.1 is its last release). A restructure only: no behaviour change.
Function and type names, signatures, header names, cookie names, storage
keys, error codes and wire formats are the same as in 0.12.1.

- The Storefront API client, its models and errors, money formatting and
  cart-id storage move to `@konfiqo/client/commerce`.
- `SDK_VERSION` moves to the `@konfiqo/client` root.
- New root names: `KonfiqoError`, the base class of every client error
  (`StorefrontError` extends it), and `createTransport`, the request core,
  with its types `Transport`, `TransportOptions`, `TransportCallOptions`,
  `TransportFlags`, `TransportErrors` and `TransportMethod`.
  `DEFAULT_TIMEOUT_MS` is exported by the root and by `/commerce` (one
  binding).
- The browser helpers move to `@konfiqo/web`: `mountPayment`,
  `loadTurnstile`, `renderTurnstile`, `TURNSTILE_SCRIPT_URL` and their
  types.
- `@konfiqo/storefront-react` is replaced by `@konfiqo/react` (hooks) and
  `@konfiqo/web/react` (components). `@konfiqo/react` adds two exports,
  `useResource` and `useCheckoutAttempts`.
- Releases are tagged `vX.Y.Z` (was `sdk-vX.Y.Z`) and publish
  `@konfiqo/client`, `@konfiqo/react` and `@konfiqo/web` together.

## 0.12.1

- `CouponReason` gains `min_quantity`: an entered code's quantity campaign has
  fewer eligible units in the cart than its group size.

## 0.12.0

- New `carts.applyGiftCard(cartId, code, options?)`
  (`PUT /v1/carts/:id/gift-card`) and `carts.removeGiftCard(cartId, options?)`
  (`DELETE`): enter or remove a gift card; one card per cart, a second
  replaces the first.
- New error code `gift_card_invalid` (422): `details.reason` is `unknown`,
  `expired`, `empty` or `inactive` (`GiftCardReason`).
- `Cart` and `Order` gain `giftCardMinor` (the card's share of the total),
  `amountDueMinor` (`totalMinor - giftCardMinor`, what is paid by card) and
  `giftCardLast4`. `totalMinor` is unchanged: a gift card is a payment, not a
  discount. Absent on older APIs: read as 0 / `totalMinor` / null.
- The `cart_changed` details gain `giftCardMinor`, `amountDueMinor` and
  `giftCardReason` (`GiftCardReason | null`: why the card no longer pays).
- The `CartAgreements` `quote` gains `giftCardMinor`, `amountDueMinor`,
  `giftCardLast4` and `giftCardReason` (`GiftCardReason | null`: why the
  cart's card pays nothing now; absent: null).
- `Store` gains `hasGiftCards`: offer the gift card field only when true.
  Absent on older APIs: read as `false`.
- New type `GiftCardReason`.
- The new `Cart`, `Order`, `AgreementsQuote` and `Store` fields are required
  in the types, so hand-built fixtures of these types need them.

## 0.11.0

- `CustomerInput` gains `invoice` (`InvoiceInput`: `{ kind: 'person' }` or
  `{ kind: 'company', title, taxNumber?, taxOffice }`). Omitted means a person
  invoice. `identityNumber` is required (and checksum-validated) for a person
  invoice only; leave it out for a company invoice. A company `taxNumber`
  may be left out when the cart already holds a VKN for a company invoice
  (the service keeps it); without one it is required.
- `Store` gains `companyInvoice` (offer the company invoice only when true;
  absent on older APIs: `false`) and `pricesIncludeTax` (`false` on a
  net-price store: show "+ KDV"; absent: `true`). A company invoice on a
  store without it is refused at `invoice` (400 `invalid_request` on
  `setCustomer`, 422 `invalid_buyer_details` with `field: 'invoice'` on
  checkout). `BuyerDetailField` gains `'invoice'` and `'invoice.taxNumber'`
  (the payment provider refused the VKN).
- `CartCustomer` gains `invoice` (`CartInvoice`): a company shows
  `taxNumberLast4`, never the full VKN. Absent on older APIs: read as
  `{ kind: 'person' }`.
- `Cart` gains `taxMinor` and `pricesIncludeTax`; `CartLine` gains `taxMinor`.
  On net prices (`pricesIncludeTax: false`) KDV is added on top and
  `totalMinor` includes it. Absent on older APIs: read as 0 / `true`.
- `Order` gains `taxMinor` and `pricesIncludeTax`; `AgreementsQuote` and the
  `cart_changed` details gain them too. Same defaults.
- New 400 `invalid_request` paths: `invoice.taxNumber`, `invoice.title`,
  `invoice.taxOffice` (and `identityNumber` for a failed checksum).
  `CheckoutMissing` gains `'invoice.taxNumber'`.

## 0.10.0

- New `carts.applyCode(cartId, code, options?)` (`PUT /v1/carts/:id/coupon`)
  and `carts.removeCode(cartId, options?)` (`DELETE`): enter or remove a
  coupon code; one code per cart, a second replaces the first.
- New error code `coupon_invalid` (422): `details.reason` is `unknown` or
  `used_up`.
- `Cart` gains `discountMinor`, `shippingDiscountMinor`,
  `appliedCampaigns` (`AppliedCampaign[]`), `pendingCampaigns`
  (`PendingCampaign[]`), `couponCode` and `codeReason` (`CouponReason | null`:
  why the entered code does not apply). `CartLine` gains `discountMinor`.
  `totalMinor` is now `subtotal - discount + shipping - shippingDiscount`.
  Absent on older APIs: read as 0 / `[]` / null.
- `Order` gains `discountMinor`, `shippingDiscountMinor` and
  `appliedCampaigns`; `OrderLine` gains `discountMinor`. Same defaults.
- The `cart_changed` details gain `discountMinor`, `shippingDiscountMinor`,
  `appliedCampaigns`, `pendingCampaigns` and `codeReason`; its `lines` carry
  `discountMinor`.
- `CartAgreements` gains `quote` (`AgreementsQuote`: `subtotalMinor`,
  `discountMinor`, `shippingMinor`, `shippingDiscountMinor`, `totalMinor`,
  `appliedCampaigns`, `pendingCampaigns`, `codeReason`): the totals for this
  buyer, with first-order and per-customer conditions evaluated. Show them at
  the review step. Null on older APIs; missing fields read as 0 / `[]` /
  null.
- `Store` gains `hasCodeCampaigns`: offer the code field only when true.
  Absent on older APIs: read as `true`, so the field stays.
- A code found no longer usable at checkout stays on the cart with
  `codeReason` `used_up` or `unknown` until a code is applied again.
- New types `CouponReason`, `AppliedCampaign`, `PendingCampaign` and
  `AgreementsQuote`.
- The new `Cart`, `CartLine`, `Order`, `OrderLine`, `CartAgreements` and
  `Store` fields are required in the types, so hand-built fixtures of these
  types need them.

## 0.9.0

- New `orders.createReturn(orderId, token, { lines, note? }, options?)`: opens
  a return (`POST /v1/orders/:id/returns`). Each line is `{ lineId, quantity,
reason }`; `reason` is `changedMind`, `defective`, `wrongItem`,
  `notAsDescribed` or `other` (`ReturnReason`). The order token goes in the
  JSON body, never in the URL.
- New `orders.cancelReturn(orderId, returnId, token, options?)`: withdraws a
  return that is `requested` or `approved`.
- `Order.returnable` (`OrderReturnable`: `eligible`, `reason`, `deadline`) says
  whether a return can be opened now. `Order.returns` lists the order's
  returns (`OrderReturn`, `ReturnStatus`). `OrderLine.id` is the `lineId` to
  send, and `OrderLine.returnableQuantity` is how many units can still be
  returned. All four are absent on older APIs: treat them as not eligible,
  no returns and 0.
- New error codes `invalid_return` (400), `return_not_allowed` (409) and
  `return_not_found` (404). `return_not_allowed` carries `details.reason`
  (`ReturnBlock`: `unpaid`, `refunded`, `cancelled`, `window_closed`,
  `open_return`, `too_many_returns`, `nothing_left`). The reason is absent
  when a cancel is refused because the return is no longer open.

## 0.8.0

- `Store.marketingConsent` (`MarketingConsentText`): the consent text to show
  next to an unticked box, with its `version`. Absent on older APIs: treat as
  null.
- `CustomerInput.marketingConsent` and `CustomerInput.consentTextVersion`.
  Never pre-tick the box. With a tick, send the `version` that
  `store.marketingConsent` served; a missing or unknown version is refused as
  `invalid_request` with `path: "consentTextVersion"`.
- New client option `buyerUserAgent` and `BUYER_USER_AGENT_HEADER`: the
  buyer's user agent, sent as `x-konfiqo-buyer-user-agent` only with
  `serverKey` or `trustedStorefrontKey`, and ignored without one.

## 0.7.0

- **Breaking:** `Store.legal` (and `StoreLegal`) is removed. Legal texts
  come from `getContent(key)` with the keys in the new `LEGAL_KEYS`
  (`legal.kvkk`, `legal.privacy`, `legal.preliminary-information`,
  `legal.distance-sales`, `legal.returns`, `legal.cookies`; type
  `LegalKey`).
- **Breaking:** `carts.checkout` requires `agreementsHash` and sends it as
  the JSON body `{ agreementsHash }`.
- New `carts.agreements(cartId)`: the order documents filled in for the
  cart plus their hash (`CartAgreements`, `LegalDocument`). Show them,
  then pass the hash to checkout.
- New `REOPEN_AGREEMENTS_HASH`: pass it to `carts.checkout` to re-open a
  pending payment on an `ordered` cart, where `carts.agreements` answers
  `cart_read_only`. After a declined payment, checkout answers
  `agreements_changed`; load the agreements again and ask the buyer to
  accept them.
- `Order.agreements` holds the documents the buyer accepted.
- New `blog.list({ page?, pageSize? })` and `blog.get(slug)` with the types
  `BlogPostSummary`, `BlogPost` and `BlogPostList`. An unknown post rejects
  with the new code `blog_post_not_found`.
- `Store.company` (`StoreCompany`): title, address, tax office, tax number,
  MERSIS number and KEP address.
- New error codes `legal_not_confirmed`, `agreements_changed` and
  `cart_incomplete` (all 409).
- Released together with `@konfiqo/storefront-react` 0.7.0.

## 0.6.2

- `SDK_VERSION` is `'0.6.2'`; nothing else changed. Released together
  with `@konfiqo/storefront-react` 0.6.2.

## 0.6.1

- `SDK_VERSION` is `'0.6.1'`; nothing else changed. Released together
  with `@konfiqo/storefront-react` 0.6.1, which sends pixel events fired
  before the pixels are configured.

## 0.6.0

- Server-safe host helpers for cookie consent and ad pixels:
  `onDefaultDomain(host, suffix)`, `pixelsForHost(adPixels, defaultDomain)`
  and `cookiesForHost(cookies, defaultDomain)`. They use no browser API, so
  server components can call them.
- Released together with `@konfiqo/storefront-react` 0.6.0, which adds
  cookie consent, store analytics and ad-pixel logic for custom
  storefronts. Pixel event ids there follow the product feed rows (variant
  ids; the product as `product_group` before a variant is chosen).

## 0.5.0

- Line personalization. `Product.personalization?` (`ProductPersonalization`:
  `label`, `required`, `minLength`, `maxLength`), `AddLineInput.personalization?`
  and `OrderLine.personalization?` are optional. `CartLine.id`,
  `CartLine.personalization` and `CartLine.personalizationValid` are
  required: they need a Konfiqo commerce API that returns them (released with
  this version), and code that builds `CartLine` fixtures must add them. Also
  the `invalid_personalization` error
  code (`details.lineIds?` on the checkout 409). `carts.updateLine` /
  `carts.removeLine` take a line id (`CartLine.id`); a variant id still
  matches a line without text.

## 0.4.0

First release on npm. Every addition is an optional field (absent from
older API versions), so 0.3.0 code compiles unchanged.

- Store types for cookie consent, all optional (absent from older API
  versions): `Store.cookies?: CookieInfo[]` (the cookies the store uses;
  empty when it uses no optional cookie), `Store.consentVersion?: string`
  (version of the optional cookie set; '' when none) and
  `StoreLegal.cookies?: string | null` (the cookie policy text). New
  exported types `CookieInfo` (`name`, `category`, `purpose`,
  `durationDays`) and `CookieCategory` (`'necessary' | 'analytics' |
'marketing'`).
- `CookieInfo.customDomainOnly?: boolean`: the cookie is set only on a custom
  store domain (Meta and TikTok); leave it out of the banner and policy on a
  default domain.
- Ad pixels: `Store.adPixels?: AdPixels` (the store's public pixel ids:
  `meta.pixelId`, `tiktok.pixelId`, `google.ga4Id` / `adsId` /
  `adsConversionLabel`; load them only after `marketing` consent) and
  `Store.defaultDomainSuffix?: string` (the default domains' suffix; on a
  host under it Meta and TikTok are not loaded).
- `OrderLine.productId?: string | null`: the line's product id, the item id
  ad pixels and analytics report.

## 0.3.0

- The cart id is kept in a first-party cookie, `__Host-konfiqo_cart` (Secure,
  Path=/, SameSite=Lax), as a JSON map keyed by `cartIdKey(storeId)`, so a
  storefront built by the seller on the store domain shares the cart with
  the hosted checkout. Exports `cartIdKey` and the `CookieJar` type.
- Store content: `getContent(key)` returns a Markdoc tree for the React
  `<Content>` component.
- `SDK_VERSION` is `0.3.0`.

## 0.2.0

- Initial public release of the typed Storefront API client.
