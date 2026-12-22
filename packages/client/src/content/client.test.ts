// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { IdentityError } from '../session/errors';
import type { Session } from '../session/session';
import { type Call, json, mockFetch } from '../session/test-helpers';
import {
  CONTENT_NOT_FOUND,
  CONTENT_PREVIEW_INVALID,
  CONTENT_PREVIEW_UNAVAILABLE,
  ContentError,
  createContentClient,
  isContentError,
  type ContentPreviewChange,
  type Layout,
  type PostList,
  type Story,
} from './index';

const BASE = 'https://gateway.konfiqo.com';
const CLIENT_ID = '0b7d3c2e-5f1a-4c8e-9d6b-2a1f3e4c5d6e';
const TOKEN = 'p'.repeat(43);

const LAYOUT: Layout = { key: 'home', locale: 'tr', blocks: [] };
const POSTS: PostList = { items: [], nextCursor: null };
const STORY: Story = {
  id: 's-1',
  title: 'Maç günü',
  media: {
    url: `${BASE}/v1/content/media/abc`,
    kind: 'image',
  },
  durationSeconds: 5,
  link: null,
  linkLabel: null,
  sponsor: null,
};

function fakeSession(signedIn: boolean) {
  const refresh = vi.fn(async () => {});
  const authorize = vi.fn(async () =>
    signedIn ? { authorization: 'DPoP t', dpop: 'proof' } : {},
  );
  const session = {
    issuer: 'https://id.acme.example',
    clientId: 'app',
    authorize,
    refresh,
    signedIn: async () => signedIn,
  } as unknown as Session;
  return { session, refresh, authorize };
}

/** A public answer: cacheable, with an ETag. */
const publicJson = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'private, max-age=30',
      etag: '"abc"',
    },
  });

/** A preview answer: read live, never stored. */
const previewJson = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
  });

const err = (code: number, key: string, status: number) =>
  json({ error: { code, key } }, status);

function setup(
  handler: (call: Call) => Response | Promise<Response>,
  opts: {
    signedIn?: boolean;
    noSession?: boolean;
    locale?: 'tr' | 'en';
    baseUrl?: string;
  } = {},
) {
  const { fetch, calls } = mockFetch(handler);
  const { session, refresh, authorize } = fakeSession(opts.signedIn ?? false);
  const content = createContentClient({
    clientId: CLIENT_ID,
    session: opts.noSession ? undefined : session,
    fetch,
    locale: opts.locale,
    baseUrl: opts.baseUrl,
  });
  return { content, calls, refresh, authorize };
}

describe('createContentClient()', () => {
  it('invalid_client_id_throws', () => {
    for (const clientId of ['', 'app', '0b7d3c2e', undefined, 42]) {
      expect(() =>
        createContentClient({ clientId: clientId as unknown as string }),
      ).toThrow(TypeError);
    }
  });

  it('refuses a locale other than tr or en, and a bad timeout', () => {
    expect(() =>
      createContentClient({
        clientId: CLIENT_ID,
        locale: 'de' as unknown as 'tr',
      }),
    ).toThrow(TypeError);
    expect(() =>
      createContentClient({ clientId: CLIENT_ID, timeoutMs: 0 }),
    ).toThrow(TypeError);
  });

  it('strips trailing slashes from baseUrl', async () => {
    const { content, calls } = setup(() => publicJson(LAYOUT), {
      baseUrl: 'https://gw.test//',
    });
    expect(content.baseUrl).toBe('https://gw.test');
    await content.layout('home');
    expect(calls[0]!.url).toBe('https://gw.test/v1/content/layouts/home');
  });
});

