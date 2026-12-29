import type { AddressSource } from './address-lists';
import { addressSource } from './address-source';
import {
  DEFAULT_TIMEOUT_MS,
  createTransport,
  isBrowserLike,
  type TransportErrors,
  type TransportMethod,
} from '../transport';
import type { Session } from '../session/session';
import { StorefrontError, errorFromResponse } from './errors';
import {
  normalizeAgreements,
  normalizeCart,
  normalizeOrder,
  normalizeStore,
} from './normalize';
import type {
  AddLineInput,
  AddressInput,
  BlogPost,
  BlogPostList,
  Account,
  AccountProfileInput,
  Cart,
  CategoryList,
  CartAgreements,
  CheckoutResult,
  CustomerInput,
  CreateReturnInput,
  Order,
  OrderReturn,
  Product,
  ProductListQuery,
  ProductPage,
  SavedAddress,
  SavedAddressInput,
  ShippingOptionList,
  Store,
  StoreContent,
  UpdateLineInput,
} from './models';

export { DEFAULT_TIMEOUT_MS };

/** Header carrying the publishable key on every request. */
export const PUBLISHABLE_KEY_HEADER = 'x-konfiqo-publishable-key';
/** Header carrying the trusted storefront key (server-side only). */
export const STOREFRONT_KEY_HEADER = 'x-konfiqo-storefront-key';
/** Header carrying the store's server key (server-side only). */
export const SERVER_KEY_HEADER = 'x-konfiqo-server-key';
/** Header carrying the checkout challenge token (checkout only). */
export const TURNSTILE_TOKEN_HEADER = 'x-konfiqo-turnstile-token';
/** Header carrying the buyer's IP (only with a server key or the trusted storefront key). */
export const BUYER_IP_HEADER = 'x-konfiqo-buyer-ip';
/** Header carrying the buyer's user agent (only with a server key or the trusted storefront key). */
export const BUYER_USER_AGENT_HEADER = 'x-konfiqo-buyer-user-agent';

/** Per-call options, accepted as the last argument of every method. */
export interface RequestOptions {
  /**
   * Aborts the request: it rejects with code `aborted`. Combined with the
   * client timeout (whichever comes first wins).
   */
  signal?: AbortSignal;
  /**
   * **Server-side only.** A `Cookie` header to forward, so a server-rendered
   * storefront can call the account routes (and checkout) as the buyer:
   * pass the incoming request's `cookie` header (or just
   * `__Host-sid=<value>`). Browsers ignore a `Cookie` header set from
   * script; there the identity session cookie rides along by itself on a
   * same-origin `baseUrl`.
   */
  cookie?: string;
}

/**
 * The `agreementsHash` to send when re-opening payment on an `ordered` cart.
 *
 * On an `ordered` cart (the buyer already placed the order and payment is
 * still pending), `carts.agreements` answers `cart_read_only`, so there is no
 * fresh hash to send. Pass this value to `carts.checkout` instead: commerce
 * re-opens the pending payment and does not read the hash on that path.
 *
 * If the old order was cancelled (for example, after a declined payment),
 * commerce answers `agreements_changed` instead. Then call
 * `carts.agreements` again, show the documents, ask the buyer to accept them,
 * and check out with the new `agreementsHash`.
 */
export const REOPEN_AGREEMENTS_HASH = '0'.repeat(64);

/** Options of `carts.checkout`. */
export interface CheckoutOptions extends RequestOptions {
  /**
   * The `agreementsHash` of the {@link CartAgreements} the buyer was
   * shown (`carts.agreements`). Sent as the JSON body. Checkout refuses
   * with `agreements_changed` when the cart or a legal text changed since.
   * To re-open payment on an `ordered` cart, pass
   * {@link REOPEN_AGREEMENTS_HASH}.
   */
  agreementsHash: string;
  /**
   * The checkout challenge token (Cloudflare Turnstile), required when
   * `store.checkoutChallenge` is set. Single-use: get a new one (reset the
   * widget) for every checkout call. Sent as `x-konfiqo-turnstile-token`.
   */
  turnstileToken?: string;
}

