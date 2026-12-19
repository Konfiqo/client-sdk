import { createTransport, DEFAULT_TIMEOUT_MS } from '../transport';
import type { Session } from '../session/session';
import {
  CONTENT_NOT_FOUND,
  CONTENT_PREVIEW_INVALID,
  ContentError,
  contentErrors,
  isContentError,
} from './errors';
import type {
  BannerSlot,
  ContentLocale,
  Layout,
  Page,
  Post,
  PostList,
  Story,
} from './types';

/** The app gateway, where the content routes live. */
export const DEFAULT_GATEWAY_URL = 'https://gateway.konfiqo.com';

/** The largest `limit` of {@link ContentClient.posts}. */
export const CONTENT_POSTS_MAX_LIMIT = 50;

/** The header that names the app client. */
const CLIENT_HEADER = 'x-konfiqo-client';
/** The header that carries the preview token. */
const PREVIEW_HEADER = 'x-konfiqo-preview';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Options of {@link createContentClient}. */
export interface ContentClientOptions {
  /** The app client id (a UUID), sent as `x-konfiqo-client` on every call. */
  clientId: string;
  /**
   * The customer's session (`createSession`). While it is signed in, calls
   * also carry its DPoP headers; content is the same for guests and
   * customers. When the session can no longer refresh (`session_expired`),
   * the read is sent again once as a guest; the session is left as it is.
   */
  session?: Session;
  /** The app gateway origin (default {@link DEFAULT_GATEWAY_URL}). */
  baseUrl?: string;
  /** A `fetch` implementation; defaults to the global one (read per call). */
  fetch?: typeof fetch;
  /** Per-request timeout in milliseconds (default `DEFAULT_TIMEOUT_MS`). */
  timeoutMs?: number;
  /**
   * The locale of every read, sent as `?locale=`. Omitted, nothing is sent
   * and the service answers `tr`.
   */
  locale?: ContentLocale;
}

/** Per-call options. */
export interface ContentCallOptions {
  /** Aborts the request (`aborted`). */
  signal?: AbortSignal;
}

/** Parameters of {@link ContentClient.posts}. */
export interface ContentPostsParams {
  /** Only posts with this tag. */
  tag?: string;
  /** The previous page's `nextCursor`. */
  cursor?: string;
  /** Page size, an integer 1 to 50 (default: the server's, 20). */
  limit?: number;
}

/** What {@link ContentClient.onPreviewChange} listeners receive. */
export interface ContentPreviewChange {
  /** The preview token now in use; `null` when no preview is active. */
  token: string | null;
  /**
   * `true` when the client ended the preview itself because the service
   * refused the token with `preview_invalid` (see
   * {@link ContentClient.setPreviewToken});
   * `false` for a change made through `setPreviewToken`.
   */
  expired: boolean;
}

/**
 * The content read API of the app gateway: layouts, posts, pages, stories
 * and banner slots, for guests and signed-in customers alike.
 */
export interface ContentClient {
  /** The gateway origin, without a trailing slash. */
  readonly baseUrl: string;
  /**
   * A screen layout with its blocks resolved; `null` when there is none
   * with this key (`content_not_found`; any other 404, such as a route
   * `not_found`, rejects).
   *
   * @throws TypeError when `key` is empty
   */
  layout(key: string, opts?: ContentCallOptions): Promise<Layout | null>;
  /**
   * One page of posts, newest first.
   *
   * @throws TypeError when `limit` is not an integer from 1 to 50
   */
  posts(
    params?: ContentPostsParams,
    opts?: ContentCallOptions,
  ): Promise<PostList>;
  /**
   * One post by its slug; `null` when there is none (`content_not_found`; any
   * other 404, such as a route `not_found`, rejects).
   *
   * @throws TypeError when `slug` is empty
   */
  post(slug: string, opts?: ContentCallOptions): Promise<Post | null>;
  /**
   * One page by its key; `null` when there is none (`content_not_found`; any
   * other 404, such as a route `not_found`, rejects).
   *
   * @throws TypeError when `key` is empty
   */
  page(key: string, opts?: ContentCallOptions): Promise<Page | null>;
  /** The live stories, in order. */
  stories(opts?: ContentCallOptions): Promise<Story[]>;
  /**
   * One banner slot by its key; `null` when there is none
   * (`content_not_found`; any other 404, such as a route `not_found`,
   * rejects).
   *
   * @throws TypeError when `key` is empty
   */
  bannerSlot(
    key: string,
    opts?: ContentCallOptions,
  ): Promise<BannerSlot | null>;
  /**
   * Starts (a token) or ends (`null`) a preview. While a token is set every
   * read sends it as `x-konfiqo-preview`, and the service answers drafts and
   * scheduled items too. Its answers carry `Vary: x-konfiqo-preview`, so the
   * platform's HTTP cache keeps preview and public answers apart.
   *
   * An expired, revoked or unknown token is refused with 403
   * `preview_invalid` (`CONTENT_PREVIEW_INVALID`). The client then
   * clears the token, tells the {@link onPreviewChange} listeners with
   * `expired: true`, and the read rejects with that `ContentError`; read
   * again for the public answer (the React hooks do so on their own). A
   * preview read the service could not finish rejects with 502
   * `preview_unavailable` (`CONTENT_PREVIEW_UNAVAILABLE`) and keeps the
   * token.
   *
   * @throws TypeError when `token` is neither a non-empty string nor `null`
   */
  setPreviewToken(token: string | null): void;
  /** The preview token in use, or `null`. */
  previewToken(): string | null;
  /**
   * Calls `listener` whenever the preview token changes (set, cleared, or
   * cleared by the client as expired). Returns the unsubscribe function.
   */
  onPreviewChange(listener: (change: ContentPreviewChange) => void): () => void;
}

