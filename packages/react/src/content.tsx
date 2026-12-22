'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  CONTENT_PREVIEW_INVALID,
  isContentError,
  type BannerSlot,
  type ContentClient,
  type ContentPostsParams,
  type Layout,
  type Page,
  type Post,
  type PostList,
  type Story,
} from '@konfiqo/client/content';

/** Props of {@link ContentProvider}. */
export interface ContentProviderProps {
  /** The content client (`createContentClient({ clientId, session })`). */
  client: ContentClient;
  /** The app. */
  children?: ReactNode;
}

interface ContentContextValue {
  client: ContentClient;
  /** The client's preview token. */
  token: string | null;
  /** The last preview ended because the service refused its token. */
  expired: boolean;
}

const ContentContext = createContext<ContentContextValue | null>(null);

/** `useLayoutEffect` where there is a DOM or React Native, else `useEffect` (SSR). */
const useSubscribeEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * Makes a content client available to the content hooks and follows its
 * preview token: every read hook below reads again when the token changes
 * (`usePreview().enter` / `exit`, or the client ending an expired preview).
 */
export function ContentProvider({ client, children }: ContentProviderProps) {
  const subscribe = useCallback(
    (onChange: () => void) => client.onPreviewChange(() => onChange()),
    [client],
  );
  const snapshot = useCallback(() => client.previewToken(), [client]);
  const token = useSyncExternalStore(subscribe, snapshot, snapshot);
  const [ended, setEnded] = useState(false);
  // Subscribed in the layout phase, before the read hooks below start their
  // reads in their effects, so an expiry seen by the first read is not missed.
  useSubscribeEffect(
    () => client.onPreviewChange((change) => setEnded(change.expired)),
    [client],
  );
  // A token set since the preview ended means it is no longer "expired".
  const expired = ended && token === null;
  const value = useMemo(
    () => ({ client, token, expired }),
    [client, token, expired],
  );
  return (
    <ContentContext.Provider value={value}>{children}</ContentContext.Provider>
  );
}

function useContentContext(hook: string): ContentContextValue {
  const ctx = useContext(ContentContext);
  if (!ctx) throw new Error(`${hook} must be used inside a ContentProvider`);
  return ctx;
}

/**
 * The provider's {@link ContentClient}.
 *
 * @throws Error outside a `ContentProvider`.
 */
export function useContentClient(): ContentClient {
  return useContentContext('useContentClient').client;
}

/** What every content read hook returns. */
export interface UseContentResult<T> {
  /**
   * The answer; `null` while the first read is loading, and when there is
   * nothing with this key (a 404 is not an error). While a refresh or a
   * preview change reads again, the last answer stays.
   */
  data: T | null;
  /** `loading` while a read is in flight, else `ready` or `error`. */
  status: 'loading' | 'ready' | 'error';
  /** The last read's error (a `ContentError` from the client), or `null`. */
  error: Error | null;
  /** Reads again. */
  refresh(): void;
}

interface ReadState<T> {
  args: string;
  data: T | null;
  status: UseContentResult<T>['status'];
  error: Error | null;
}

function toError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e));
}

/**
 * Reads `read` when `args` (the call's arguments, as a string), the client
 * or the preview token change, and on `refresh`. Each read has its own
 * AbortSignal, aborted when it is superseded or the component unmounts, so a
 * stale answer never replaces a newer one. Other arguments drop the shown
 * data; a preview change or refresh keeps it while reading. A read refused
 * with `preview_invalid` sets no error: the client ended the preview, and the
 * token change reads again as public.
 */