/** Options of {@link createStorefrontClient}. */
export interface StorefrontClientOptions {
  /**
   * The Storefront API base: `https://<store domain>/api` (or the relative
   * `/api` in a same-origin browser app). Requests go to `${baseUrl}/v1/...`,
   * so do not include `/v1`.
   */
  baseUrl: string;
  /** The store's publishable key (`pk_live_…` / `pk_test_…`). Public. */
  publishableKey: string;
  /** A `fetch` implementation; defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /** Per-request timeout in milliseconds (default {@link DEFAULT_TIMEOUT_MS}). */
  timeoutMs?: number;
  /**
   * **Server-side only.** The shared storefront key that lets a server-side
   * renderer report the real buyer IP (`buyerIp`), so throttling and the
   * payment provider see the buyer instead of the server. Sent as
   * `x-konfiqo-storefront-key`. Constructing a client with it where
   * `window` exists throws: never ship this key to a browser.
   */
  trustedStorefrontKey?: string;
  /**
   * **Server-side only.** The store's own server key, minted by the store
   * operator. It lets the seller's server report the real buyer IP
   * (`buyerIp`). Sent as `x-konfiqo-server-key` next to the publishable
   * key. Needs `buyerIp`, cannot be combined with `trustedStorefrontKey`,
   * and constructing a client with it in a browser throws.
   */
  serverKey?: string;
  /**
   * The buyer's IP address, sent as `x-konfiqo-buyer-ip`. Required with
   * `serverKey` or `trustedStorefrontKey`, ignored without one. Create one
   * client per incoming request on the server.
   */
  buyerIp?: string;
  /**
   * The buyer's browser user agent, sent as `x-konfiqo-buyer-user-agent`
   * so the store can record it with the buyer's marketing consent. Optional,
   * and ignored without `serverKey` or `trustedStorefrontKey` (the API
   * trusts it from a keyed caller only, like `buyerIp`). Pass the
   * `User-Agent` header of the incoming request.
   */
  buyerUserAgent?: string;
  /**
   * The buyer's signed-in identity session (`createSession` of
   * `@konfiqo/client`), for apps and other non-browser callers: the
   * `account` calls and `carts.checkout` then carry `Authorization: DPoP`
   * and a `DPoP` proof, and a 401 `not_signed_in` is retried once after
   * a refresh. Leave it out in a browser: there the identity cookie
   * (`__Host-sid`, set through the store's `/auth` proxy) signs the buyer
   * in, which needs a same-origin `baseUrl` (`/api`).
   */
  session?: Session;
}

/**
 * A typed client of the Storefront API (`/v1`).
 *
 * Every method returns the response body, or rejects with a
 * {@link StorefrontError}. Nothing is retried: whether to retry is the
 * caller's decision, because writes are not safely repeatable — in
 * particular `carts.checkout` on a cart whose order failed places a
 * **new** order, so a blind retry could open a second payment.
 */