describe('headers', () => {
  it('guest_sends_client_header_only', async () => {
    const { content, calls, authorize } = setup(() => publicJson(LAYOUT));
    await content.layout('home');
    expect(authorize).toHaveBeenCalledTimes(1);
    expect(calls[0]!.headers['x-konfiqo-client']).toBe(CLIENT_ID);
    expect(calls[0]!.headers.authorization).toBeUndefined();
    expect(calls[0]!.headers.dpop).toBeUndefined();
    expect(calls[0]!.headers['x-konfiqo-preview']).toBeUndefined();
  });

  it('without a session sends the client header only', async () => {
    const { content, calls } = setup(() => publicJson(LAYOUT), {
      noSession: true,
    });
    await content.layout('home');
    expect(calls[0]!.headers['x-konfiqo-client']).toBe(CLIENT_ID);
    expect(calls[0]!.headers.authorization).toBeUndefined();
  });

  it('signed_in_sends_dpop', async () => {
    const { content, calls, authorize } = setup(() => publicJson(LAYOUT), {
      signedIn: true,
    });
    await content.layout('home');
    expect(calls[0]!.headers.authorization).toBe('DPoP t');
    expect(calls[0]!.headers.dpop).toBe('proof');
    expect(calls[0]!.headers['x-konfiqo-client']).toBe(CLIENT_ID);
    expect(authorize).toHaveBeenCalledWith({
      method: 'GET',
      url: `${BASE}/v1/content/layouts/home`,
    });
  });

  it('signed in, a DPoP 401 refreshes once and retries', async () => {
    let n = 0;
    const { content, calls, refresh } = setup(
      () =>
        n++ === 0
          ? new Response(
              JSON.stringify({
                error: { code: 110102001, key: 'invalid_token' },
              }),
              {
                status: 401,
                headers: { 'www-authenticate': 'DPoP error="invalid_token"' },
              },
            )
          : publicJson(LAYOUT),
      { signedIn: true },
    );
    expect(await content.layout('home')).toEqual(LAYOUT);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(2);
  });

  it('session_expired_falls_back_to_guest', async () => {
    const { session, authorize, refresh } = fakeSession(true);
    const expired = new IdentityError('session_expired', 0, 'refresh refused');
    authorize.mockRejectedValue(expired);
    const { fetch, calls } = mockFetch(() => publicJson(LAYOUT));
    const content = createContentClient({
      clientId: CLIENT_ID,
      session,
      fetch,
    });
    expect(await content.layout('home')).toEqual(LAYOUT);
    // One request, sent as a guest: client header only.
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers['x-konfiqo-client']).toBe(CLIENT_ID);
    expect(calls[0]!.headers.authorization).toBeUndefined();
    expect(calls[0]!.headers.dpop).toBeUndefined();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('a refresh refused after a 401 also falls back to guest, keeping the preview header', async () => {
    const { session, refresh } = fakeSession(true);
    refresh.mockRejectedValue(
      new IdentityError('session_expired', 400, 'refresh refused'),
    );
    const { fetch, calls } = mockFetch((c) =>
      c.headers.authorization
        ? new Response('', {
            status: 401,
            headers: { 'www-authenticate': 'DPoP error="invalid_token"' },
          })
        : previewJson(LAYOUT),
    );
    const content = createContentClient({
      clientId: CLIENT_ID,
      session,
      fetch,
    });
    content.setPreviewToken(TOKEN);
    expect(await content.layout('home')).toEqual(LAYOUT);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.headers.authorization).toBeUndefined();
    expect(calls[1]!.headers['x-konfiqo-client']).toBe(CLIENT_ID);
    expect(calls[1]!.headers['x-konfiqo-preview']).toBe(TOKEN);
  });

  it('another identity failure is not retried as a guest', async () => {
    const { session, authorize } = fakeSession(true);
    const offline = new IdentityError('network_error', 0, 'offline');
    authorize.mockRejectedValue(offline);
    const { fetch, calls } = mockFetch(() => publicJson(LAYOUT));
    const content = createContentClient({
      clientId: CLIENT_ID,
      session,
      fetch,
    });
    await expect(content.layout('home')).rejects.toBe(offline);
    expect(calls).toHaveLength(0);
  });

  it('preview_token_header_sent_when_set', async () => {
    const { content, calls } = setup(() => previewJson(LAYOUT));
    content.setPreviewToken(TOKEN);
    expect(content.previewToken()).toBe(TOKEN);
    await content.layout('home');
    expect(calls[0]!.headers['x-konfiqo-preview']).toBe(TOKEN);

    content.setPreviewToken(null);
    expect(content.previewToken()).toBeNull();
    await content.layout('home');
    expect(calls[1]!.headers['x-konfiqo-preview']).toBeUndefined();
  });

  it('setPreviewToken refuses anything but a non-empty string or null', () => {
    const { content } = setup(() => publicJson(LAYOUT));
    for (const bad of ['', undefined, 42]) {
      expect(() => content.setPreviewToken(bad as unknown as string)).toThrow(
        TypeError,
      );
    }
    expect(content.previewToken()).toBeNull();
  });
});