function useContentRead<T>(
  hook: string,
  args: string,
  read: (client: ContentClient, signal: AbortSignal) => Promise<T>,
): UseContentResult<T> {
  const { client, token } = useContentContext(hook);
  const [state, setState] = useState<ReadState<T>>({
    args,
    data: null,
    status: 'loading',
    error: null,
  });
  const [nonce, setNonce] = useState(0);
  const readRef = useRef(read);
  useEffect(() => {
    readRef.current = read;
  });

  useEffect(() => {
    const controller = new AbortController();
    setState((s) =>
      s.args === args
        ? { ...s, status: 'loading', error: null }
        : { args, data: null, status: 'loading', error: null },
    );
    readRef.current(client, controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        setState({ args, data, status: 'ready', error: null });
      },
      (e: unknown) => {
        if (controller.signal.aborted) return;
        // The client has cleared the refused token: the token change reads
        // again (as public), so this is not shown as an error.
        if (isContentError(e) && e.code === CONTENT_PREVIEW_INVALID) return;
        setState((s) => ({
          args,
          data: s.args === args ? s.data : null,
          status: 'error',
          error: toError(e),
        }));
      },
    );
    return () => controller.abort();
  }, [client, args, token, nonce]);

  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  // Until the effect runs for new arguments, do not show the old ones' data.
  if (state.args !== args) {
    return { data: null, status: 'loading', error: null, refresh };
  }
  return {
    data: state.data,
    status: state.status,
    error: state.error,
    refresh,
  };
}

/** A screen layout by key (`client.layout(key)`); `data` is `null` for none. */
export function useLayout(key: string): UseContentResult<Layout | null> {
  return useContentRead('useLayout', key, (client, signal) =>
    client.layout(key, { signal }),
  );
}

/**
 * One page of posts (`client.posts(opts)`). The options are compared by
 * value, so an inline object does not read again on every render.
 */
export function usePosts(
  opts: ContentPostsParams = {},
): UseContentResult<PostList> {
  const { tag, cursor, limit } = opts;
  const args = JSON.stringify([tag ?? null, cursor ?? null, limit ?? null]);
  return useContentRead('usePosts', args, (client, signal) => {
    const params: ContentPostsParams = {};
    if (tag !== undefined) params.tag = tag;
    if (cursor !== undefined) params.cursor = cursor;
    if (limit !== undefined) params.limit = limit;
    return client.posts(params, { signal });
  });
}

/** One post by slug (`client.post(slug)`); `data` is `null` for none. */
export function usePost(slug: string): UseContentResult<Post | null> {
  return useContentRead('usePost', slug, (client, signal) =>
    client.post(slug, { signal }),
  );
}

/** One page by key (`client.page(key)`); `data` is `null` for none. */
export function usePage(key: string): UseContentResult<Page | null> {
  return useContentRead('usePage', key, (client, signal) =>
    client.page(key, { signal }),
  );
}

/** The live stories (`client.stories()`). */
export function useStories(): UseContentResult<Story[]> {
  return useContentRead('useStories', '', (client, signal) =>
    client.stories({ signal }),
  );
}

/** One banner slot by key (`client.bannerSlot(key)`); `data` is `null` for none. */
export function useBannerSlot(
  key: string,
): UseContentResult<BannerSlot | null> {
  return useContentRead('useBannerSlot', key, (client, signal) =>
    client.bannerSlot(key, { signal }),
  );
}

/** What {@link usePreview} returns. */
export interface UsePreviewResult {
  /** A preview token is in use. */
  active: boolean;
  /** The preview token, or `null`. */
  token: string | null;
  /**
   * The last preview ended because the service refused its token
   * (`preview_invalid`: it expired or was revoked), not through `exit()`.
   * Reset by `enter`.
   */
  expired: boolean;
  /**
   * Starts a preview with the token of a preview link; every content hook
   * reads again with it.
   *
   * @throws TypeError when `token` is not a non-empty string
   */
  enter(token: string): void;
  /** Ends the preview; every content hook reads again without it. */
  exit(): void;
}

/** The preview state of the provider's client, and how to change it. */
export function usePreview(): UsePreviewResult {
  const { client, token, expired } = useContentContext('usePreview');
  const enter = useCallback(
    (t: string) => {
      if (typeof t !== 'string' || t.trim() === '') {
        throw new TypeError('enter: token must be a non-empty string');
      }
      client.setPreviewToken(t);
    },
    [client],
  );
  const exit = useCallback(() => client.setPreviewToken(null), [client]);
  return { active: token !== null, token, expired, enter, exit };
}