export interface StorefrontClient {
  /**
   * `GET /v1/content/:key`: a piece of store content as a renderable
   * Markdoc tree. Rejects `content_not_found` (404) for an unknown key.
   */
  getContent(key: string, options?: RequestOptions): Promise<StoreContent>;
  /**
   * The address lists (`/v1/address-areas`): countries, places and search, and
   * the check of an address. One object for the client's life. Rejects when
   * the store cannot read them; an address may then be typed and is accepted.
   */
  readonly addresses: AddressSource;
  /** Store information. */
  readonly store: {
    /** `GET /v1/store`: name, language, currency, logo, theme, contact, company details, shipping rules. */
    get(options?: RequestOptions): Promise<Store>;
  };
  /** Blog posts. Only published posts whose time has come are served. */
  readonly blog: {
    /**
     * `GET /v1/blog`: a page of posts, newest first. `pageSize` is 1 to 50
     * (default 12). A page past the end answers an empty `items`.
     */
    list(
      query?: { page?: number; pageSize?: number },
      options?: RequestOptions,
    ): Promise<BlogPostList>;
    /** `GET /v1/blog/:slug`. Rejects with `blog_post_not_found`. */
    get(slug: string, options?: RequestOptions): Promise<BlogPost>;
  };
  /** Categories. */
  readonly categories: {
    /** `GET /v1/categories`: the active category tree. */
    list(options?: RequestOptions): Promise<CategoryList>;
  };
  /** Products. */
  readonly products: {
    /** `GET /v1/products`: a page of products, optionally filtered. */
    list(
      query?: ProductListQuery,
      options?: RequestOptions,
    ): Promise<ProductPage>;
    /** `GET /v1/products/:slug`. Rejects with `product_not_found`. */
    get(slug: string, options?: RequestOptions): Promise<Product>;
  };
  /** Carts. Every cart write answers the updated cart. */
  readonly carts: {
    /** `POST /v1/carts`: a new, empty cart. */
    create(options?: RequestOptions): Promise<Cart>;
    /**
     * `POST /v1/carts/recover`: turns the `t` token of an abandoned-cart
     * e-mail link into a **new** cart with the same lines (no buyer data).
     * Rejects `invalid_recovery_token` (400) or `cart_not_recoverable` (410:
     * the cart was ordered, expired or deleted).
     */
    recover(
      token: string,
      options?: RequestOptions,
    ): Promise<{ cartId: string }>;
    /** `GET /v1/carts/:id`. Also reopens a cart whose payment failed. */
    get(cartId: string, options?: RequestOptions): Promise<Cart>;
    /** `POST /v1/carts/:id/lines`: adds units of a variant. */
    addLine(
      cartId: string,
      input: AddLineInput,
      options?: RequestOptions,
    ): Promise<Cart>;
    /**
     * `PATCH /v1/carts/:id/lines/:lineId`: sets a line's quantity. `lineId`
     * is `CartLine.id`; a variant id still matches a line without text.
     */
    updateLine(
      cartId: string,
      lineId: string,
      input: UpdateLineInput,
      options?: RequestOptions,
    ): Promise<Cart>;
    /** `DELETE /v1/carts/:id/lines/:lineId`: removes a line (`CartLine.id`). */
    removeLine(
      cartId: string,
      lineId: string,
      options?: RequestOptions,
    ): Promise<Cart>;
    /**
     * `PUT /v1/carts/:id/coupon`: enters a coupon code on the cart (one per
     * cart: a second replaces the first) and answers the cart priced with
     * it. Rejects `coupon_invalid` (422, `details.reason`: `unknown` or
     * `used_up`); the cart keeps its previous code then.
     */
    applyCode(
      cartId: string,
      code: string,
      options?: RequestOptions,
    ): Promise<Cart>;
    /** `DELETE /v1/carts/:id/coupon`: removes the cart's code. */
    removeCode(cartId: string, options?: RequestOptions): Promise<Cart>;
    /**
     * `PUT /v1/carts/:id/gift-card`: enters a gift card code on the cart,
     * after the cards already on it (up to 5; they pay in the order entered,
     * each up to what is left of the total) and answers the cart with the
     * cards' shares (`giftCards`, `giftCardMinor`, `amountDueMinor`). The same
     * card entered again keeps its place. Rejects `gift_card_invalid` (422,
     * `details.reason`: `unknown`, `expired`, `empty`, `inactive` or
     * `too_many`); the cart keeps its cards then.
     */
    applyGiftCard(
      cartId: string,
      code: string,
      options?: RequestOptions,
    ): Promise<Cart>;
    /**
     * Removes one gift card from the cart (`cardId`, from `cart.giftCards`),
     * or every card without it (`DELETE /v1/carts/:id/gift-card[/:cardId]`).
     */
    removeGiftCard(
      cartId: string,
      cardId?: string | RequestOptions,
      options?: RequestOptions,
    ): Promise<Cart>;
    /** `PUT /v1/carts/:id/customer`: sets the buyer. */
    setCustomer(
      cartId: string,
      input: CustomerInput,
      options?: RequestOptions,
    ): Promise<Cart>;
    /** `PUT /v1/carts/:id/address`: sets the shipping (and billing) address. */
    setAddress(
      cartId: string,
      input: AddressInput,
      options?: RequestOptions,
    ): Promise<Cart>;
    /** `GET /v1/carts/:id/shipping-options`: the options this cart can use. */
    shippingOptions(
      cartId: string,
      options?: RequestOptions,
    ): Promise<ShippingOptionList>;
    /** `PUT /v1/carts/:id/shipping-option`: selects a shipping option by id. */
    setShippingOption(
      cartId: string,
      optionId: string,
      options?: RequestOptions,
    ): Promise<Cart>;
    /**
     * `POST /v1/carts/:id/agreements`: the order documents (preliminary
     * information and distance sales agreement) filled in with this cart,
     * and their hash. Show the documents, ask the buyer to accept them,
     * then pass the hash to `checkout`. Call it again after any change to
     * the cart. Refuses with `legal_not_confirmed` (the store takes no
     * orders yet), `cart_incomplete`, or `cart_read_only` (the cart is
     * ordered or expired; to re-open payment on an ordered cart, see
     * {@link REOPEN_AGREEMENTS_HASH}).
     */
    agreements(
      cartId: string,
      options?: RequestOptions,
    ): Promise<CartAgreements>;
    /**
     * `POST /v1/carts/:id/checkout`: places the order (or re-opens payment
     * for the cart's order) and answers how to present payment. Keep the
     * returned `token`: it is returned only once. Not retried.
     *
     * Aborting (`signal`) only stops waiting: the server may still place
     * the order. Read the cart again before showing a result.
     *
     * A signed-in buyer (the `session` option, or the identity cookie)
     * orders with their verified email and the order is linked to their
     * account; a credential that does not verify is 401 `not_signed_in`
     * (retried once after a refresh with a `session`). Without one the
     * buyer checks out as a guest.
     *
     * When `store.checkoutChallenge` is set, pass a fresh
     * `turnstileToken` (see `renderTurnstile`); tokens are single-use, so
     * reset the widget after every call. Re-opening payment on an already
     * ordered cart needs no token.
     *
     * `agreementsHash` is required: send the hash from `agreements` that
     * the buyer accepted. On `agreements_changed`, load the agreements
     * again, show them and ask the buyer to accept before checking out
     * with the new hash. This also happens after a declined payment: the
     * cart opens again and the next order gets a new number. To re-open
     * payment on an
     * `ordered` cart, where `agreements` answers `cart_read_only`, pass
     * {@link REOPEN_AGREEMENTS_HASH}.
     */
    checkout(cartId: string, options: CheckoutOptions): Promise<CheckoutResult>;
  };
  /** Buyer order status. */
  readonly orders: {
    /** `GET /v1/orders/:id?token=`: the order, for the buyer holding its token. */
    get(
      orderId: string,
      token: string,
      options?: RequestOptions,
    ): Promise<Order>;
    /**
     * `POST /v1/orders/:id/returns`: opens a return for the buyer holding
     * the order's token (sent in the body, never in the URL). Show the form
     * only when `order.returnable.eligible`; the server checks again.
     * Rejects `invalid_return` (400: a line not of this order, a repeated
     * line, or more units than `returnableQuantity`), `return_not_allowed`
     * (409, `details.reason`), `order_not_found`, `order_unavailable`.
     */
    createReturn(
      orderId: string,
      token: string,
      input: CreateReturnInput,
      options?: RequestOptions,
    ): Promise<OrderReturn>;
    /**
     * `POST /v1/orders/:id/returns/:returnId/cancel`: withdraws a
     * `requested` or `approved` return. Rejects `return_not_allowed` (409)
     * from any other status, `return_not_found` (404) for a return of
     * another order.
     */
    cancelReturn(
      orderId: string,
      returnId: string,
      token: string,
      options?: RequestOptions,
    ): Promise<OrderReturn>;
  };
  /**
   * The signed-in buyer's account. Buyers sign in at the store's identity
   * service (`store.identity`), not here: in a browser with `@konfiqo/web`'s
   * `createBrowserIdentity` (the `__Host-sid` cookie, which the browser
   * sends by itself on a same-origin `baseUrl`), in an app with `@konfiqo/client/identity` and the
   * `session` option. On a server, forward the buyer's cookie with the
   * `cookie` call option. Every call rejects `not_signed_in` (401) without
   * a valid sign-in.
   */
  readonly account: {
    /**
     * `GET /v1/account[?page=]`: profile, saved addresses and a page of
     * orders (20 per page, newest first). Rejects `not_signed_in` (401).
     */
    get(page?: number, options?: RequestOptions): Promise<Account>;
    /**
     * `GET /v1/account/orders/:number`: one of the signed-in buyer's own
     * orders (by `order.number`, e.g. `261115-ABC`), the same order as
     * `orders.get` without a token; needs no order token, so an order
     * placed on the web or another device opens too. Rejects
     * `not_signed_in` (401) and `order_not_found` (404, also for another
     * buyer's number).
     */
    order(number: string, options?: RequestOptions): Promise<Order>;
    /**
     * `PUT /v1/account/profile`: saves name, surname and a Turkish mobile
     * phone. Creates the buyer's record on first save.
     */
    updateProfile(
      profile: AccountProfileInput,
      options?: RequestOptions,
    ): Promise<void>;
    /**
     * `PUT /v1/account/addresses`: replaces the saved addresses (at most 5,
     * at most one default). Resolves the list as stored (ids filled in).
     * Rejects `profile_required` (409) until a profile is saved.
     */
    saveAddresses(
      addresses: SavedAddressInput[],
      options?: RequestOptions,
    ): Promise<SavedAddress[]>;
  };
  /** Catalog images. */
  readonly media: {
    /**
     * The absolute URL of a storage key (product `image`, store `logo`,
     * theme `logo` / `favicon` / section `image`), usable in `<img src>`:
     * `${baseUrl}/v1/media/<key, each segment encoded>?pk=<publishable key>`.
     *
     * @throws TypeError (`invalid_path_segment`) when a key segment is
     * empty, `.` or `..`.
     */
    url(key: string): string;
  };
}

