import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CONTENT_NOT_FOUND,
  CONTENT_PREVIEW_INVALID,
  CONTENT_PREVIEW_UNAVAILABLE,
  ContentError,
  createContentClient,
  type ContentClient,
  type ContentPreviewChange,
  type Layout,
  type Post,
  type PostList,
  type Story,
} from '@konfiqo/client/content';
import {
  ContentProvider,
  useBannerSlot,
  useContentClient,
  useLayout,
  usePage,
  usePost,
  usePosts,
  usePreview,
  useStories,
} from './content';
import { deferred } from './test-utils';

afterEach(() => {
  vi.restoreAllMocks();
});

const TOKEN = 'p'.repeat(43);
const LAYOUT: Layout = { key: 'home', locale: 'tr', blocks: [] };
const DRAFT_LAYOUT: Layout = {
  key: 'home',
  locale: 'tr',
  blocks: [{ id: 'b1', type: 'external', name: 'hero', props: {} }],
};
const POSTS: PostList = { items: [], nextCursor: null };
const POST: Post = {
  id: 'p1',
  slug: 'mac-gunu',
  locale: 'tr',
  title: 'Maç günü',
  summary: '',
  coverImage: null,
  tags: [],
  publishedAt: '2026-12-01T00:00:00Z',
  body: [],
  metaDescription: null,
};
const STORY: Story = {
  id: 's1',
  title: 't',
  media: {
    url: 'https://gateway.konfiqo.com/v1/content/media/x',
    kind: 'image',
  },
  durationSeconds: 5,
  link: null,
  linkLabel: null,
  sponsor: null,
};

/** A client whose reads are vi.fn and whose preview token works for real. */
function fakeClient() {
  let token: string | null = null;
  const listeners = new Set<(c: ContentPreviewChange) => void>();
  const emit = (expired: boolean) => {
    for (const l of [...listeners]) l({ token, expired });
  };
  const client = {
    baseUrl: 'https://gateway.test',
    layout: vi.fn<ContentClient['layout']>(async () => LAYOUT),
    posts: vi.fn<ContentClient['posts']>(async () => POSTS),
    post: vi.fn<ContentClient['post']>(async () => POST),
    page: vi.fn<ContentClient['page']>(async () => null),
    stories: vi.fn<ContentClient['stories']>(async () => [STORY]),
    bannerSlot: vi.fn<ContentClient['bannerSlot']>(async () => null),
    previewToken: () => token,
    setPreviewToken: vi.fn((t: string | null) => {
      if (t === token) return;
      token = t;
      emit(false);
    }),
    onPreviewChange: (l: (c: ContentPreviewChange) => void) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    /** As the client does when the service refuses the token (403). */
    expire() {
      token = null;
      emit(true);
    },
  } satisfies ContentClient & { expire(): void };
  return client;
}

function wrapper(client: ContentClient) {
  return function Wrapper({ children }: { children?: ReactNode }) {
    return <ContentProvider client={client}>{children}</ContentProvider>;
  };
}

describe('ContentProvider', () => {
  it('useContentClient returns the provider client', () => {
    const client = fakeClient();
    const { result } = renderHook(() => useContentClient(), {
      wrapper: wrapper(client),
    });
    expect(result.current).toBe(client);
  });

  it('useContentClient throws outside a provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useContentClient())).toThrow(
      /ContentProvider/,
    );
  });
});