function nonEmpty(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

/**
 * Whether `e` is the session's `IdentityError` `session_expired` (identity
 * refused the refresh). Recognised by `name` and `code`, not `instanceof`,
 * so an error from another copy of `@konfiqo/client` counts too.
 */
function isSessionExpired(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const { name, code } = e as { name?: unknown; code?: unknown };
  return name === 'IdentityError' && code === 'session_expired';
}

/**
 * Creates the content client of `@konfiqo/client/content`.
 *
 * @throws TypeError when `clientId` is not a UUID, `locale` is neither
 * `tr` nor `en`, or `timeoutMs` is not a positive number.
 */
export function createContentClient(
  options: ContentClientOptions,
): ContentClient {
  const { clientId, session, locale } = options ?? {};
  if (typeof clientId !== 'string' || !UUID.test(clientId)) {
    throw new TypeError('createContentClient: clientId must be a UUID');
  }
  if (locale !== undefined && locale !== 'tr' && locale !== 'en') {
    throw new TypeError("createContentClient: locale must be 'tr' or 'en'");
  }
  const baseUrl = (options.baseUrl ?? DEFAULT_GATEWAY_URL).replace(/\/+$/, '');
  const common = {
    baseUrl,
    get fetch() {
      return options.fetch;
    },
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    headers: { [CLIENT_HEADER]: clientId },
    errors: contentErrors,
  };
  // Every call names the app. A guest call carries nothing else.
  const guest = createTransport(common);
  // Signed in, the session adds its DPoP headers (and refreshes once on a
  // refused token); signed out, it adds nothing.
  const signed = session ? createTransport({ ...common, auth: session }) : null;

  /**
   * One GET. A session that can no longer refresh (`session_expired`) does
   * not block content: the read is sent again once as a guest.
   */
  async function get<T>(
    path: string,
    opts: ContentCallOptions | undefined,
    headers: Record<string, string>,
  ): Promise<T> {
    if (!signed)
      return guest.request<T>('GET', () => path, undefined, opts, headers);
    try {
      return await signed.request<T>(
        'GET',
        () => path,
        undefined,
        opts,
        headers,
      );
    } catch (e) {
      if (!isSessionExpired(e)) throw e;
      return guest.request<T>('GET', () => path, undefined, opts, headers);
    }
  }

  let preview: string | null = null;
  const listeners = new Set<(change: ContentPreviewChange) => void>();

  function changePreview(token: string | null, expired: boolean): void {
    if (token === preview) return;
    preview = token;
    for (const l of [...listeners]) l({ token, expired });
  }

  /** `path` with the client's locale and `params`, as a query string. */
  function withQuery(path: string, params: Record<string, string> = {}) {
    const q = new URLSearchParams(params);
    if (locale !== undefined) q.set('locale', locale);
    const s = q.toString();
    return s === '' ? path : `${path}?${s}`;
  }

  async function read<T>(
    path: string,
    opts: ContentCallOptions | undefined,
  ): Promise<T> {
    const token = preview;
    if (token === null) return get<T>(path, opts, {});
    try {
      return await get<T>(path, opts, { [PREVIEW_HEADER]: token });
    } catch (e) {
      // Only the token this read carried: a newer one is left alone.
      if (
        isContentError(e) &&
        e.code === CONTENT_PREVIEW_INVALID &&
        preview === token
      ) {
        changePreview(null, true);
      }
      throw e;
    }
  }

  /** A keyed read: content's `content_not_found` resolves `null`. */
  async function readOrNull<T>(
    name: string,
    route: string,
    key: string,
    opts: ContentCallOptions | undefined,
  ): Promise<T | null> {
    if (!nonEmpty(key)) {
      throw new TypeError(
        `${name}: ${name === 'post' ? 'slug' : 'key'} is required`,
      );
    }
    try {
      return await read<T>(
        withQuery(`/v1/content/${route}/${encodeURIComponent(key)}`),
        opts,
      );
    } catch (e) {
      if (isContentError(e) && e.code === CONTENT_NOT_FOUND) return null;
      throw e;
    }
  }

  return {
    baseUrl,

    layout(key, opts) {
      return readOrNull<Layout>('layout', 'layouts', key, opts);
    },

    async posts(params, opts) {
      const q: Record<string, string> = {};
      if (params?.tag !== undefined) q.tag = params.tag;
      if (params?.cursor !== undefined) q.cursor = params.cursor;
      if (params?.limit !== undefined) {
        const { limit } = params;
        if (
          !Number.isInteger(limit) ||
          limit < 1 ||
          limit > CONTENT_POSTS_MAX_LIMIT
        ) {
          throw new TypeError('posts: limit must be an integer from 1 to 50');
        }
        q.limit = String(limit);
      }
      return read<PostList>(withQuery('/v1/content/posts', q), opts);
    },

    post(slug, opts) {
      return readOrNull<Post>('post', 'posts', slug, opts);
    },

    page(key, opts) {
      return readOrNull<Page>('page', 'pages', key, opts);
    },

    async stories(opts) {
      const res = await read<{ items?: unknown }>(
        withQuery('/v1/content/stories'),
        opts,
      );
      if (!Array.isArray(res?.items)) {
        throw new ContentError(
          'invalid_response',
          200,
          0,
          'The stories answer has no items',
        );
      }
      return res.items as Story[];
    },

    bannerSlot(key, opts) {
      return readOrNull<BannerSlot>('bannerSlot', 'banner-slots', key, opts);
    },

    setPreviewToken(token) {
      if (token !== null && !nonEmpty(token)) {
        throw new TypeError(
          'setPreviewToken: token must be a non-empty string or null',
        );
      }
      changePreview(token, false);
    },

    previewToken() {
      return preview;
    },

    onPreviewChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