type Method = TransportMethod;

/**
 * One encoded path segment. `encodeURIComponent` leaves `.` and `..` as
 * they are, and URL normalisation would turn them into another route, so
 * those (and an empty segment) are refused.
 */
function seg(v: string): string {
  if (typeof v !== 'string' || v === '' || v === '.' || v === '..') {
    throw new TypeError(
      `invalid_path_segment: ${JSON.stringify(v)} is not a valid path segment`,
    );
  }
  return encodeURIComponent(v);
}

/**
 * Creates a Storefront API client.
 *
 * @throws TypeError when `baseUrl` or `publishableKey` is empty, when
 * `serverKey` or `trustedStorefrontKey` is given without `buyerIp`, when
 * both keys are given together, or when either key is given in a
 * browser-like host (`window` or `document` defined, or a web worker).
 * Hosts that define `window` on a server (jsdom, Electron renderers,
 * React Native) are refused too: keep these keys in a plain server process.
 */
export function createStorefrontClient(
  options: StorefrontClientOptions,
): StorefrontClient {
  const baseUrl = options.baseUrl?.trim().replace(/\/+$/, '');
  if (!baseUrl)
    throw new TypeError('createStorefrontClient: baseUrl is required');
  const publishableKey = options.publishableKey?.trim();
  if (!publishableKey)
    throw new TypeError('createStorefrontClient: publishableKey is required');
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!(timeoutMs > 0) || !Number.isFinite(timeoutMs)) {
    throw new TypeError(
      'createStorefrontClient: timeoutMs must be a positive number',
    );
  }

  const baseHeaders: Record<string, string> = {
    [PUBLISHABLE_KEY_HEADER]: publishableKey,
  };
  if (
    options.serverKey !== undefined &&
    options.trustedStorefrontKey !== undefined
  ) {
    throw new TypeError(
      'createStorefrontClient: serverKey and trustedStorefrontKey cannot be used together',
    );
  }
  if (options.serverKey !== undefined) {
    if (isBrowserLike()) {
      throw new TypeError(
        'createStorefrontClient: serverKey must never be used in a browser',
      );
    }
    const buyerIp = options.buyerIp?.trim();
    if (!buyerIp) {
      throw new TypeError(
        'createStorefrontClient: buyerIp is required with serverKey',
      );
    }
    baseHeaders[SERVER_KEY_HEADER] = options.serverKey;
    baseHeaders[BUYER_IP_HEADER] = buyerIp;
  }
  if (options.trustedStorefrontKey !== undefined) {
    if (isBrowserLike()) {
      throw new TypeError(
        'createStorefrontClient: trustedStorefrontKey is server-only and must never be used in a browser',
      );
    }
    const buyerIp = options.buyerIp?.trim();
    if (!buyerIp) {
      throw new TypeError(
        'createStorefrontClient: buyerIp is required with trustedStorefrontKey',
      );
    }
    baseHeaders[STOREFRONT_KEY_HEADER] = options.trustedStorefrontKey;
    baseHeaders[BUYER_IP_HEADER] = buyerIp;
  }

  const buyerUserAgent = options.buyerUserAgent?.trim();
  if (
    buyerUserAgent &&
    (options.serverKey !== undefined ||
      options.trustedStorefrontKey !== undefined)
  ) {
    baseHeaders[BUYER_USER_AGENT_HEADER] = buyerUserAgent;
  }

  const transport = (auth?: Session) =>
    createTransport({
      baseUrl,
      // Read per call, as before the transport split: a `fetch` set on the
      // options object later is still used.
      get fetch() {
        return options.fetch;
      },
      timeoutMs,
      headers: baseHeaders,
      errors: storefrontErrors,
      auth,
    }).request;
  const request = transport();
  // The buyer's calls (account, checkout): signed with the session, if any.
  const signed = options.session ? transport(options.session) : request;

  const get = <T>(path: () => string, options?: RequestOptions) =>
    request<T>('GET', path, undefined, options);
  const send = <T>(
    method: Method,
    path: string,
    body: unknown,
    o?: RequestOptions,
    extra: Record<string, string> = {},
    emptyOk = false,
  ) => signed<T>(method, () => path, body, o, extra, { emptyOk });
  const cart = (id: string) => `/v1/carts/${seg(id)}`;
  const cartRequest = async (
    method: Method,
    path: () => string,
    body: unknown,
    o?: RequestOptions,
  ): Promise<Cart> => normalizeCart(await request<Cart>(method, path, body, o));
  const cartGet = (id: string, o?: RequestOptions) =>
    cartRequest('GET', () => cart(id), undefined, o);

  return {
    addresses: addressSource((method, path, body) =>
      request(method, () => path, body),
    ),
    getContent: (key, o) =>
      get<StoreContent>(() => `/v1/content/${seg(key)}`, o),
    store: {
      get: async (o) => normalizeStore(await get<Store>(() => '/v1/store', o)),
    },
    blog: {
      list: (query = {}, o) =>
        get<BlogPostList>(() => {
          const params = new URLSearchParams();
          if (query.page !== undefined) params.set('page', String(query.page));
          if (query.pageSize !== undefined)
            params.set('pageSize', String(query.pageSize));
          const qs = params.toString();
          return `/v1/blog${qs ? `?${qs}` : ''}`;
        }, o),
      get: (slug, o) => get<BlogPost>(() => `/v1/blog/${seg(slug)}`, o),
    },
    categories: {
      list: (o) => get<CategoryList>(() => '/v1/categories', o),
    },
    products: {
      list: (query = {}, o) =>
        get<ProductPage>(() => {
          const params = new URLSearchParams();
          if (query.category !== undefined)
            params.set('category', query.category);
          if (query.q !== undefined) params.set('q', query.q);
          if (query.page !== undefined) params.set('page', String(query.page));
          if (query.pageSize !== undefined)
            params.set('pageSize', String(query.pageSize));
          const qs = params.toString();
          return `/v1/products${qs ? `?${qs}` : ''}`;
        }, o),
      get: (slug, o) => get<Product>(() => `/v1/products/${seg(slug)}`, o),
    },
    carts: {
      create: (o) => cartRequest('POST', () => '/v1/carts', undefined, o),
      recover: (token, o) =>
        request<{ cartId: string }>(
          'POST',
          () => '/v1/carts/recover',
          { token },
          o,
        ),
      get: (cartId, o) => cartGet(cartId, o),
      addLine: (cartId, input, o) =>
        cartRequest(
          'POST',
          () => `${cart(cartId)}/lines`,
          {
            variantId: input.variantId,
            quantity: input.quantity,
            ...(input.personalization !== undefined && {
              personalization: input.personalization,
            }),
          },
          o,
        ),
      updateLine: (cartId, lineId, input, o) =>
        cartRequest(
          'PATCH',
          () => `${cart(cartId)}/lines/${seg(lineId)}`,
          { quantity: input.quantity },
          o,
        ),
      removeLine: (cartId, lineId, o) =>
        cartRequest(
          'DELETE',
          () => `${cart(cartId)}/lines/${seg(lineId)}`,
          undefined,
          o,
        ),
      applyCode: (cartId, code, o) =>
        cartRequest('PUT', () => `${cart(cartId)}/coupon`, { code }, o),
      removeCode: (cartId, o) =>
        cartRequest('DELETE', () => `${cart(cartId)}/coupon`, undefined, o),
      applyGiftCard: (cartId, code, o) =>
        cartRequest('PUT', () => `${cart(cartId)}/gift-card`, { code }, o),
      removeGiftCard: (cartId, cardId, o) => {
        // `removeGiftCard(cartId, options)` (before several cards) still works.
        const id = typeof cardId === 'string' ? cardId : undefined;
        const opts = typeof cardId === 'object' ? cardId : o;
        return cartRequest(
          'DELETE',
          () =>
            id
              ? `${cart(cartId)}/gift-card/${encodeURIComponent(id)}`
              : `${cart(cartId)}/gift-card`,
          undefined,
          opts,
        );
      },
      setCustomer: (cartId, input, o) =>
        cartRequest('PUT', () => `${cart(cartId)}/customer`, input, o),
      setAddress: (cartId, input, o) =>
        cartRequest('PUT', () => `${cart(cartId)}/address`, input, o),
      shippingOptions: (cartId, o) =>
        get<ShippingOptionList>(() => `${cart(cartId)}/shipping-options`, o),
      setShippingOption: (cartId, optionId, o) =>
        cartRequest(
          'PUT',
          () => `${cart(cartId)}/shipping-option`,
          { id: optionId },
          o,
        ),
      agreements: async (cartId, o) =>
        normalizeAgreements(
          await request<CartAgreements>(
            'POST',
            () => `${cart(cartId)}/agreements`,
            undefined,
            o,
          ),
        ),
      checkout: async (cartId, o) => {
        // A request without a valid hash cannot succeed: refuse it here.
        const hash: unknown = o?.agreementsHash;
        if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/i.test(hash)) {
          throw new StorefrontError(
            'invalid_request',
            0,
            'carts.checkout needs the agreementsHash of carts.agreements (64 hex characters)',
            {
              issues: [
                {
                  path: 'agreementsHash',
                  message:
                    'Must be the 64 hex characters from carts.agreements',
                },
              ],
            },
          );
        }
        return signed<CheckoutResult>(
          'POST',
          () => `${cart(cartId)}/checkout`,
          { agreementsHash: o.agreementsHash },
          o,
          o.turnstileToken
            ? { [TURNSTILE_TOKEN_HEADER]: o.turnstileToken }
            : {},
        );
      },
    },
    orders: {
      get: async (orderId, token, o) =>
        normalizeOrder(
          await get<Order>(
            () =>
              `/v1/orders/${seg(orderId)}?token=${encodeURIComponent(token)}`,
            o,
          ),
        ),
      createReturn: (orderId, token, input, o) =>
        request<OrderReturn>(
          'POST',
          () => `/v1/orders/${seg(orderId)}/returns`,
          {
            token,
            lines: input.lines,
            ...(input.note !== undefined && { note: input.note }),
          },
          o,
        ),
      cancelReturn: (orderId, returnId, token, o) =>
        request<OrderReturn>(
          'POST',
          () => `/v1/orders/${seg(orderId)}/returns/${seg(returnId)}/cancel`,
          { token },
          o,
        ),
    },
    account: {
      get: (page, o) =>
        send<Account>(
          'GET',
          page === undefined
            ? '/v1/account'
            : `/v1/account?page=${encodeURIComponent(String(page))}`,
          undefined,
          o,
        ),
      order: async (number, o) =>
        normalizeOrder(
          await send<Order>(
            'GET',
            `/v1/account/orders/${seg(number)}`,
            undefined,
            o,
          ),
        ),
      updateProfile: (profile, o) =>
        send<void>(
          'PUT',
          '/v1/account/profile',
          {
            name: profile.name,
            surname: profile.surname,
            phone: profile.phone,
          },
          o,
          {},
          true,
        ),
      saveAddresses: async (addresses, o) =>
        (
          await send<{ addresses: SavedAddress[] }>(
            'PUT',
            '/v1/account/addresses',
            { addresses },
            o,
          )
        ).addresses,
    },
    media: {
      url: (key) =>
        `${baseUrl}/v1/media/${key.split('/').map(seg).join('/')}?pk=${encodeURIComponent(publishableKey)}`,
    },
  };
}

/** The Storefront API's errors for the transport. */
const storefrontErrors: TransportErrors = {
  aborted: (signal) => abortError(signal),
  transport: (cause, timedOut, timeoutMs) =>
    transportError(cause, timedOut, timeoutMs),
  response: (status, body, headers) => errorFromResponse(status, body, headers),
  invalidResponse: (status) =>
    new StorefrontError(
      'invalid_response',
      status,
      'Storefront API answered a non-JSON body',
      undefined,
    ),
};

/** The caller aborted the request (`options.signal`). */
function abortError(signal: AbortSignal): StorefrontError {
  return new StorefrontError(
    'aborted',
    0,
    'Storefront API request was aborted',
    undefined,
    { cause: signal.reason },
  );
}

/** A fetch / body-read failure as `timeout` or `network_error`. */
function transportError(
  e: unknown,
  timedOut: boolean,
  timeoutMs: number,
): StorefrontError {
  if (timedOut) {
    return new StorefrontError(
      'timeout',
      0,
      `Storefront API did not answer within ${timeoutMs} ms`,
      { timeoutMs },
      { cause: e },
    );
  }
  return new StorefrontError(
    'network_error',
    0,
    'Storefront API could not be reached',
    undefined,
    {
      cause: e,
    },
  );
}