describe('read hooks', () => {
  it('loading, then ready with data', async () => {
    const client = fakeClient();
    const d = deferred<Layout | null>();
    client.layout.mockReturnValueOnce(d.promise);
    const { result } = renderHook(() => useLayout('home'), {
      wrapper: wrapper(client),
    });
    expect(result.current).toMatchObject({
      data: null,
      status: 'loading',
      error: null,
    });
    await act(async () => d.resolve(LAYOUT));
    expect(result.current).toMatchObject({
      data: LAYOUT,
      status: 'ready',
      error: null,
    });
    expect(client.layout).toHaveBeenCalledWith('home', {
      signal: expect.any(AbortSignal),
    });
  });

  it('a 404 (null) is ready with data null, not an error', async () => {
    const client = fakeClient();
    const { result } = renderHook(() => usePage('missing'), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('an error is status error with the ContentError', async () => {
    const client = fakeClient();
    const e = new ContentError('upstream_unavailable', 503, 110305001, 'm');
    client.stories.mockRejectedValueOnce(e);
    const { result } = renderHook(() => useStories(), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error).toBe(e);
    expect(result.current.data).toBeNull();
  });

  it('refresh reads again', async () => {
    const client = fakeClient();
    const { result } = renderHook(() => useStories(), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data).toEqual([STORY]);
    act(() => result.current.refresh());
    await waitFor(() => expect(client.stories).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.status).toBe('ready'));
  });

  it('every read hook calls its client method with its arguments', async () => {
    const client = fakeClient();
    const w = wrapper(client);
    renderHook(() => usePosts({ tag: 'mac', limit: 5 }), { wrapper: w });
    renderHook(() => usePost('mac-gunu'), { wrapper: w });
    renderHook(() => usePage('kvkk'), { wrapper: w });
    renderHook(() => useBannerSlot('top'), { wrapper: w });
    await waitFor(() => {
      expect(client.posts).toHaveBeenCalledWith(
        { tag: 'mac', limit: 5 },
        { signal: expect.any(AbortSignal) },
      );
      expect(client.post).toHaveBeenCalledWith('mac-gunu', expect.anything());
      expect(client.page).toHaveBeenCalledWith('kvkk', expect.anything());
      expect(client.bannerSlot).toHaveBeenCalledWith('top', expect.anything());
    });
  });

  it('usePosts with an equal options object does not read again', async () => {
    const client = fakeClient();
    const { result, rerender } = renderHook(() => usePosts({ tag: 'mac' }), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    rerender();
    rerender();
    expect(client.posts).toHaveBeenCalledTimes(1);
  });

  it('a new key clears the old data and aborts the old read', async () => {
    const client = fakeClient();
    const first = deferred<Post | null>();
    client.post.mockReturnValueOnce(first.promise);
    const { result, rerender } = renderHook(({ slug }) => usePost(slug), {
      wrapper: wrapper(client),
      initialProps: { slug: 'a' },
    });
    const firstSignal = client.post.mock.calls[0]![1]!.signal!;
    rerender({ slug: 'b' });
    expect(firstSignal.aborted).toBe(true);
    expect(result.current.data).toBeNull();
    await waitFor(() => expect(result.current.status).toBe('ready'));
    // The stale answer for 'a' never lands.
    await act(async () => first.resolve({ ...POST, slug: 'a' }));
    expect(result.current.data).toEqual(POST);
  });
});

describe('preview', () => {
  it('refetch on preview enter/exit', async () => {
    const client = fakeClient();
    client.layout.mockImplementation(async () =>
      client.previewToken() ? DRAFT_LAYOUT : LAYOUT,
    );
    const { result } = renderHook(
      () => ({
        layout: useLayout('home'),
        stories: useStories(),
        preview: usePreview(),
      }),
      { wrapper: wrapper(client) },
    );
    await waitFor(() => expect(result.current.layout.data).toEqual(LAYOUT));
    expect(result.current.preview).toMatchObject({
      active: false,
      token: null,
      expired: false,
    });
    expect(client.layout).toHaveBeenCalledTimes(1);
    expect(client.stories).toHaveBeenCalledTimes(1);

    act(() => result.current.preview.enter(TOKEN));
    expect(client.setPreviewToken).toHaveBeenLastCalledWith(TOKEN);
    expect(result.current.preview).toMatchObject({
      active: true,
      token: TOKEN,
    });
    await waitFor(() =>
      expect(result.current.layout.data).toEqual(DRAFT_LAYOUT),
    );
    expect(client.layout).toHaveBeenCalledTimes(2);
    expect(client.stories).toHaveBeenCalledTimes(2);

    act(() => result.current.preview.exit());
    expect(client.setPreviewToken).toHaveBeenLastCalledWith(null);
    expect(result.current.preview).toMatchObject({
      active: false,
      token: null,
    });
    await waitFor(() => expect(result.current.layout.data).toEqual(LAYOUT));
    expect(client.layout).toHaveBeenCalledTimes(3);
    expect(client.stories).toHaveBeenCalledTimes(3);
  });

  it('keeps the shown data while a preview change reloads it', async () => {
    const client = fakeClient();
    const { result } = renderHook(
      () => ({ layout: useLayout('home'), preview: usePreview() }),
      { wrapper: wrapper(client) },
    );
    await waitFor(() => expect(result.current.layout.status).toBe('ready'));
    const d = deferred<Layout | null>();
    client.layout.mockReturnValueOnce(d.promise);
    act(() => result.current.preview.enter(TOKEN));
    expect(result.current.layout).toMatchObject({
      data: LAYOUT,
      status: 'loading',
    });
    await act(async () => d.resolve(DRAFT_LAYOUT));
    expect(result.current.layout.data).toEqual(DRAFT_LAYOUT);
  });

  it('an expired token ends the preview, says so, and refetches', async () => {
    const client = fakeClient();
    client.setPreviewToken(TOKEN);
    const { result } = renderHook(
      () => ({ layout: useLayout('home'), preview: usePreview() }),
      { wrapper: wrapper(client) },
    );
    await waitFor(() => expect(result.current.layout.status).toBe('ready'));
    expect(result.current.preview).toMatchObject({
      active: true,
      token: TOKEN,
    });
    act(() => client.expire());
    expect(result.current.preview).toMatchObject({
      active: false,
      token: null,
      expired: true,
    });
    await waitFor(() => expect(client.layout).toHaveBeenCalledTimes(2));
    // Entering again clears `expired`.
    act(() => result.current.preview.enter(TOKEN));
    expect(result.current.preview.expired).toBe(false);
  });

  it('preview_invalid (403) ends the preview and refetches as public, without an error', async () => {
    const client = fakeClient();
    client.layout.mockImplementation(async () => {
      if (client.previewToken() === null) return LAYOUT;
      // As the real client does on 403 preview_invalid: clear, then reject.
      client.expire();
      throw new ContentError(
        'preview_invalid',
        403,
        CONTENT_PREVIEW_INVALID,
        'HTTP 403',
      );
    });
    client.setPreviewToken(TOKEN);
    const statuses: string[] = [];
    const { result } = renderHook(
      () => {
        const r = { layout: useLayout('home'), preview: usePreview() };
        statuses.push(r.layout.status);
        return r;
      },
      { wrapper: wrapper(client) },
    );
    await waitFor(() => expect(result.current.layout.data).toEqual(LAYOUT));
    expect(result.current.layout).toMatchObject({
      status: 'ready',
      error: null,
    });
    expect(result.current.preview).toMatchObject({
      active: false,
      token: null,
      expired: true,
    });
    expect(client.layout).toHaveBeenCalledTimes(2);
    expect(statuses).not.toContain('error');
  });

  it('preview_unavailable (502) is an error and keeps the preview', async () => {
    const client = fakeClient();
    const e = new ContentError(
      'preview_unavailable',
      502,
      CONTENT_PREVIEW_UNAVAILABLE,
      'HTTP 502',
    );
    client.layout.mockRejectedValue(e);
    client.setPreviewToken(TOKEN);
    const { result } = renderHook(
      () => ({ layout: useLayout('home'), preview: usePreview() }),
      { wrapper: wrapper(client) },
    );
    await waitFor(() => expect(result.current.layout.status).toBe('error'));
    expect(result.current.layout.error).toBe(e);
    expect(result.current.preview).toMatchObject({
      active: true,
      token: TOKEN,
    });
    expect(client.layout).toHaveBeenCalledTimes(1);
  });

  it('picks up a token set between render and subscription', async () => {
    const client = fakeClient();
    const { result } = renderHook(() => usePreview(), {
      wrapper: wrapper(client),
    });
    act(() => client.setPreviewToken(TOKEN));
    expect(result.current.token).toBe(TOKEN);
  });

  it('a 404 under preview stays ready with null and keeps the preview', async () => {
    const client = fakeClient();
    client.post.mockResolvedValue(null);
    client.setPreviewToken(TOKEN);
    const { result } = renderHook(
      () => ({ post: usePost('draft'), preview: usePreview() }),
      { wrapper: wrapper(client) },
    );
    await waitFor(() => expect(result.current.post.status).toBe('ready'));
    expect(result.current.post.data).toBeNull();
    expect(result.current.preview).toMatchObject({
      active: true,
      token: TOKEN,
    });
  });
});

describe('with the real client', () => {
  const CLIENT_ID = '0b7d3c2e-5f1a-4c8e-9d6b-2a1f3e4c5d6e';
  const answer = (body: unknown, status: number, cacheControl: string) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        'content-type': 'application/json',
        'cache-control': cacheControl,
      },
    });

  it('a stale preview link: 403 preview_invalid, then the public layout with expired', async () => {
    const sent: Array<Record<string, string>> = [];
    const fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = { ...(init?.headers as Record<string, string>) };
      sent.push(headers);
      if (headers['x-konfiqo-preview']) {
        return answer(
          { error: { code: CONTENT_PREVIEW_INVALID, key: 'preview_invalid' } },
          403,
          'no-store',
        );
      }
      return answer(LAYOUT, 200, 'private, max-age=30');
    });
    const client = createContentClient({
      clientId: CLIENT_ID,
      baseUrl: 'https://gateway.test',
      fetch: fetch as typeof globalThis.fetch,
    });
    client.setPreviewToken(TOKEN);
    const statuses: string[] = [];
    const { result } = renderHook(
      () => {
        const r = { layout: useLayout('home'), preview: usePreview() };
        statuses.push(r.layout.status);
        return r;
      },
      { wrapper: wrapper(client) },
    );
    await waitFor(() => expect(result.current.layout.data).toEqual(LAYOUT));
    expect(result.current.layout).toMatchObject({
      status: 'ready',
      error: null,
    });
    expect(result.current.preview).toMatchObject({
      active: false,
      token: null,
      expired: true,
    });
    expect(statuses).not.toContain('error');
    expect(sent).toHaveLength(2);
    expect(sent[0]!['x-konfiqo-preview']).toBe(TOKEN);
    expect(sent[1]!['x-konfiqo-preview']).toBeUndefined();
    expect(sent.every((h) => h['x-konfiqo-client'] === CLIENT_ID)).toBe(true);
  });

  it('content_not_found is ready with null', async () => {
    const client = createContentClient({
      clientId: CLIENT_ID,
      baseUrl: 'https://gateway.test',
      fetch: (async () =>
        answer(
          { error: { code: CONTENT_NOT_FOUND, key: 'content_not_found' } },
          404,
          'no-store',
        )) as typeof globalThis.fetch,
    });
    const { result } = renderHook(() => usePage('missing'), {
      wrapper: wrapper(client),
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data).toBeNull();
  });
});