describe('routes', () => {
  it('sends ?locale= when the client has one, and encodes keys', async () => {
    const { content, calls } = setup(
      (c) =>
        c.url.includes('/stories') ? publicJson({ items: [] }) : publicJson({}),
      {
        locale: 'en',
      },
    );
    await content.layout('home page');
    await content.post('a/b');
    await content.page('kvkk');
    await content.bannerSlot('top');
    await content.stories();
    expect(calls.map((c) => c.url)).toEqual([
      `${BASE}/v1/content/layouts/home%20page?locale=en`,
      `${BASE}/v1/content/posts/a%2Fb?locale=en`,
      `${BASE}/v1/content/pages/kvkk?locale=en`,
      `${BASE}/v1/content/banner-slots/top?locale=en`,
      `${BASE}/v1/content/stories?locale=en`,
    ]);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('posts() sends tag, cursor and limit; none without params', async () => {
    const { content, calls } = setup(() => publicJson(POSTS));
    expect(await content.posts()).toEqual(POSTS);
    await content.posts({ tag: 'mac', cursor: 'c1', limit: 10 });
    expect(calls[0]!.url).toBe(`${BASE}/v1/content/posts`);
    expect(calls[1]!.url).toBe(
      `${BASE}/v1/content/posts?tag=mac&cursor=c1&limit=10`,
    );
  });

  it('posts() refuses a limit outside 1-50 before any fetch', async () => {
    const { content, calls } = setup(() => publicJson(POSTS));
    for (const limit of [0, 51, 1.5]) {
      await expect(content.posts({ limit })).rejects.toBeInstanceOf(TypeError);
    }
    expect(calls).toHaveLength(0);
  });

  it('refuses an empty key or slug before any fetch', async () => {
    const { content, calls } = setup(() => publicJson(LAYOUT));
    await expect(content.layout('')).rejects.toBeInstanceOf(TypeError);
    await expect(content.post(' ')).rejects.toBeInstanceOf(TypeError);
    await expect(content.page('')).rejects.toBeInstanceOf(TypeError);
    await expect(content.bannerSlot('')).rejects.toBeInstanceOf(TypeError);
    expect(calls).toHaveLength(0);
  });

  it('stories() unwraps the items envelope', async () => {
    const { content } = setup(() => publicJson({ items: [STORY] }));
    expect(await content.stories()).toEqual([STORY]);
  });

  it('stories() without an items array is invalid_response', async () => {
    const { content } = setup(() => publicJson([STORY]));
    await expect(content.stories()).rejects.toMatchObject({
      name: 'ContentError',
      key: 'invalid_response',
      code: 210105002,
    });
  });

  it('passes media URLs through untouched', async () => {
    const { content } = setup(() => publicJson({ items: [STORY] }));
    const [story] = await content.stories();
    expect(story!.media.url).toBe(`${BASE}/v1/content/media/abc`);
  });
});

describe('errors', () => {
  it('404_is_null', async () => {
    const { content } = setup(() =>
      err(CONTENT_NOT_FOUND, 'content_not_found', 404),
    );
    expect(await content.layout('nope')).toBeNull();
    expect(await content.post('nope')).toBeNull();
    expect(await content.page('nope')).toBeNull();
    expect(await content.bannerSlot('nope')).toBeNull();
  });

  it('a route not_found or a bodiless 404 rejects, not null', async () => {
    const routeMissing = setup(() => err(240903001, 'not_found', 404));
    await expect(routeMissing.content.layout('home')).rejects.toMatchObject({
      name: 'ContentError',
      key: 'not_found',
      code: 240903001,
      status: 404,
    });
    await expect(routeMissing.content.post('x')).rejects.toMatchObject({
      key: 'not_found',
    });
    const bare = setup(() => new Response('', { status: 404 }));
    await expect(bare.content.page('kvkk')).rejects.toMatchObject({
      key: 'http_error',
      status: 404,
    });
  });

  it('a coded error rejects with ContentError carrying the numeric code', async () => {
    const { content } = setup(() => err(240101001, 'invalid_query', 400));
    const e = await content.posts({ tag: 'x' }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ContentError);
    expect(isContentError(e)).toBe(true);
    expect(e).toMatchObject({
      key: 'invalid_query',
      code: 240101001,
      status: 400,
    });
  });

  it('a gateway outage is the gateway code', async () => {
    const { content } = setup(() =>
      err(110305001, 'upstream_unavailable', 503),
    );
    await expect(content.layout('home')).rejects.toMatchObject({
      key: 'upstream_unavailable',
      code: 110305001,
      status: 503,
    });
  });

  it('a bodiless error is http_error with the SDK code', async () => {
    const { content } = setup(() => new Response('', { status: 500 }));
    await expect(content.layout('home')).rejects.toMatchObject({
      key: 'http_error',
      code: 210105003,
      status: 500,
    });
  });

  it('a network failure is network_error', async () => {
    const { content } = setup(() => {
      throw new Error('offline');
    });
    await expect(content.stories()).rejects.toMatchObject({
      key: 'network_error',
      code: 210105001,
      status: 0,
    });
  });

  it('an aborted call rejects aborted without a fetch', async () => {
    const { content, calls } = setup(() => publicJson(LAYOUT));
    const ac = new AbortController();
    ac.abort();
    await expect(
      content.layout('home', { signal: ac.signal }),
    ).rejects.toMatchObject({ key: 'aborted', code: 210101003 });
    expect(calls).toHaveLength(0);
  });
});

describe('preview', () => {
  it('notifies listeners when the token changes, not when it stays', () => {
    const { content } = setup(() => publicJson(LAYOUT));
    const seen: ContentPreviewChange[] = [];
    const off = content.onPreviewChange((c) => seen.push(c));
    content.setPreviewToken(TOKEN);
    content.setPreviewToken(TOKEN);
    content.setPreviewToken(null);
    off();
    content.setPreviewToken(TOKEN);
    expect(seen).toEqual([
      { token: TOKEN, expired: false },
      { token: null, expired: false },
    ]);
  });

  it('preview_invalid (403) ends the preview (expired) and rejects', async () => {
    let n = 0;
    const { content, calls } = setup(() =>
      n++ === 0
        ? err(CONTENT_PREVIEW_INVALID, 'preview_invalid', 403)
        : publicJson(LAYOUT),
    );
    content.setPreviewToken(TOKEN);
    const seen: ContentPreviewChange[] = [];
    content.onPreviewChange((c) => seen.push(c));
    await expect(content.layout('home')).rejects.toMatchObject({
      name: 'ContentError',
      key: 'preview_invalid',
      code: 240302001,
      status: 403,
    });
    expect(content.previewToken()).toBeNull();
    expect(seen).toEqual([{ token: null, expired: true }]);
    // The next read is public.
    expect(await content.layout('home')).toEqual(LAYOUT);
    expect(calls[1]!.headers['x-konfiqo-preview']).toBeUndefined();
  });

  it('preview_unavailable (502) rejects with its code and keeps the token', async () => {
    const { content } = setup(() =>
      err(CONTENT_PREVIEW_UNAVAILABLE, 'preview_unavailable', 502),
    );
    content.setPreviewToken(TOKEN);
    const listener = vi.fn();
    content.onPreviewChange(listener);
    const e = await content.layout('home').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ContentError);
    expect(e).toMatchObject({
      key: 'preview_unavailable',
      code: 240305001,
      status: 502,
    });
    expect(content.previewToken()).toBe(TOKEN);
    expect(listener).not.toHaveBeenCalled();
  });

  it('a public-looking answer no longer ends the preview', async () => {
    const { content } = setup(() => publicJson(LAYOUT));
    content.setPreviewToken(TOKEN);
    expect(await content.layout('home')).toEqual(LAYOUT);
    expect(content.previewToken()).toBe(TOKEN);
  });

  it('an error under preview does not end it', async () => {
    const { content } = setup(() =>
      err(CONTENT_NOT_FOUND, 'content_not_found', 404),
    );
    content.setPreviewToken(TOKEN);
    expect(await content.post('draft')).toBeNull();
    expect(content.previewToken()).toBe(TOKEN);
  });

  it('a stale answer for an old token does not clear a newer one', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { content } = setup(async () => {
      await gate;
      return err(CONTENT_PREVIEW_INVALID, 'preview_invalid', 403);
    });
    content.setPreviewToken(TOKEN);
    const pending = content.layout('home');
    content.setPreviewToken('q'.repeat(43));
    release();
    await expect(pending).rejects.toMatchObject({ key: 'preview_invalid' });
    expect(content.previewToken()).toBe('q'.repeat(43));
  });
});
