import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  NOTIFICATIONS_DEVICE_UNKNOWN,
  NOTIFICATIONS_INBOX_PAGE_SIZE,
  NotificationsError,
  type NotificationsClient,
  type NotificationsConsents,
  type NotificationsInboxItem,
} from '@konfiqo/client/notifications';
import { IdentityError } from '@konfiqo/client';
import {
  NotificationsProvider,
  useInbox,
  useMessageConsents,
  useNotificationsClient,
  useTopics,
  useUnreadCount,
} from './notifications';
import { SessionProvider, useSession } from './use-session';
import { deferred } from './test-utils';

const item = (n: number, read = false): NotificationsInboxItem => ({
  id: `i-${n}`,
  kind: 'topic',
  topic: 'news',
  title: `t${n}`,
  body: 'b',
  link: null,
  at: new Date(Date.UTC(2026, 11, 1, 0, 0, 0) - n * 60_000).toISOString(),
  read,
});

const CONSENTS: NotificationsConsents = {
  email: false,
  sms: false,
  whatsapp: false,
  push: true,
  textVersion: 'v1',
};

function fakeClient() {
  return {
    baseUrl: 'https://gateway.test',
    register: vi.fn(),
    refresh: vi.fn(),
    topics: vi.fn(),
    setTopics: vi.fn(),
    inbox: vi.fn(),
    markRead: vi.fn(),
    consents: vi.fn(),
    setConsents: vi.fn(),
  } satisfies NotificationsClient;
}

const deviceUnknown = () =>
  new NotificationsError(
    'device_unknown',
    404,
    NOTIFICATIONS_DEVICE_UNKNOWN,
    'HTTP 404',
  );

function plain(client: NotificationsClient) {
  return function Wrapper({ children }: { children?: ReactNode }) {
    return (
      <NotificationsProvider client={client}>{children}</NotificationsProvider>
    );
  };
}

type Who = { sub: string; cid: string } | null;

function sessionWrapper(client: NotificationsClient, initial: Who) {
  const adapter = {
    current: initial,
    whoami: async () => adapter.current,
    signOut: async () => {},
  };
  function Wrapper({ children }: { children?: ReactNode }) {
    return (
      <SessionProvider adapter={adapter}>
        <NotificationsProvider client={client}>
          {children}
        </NotificationsProvider>
      </SessionProvider>
    );
  }
  return { Wrapper, adapter };
}

describe('NotificationsProvider', () => {
  it('useNotificationsClient returns the provided client', () => {
    const client = fakeClient();
    const { result } = renderHook(() => useNotificationsClient(), {
      wrapper: plain(client),
    });
    expect(result.current).toBe(client);
  });

  it('useNotificationsClient throws outside a provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useNotificationsClient())).toThrow(
      /NotificationsProvider/,
    );
  });
});

describe('useInbox', () => {
  it('loads the first page; a short page has no more', async () => {
    const client = fakeClient();
    client.inbox.mockResolvedValue({ items: [item(1), item(2)] });
    const { result } = renderHook(() => useInbox(), {
      wrapper: plain(client),
    });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.items.map((i) => i.id)).toEqual(['i-1', 'i-2']);
    expect(result.current.hasMore).toBe(false);
    expect(client.inbox).toHaveBeenCalledWith({});
  });

  it('loadMore asks for items before the last item and appends them', async () => {
    const client = fakeClient();
    const full = Array.from({ length: NOTIFICATIONS_INBOX_PAGE_SIZE }, (_, i) =>
      item(i),
    );
    client.inbox
      .mockResolvedValueOnce({ items: full })
      .mockResolvedValueOnce({ items: [item(100)] });
    const { result } = renderHook(() => useInbox(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(() => result.current.loadMore());
    expect(client.inbox).toHaveBeenLastCalledWith({
      before: full[full.length - 1]!.at,
    });
    expect(result.current.items).toHaveLength(
      NOTIFICATIONS_INBOX_PAGE_SIZE + 1,
    );
    expect(result.current.hasMore).toBe(false);
    await act(() => result.current.loadMore());
    expect(client.inbox).toHaveBeenCalledTimes(2);
  });

  it('two loadMore calls in a row make one request', async () => {
    const client = fakeClient();
    const full = Array.from({ length: NOTIFICATIONS_INBOX_PAGE_SIZE }, (_, i) =>
      item(i),
    );
    const next = deferred<{ items: NotificationsInboxItem[] }>();
    client.inbox
      .mockResolvedValueOnce({ items: full })
      .mockReturnValueOnce(next.promise);
    const { result } = renderHook(() => useInbox(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    act(() => {
      void result.current.loadMore();
      void result.current.loadMore();
    });
    await act(async () => next.resolve({ items: [] }));
    expect(client.inbox).toHaveBeenCalledTimes(2);
  });

  it('device_unknown is unregistered without an error', async () => {
    const client = fakeClient();
    client.inbox.mockRejectedValue(deviceUnknown());
    const { result } = renderHook(() => useInbox(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('unregistered'));
    expect(result.current.error).toBeNull();
    expect(result.current.items).toEqual([]);
  });

  it('another error keeps the items and sets error', async () => {
    const client = fakeClient();
    client.inbox
      .mockResolvedValueOnce({ items: [item(1)] })
      .mockRejectedValueOnce(
        new NotificationsError('http_error', 502, 0, 'HTTP 502'),
      );
    const { result } = renderHook(() => useInbox(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(() => result.current.refresh());
    expect(result.current.items).toHaveLength(1);
    expect(result.current.error).toMatchObject({ status: 502 });
    expect(result.current.status).toBe('ready');
  });

  it('markRead marks the item read', async () => {
    const client = fakeClient();
    client.inbox.mockResolvedValue({ items: [item(1), item(2)] });
    client.markRead.mockResolvedValue(undefined);
    const { result } = renderHook(() => useInbox(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(() => result.current.markRead('i-2'));
    expect(client.markRead).toHaveBeenCalledWith('i-2');
    expect(result.current.items.map((i) => i.read)).toEqual([false, true]);
  });

  it('reads for guests under a signed-out SessionProvider', async () => {
    const client = fakeClient();
    client.inbox.mockResolvedValue({ items: [item(1)] });
    const { Wrapper } = sessionWrapper(client, null);
    const { result } = renderHook(() => useInbox(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.items).toHaveLength(1);
  });

  it('a cid change clears the items and reads again', async () => {
    const client = fakeClient();
    client.inbox.mockResolvedValueOnce({ items: [item(1)] });
    const { Wrapper, adapter } = sessionWrapper(client, {
      sub: 's1',
      cid: 'c1',
    });
    const { result } = renderHook(
      () => ({ ...useInbox(), session: useSession() }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    const second = deferred<{ items: NotificationsInboxItem[] }>();
    client.inbox.mockReturnValueOnce(second.promise);
    adapter.current = null;
    await act(() => result.current.session.refresh());
    expect(result.current.items).toEqual([]);
    expect(result.current.status).toBe('loading');
    await act(async () => second.resolve({ items: [item(2)] }));
    expect(result.current.items.map((i) => i.id)).toEqual(['i-2']);
  });
});

describe('useUnreadCount', () => {
  const page = (
    unread: number | null,
    items: NotificationsInboxItem[] = [],
  ) => ({
    items,
    unread,
  });

  it('is null until the first read answers; several counters read once', async () => {
    const client = fakeClient();
    client.inbox.mockResolvedValue(page(3));
    const { result } = renderHook(
      () => [useUnreadCount(), useUnreadCount()] as const,
      { wrapper: plain(client) },
    );
    expect(result.current[0].count).toBeNull();
    await waitFor(() => expect(result.current[0].count).toBe(3));
    expect(result.current[1].count).toBe(3);
    expect(client.inbox).toHaveBeenCalledTimes(1);
  });

  it('takes the total of a page the inbox reads', async () => {
    const client = fakeClient();
    client.inbox.mockResolvedValue(page(1));
    const { result } = renderHook(
      () => ({ unread: useUnreadCount(), inbox: useInbox() }),
      { wrapper: plain(client) },
    );
    await waitFor(() => expect(result.current.unread.count).toBe(1));
    client.inbox.mockResolvedValue(page(6));
    await act(() => result.current.inbox.refresh());
    expect(result.current.unread.count).toBe(6);
    // A service that does not send it leaves the count.
    client.inbox.mockResolvedValue(page(null));
    await act(() => result.current.inbox.refresh());
    expect(result.current.unread.count).toBe(6);
  });

  it('marking an unread item read lowers the count once, a read one not', async () => {
    const client = fakeClient();
    client.markRead.mockResolvedValue(undefined);
    client.inbox.mockResolvedValue(page(2, [item(1), item(2), item(3, true)]));
    const { result } = renderHook(
      () => ({ unread: useUnreadCount(), inbox: useInbox() }),
      { wrapper: plain(client) },
    );
    await waitFor(() => expect(result.current.inbox.status).toBe('ready'));
    await waitFor(() => expect(result.current.unread.count).toBe(2));
    await act(() => result.current.inbox.markRead('i-1'));
    expect(result.current.unread.count).toBe(1);
    await act(() => result.current.inbox.markRead('i-1'));
    await act(() => result.current.inbox.markRead('i-3'));
    expect(result.current.unread.count).toBe(1);
  });

  it('the newest read wins over one that answers late', async () => {
    const client = fakeClient();
    const slow = deferred<ReturnType<typeof page>>();
    client.inbox.mockReturnValueOnce(slow.promise).mockResolvedValue(page(5));
    const { result } = renderHook(() => useUnreadCount(), {
      wrapper: plain(client),
    });
    await act(() => result.current.refresh());
    expect(result.current.count).toBe(5);
    await act(async () => slow.resolve(page(9)));
    expect(result.current.count).toBe(5);
  });

  it('an inbox page asked for before a newer read does not win', async () => {
    const client = fakeClient();
    client.inbox.mockResolvedValue(page(0));
    const { result } = renderHook(
      () => ({ unread: useUnreadCount(), inbox: useInbox() }),
      { wrapper: plain(client) },
    );
    await waitFor(() => expect(result.current.unread.count).toBe(0));
    const slow = deferred<ReturnType<typeof page>>();
    client.inbox.mockReturnValueOnce(slow.promise).mockResolvedValue(page(1));
    await act(async () => void result.current.inbox.refresh());
    await act(() => result.current.unread.refresh());
    await act(async () => slow.resolve(page(0)));
    expect(result.current.unread.count).toBe(1);
  });

  it('an inbox page asked for earlier does not hold up a newer read', async () => {
    const client = fakeClient();
    client.inbox.mockResolvedValue(page(0));
    const { result } = renderHook(
      () => ({ unread: useUnreadCount(), inbox: useInbox() }),
      { wrapper: plain(client) },
    );
    await waitFor(() => expect(result.current.unread.count).toBe(0));
    const older = deferred<ReturnType<typeof page>>();
    const newer = deferred<ReturnType<typeof page>>();
    client.inbox
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);
    await act(async () => void result.current.inbox.refresh());
    await act(async () => void result.current.unread.refresh());
    await act(async () => older.resolve(page(0)));
    await act(async () => newer.resolve(page(1)));
    expect(result.current.unread.count).toBe(1);
  });

  it('an inbox page asked for before an item was read does not bring it back', async () => {
    const client = fakeClient();
    client.markRead.mockResolvedValue(undefined);
    client.inbox.mockResolvedValue(page(1, [item(1)]));
    const { result } = renderHook(
      () => ({ unread: useUnreadCount(), inbox: useInbox() }),
      { wrapper: plain(client) },
    );
    await waitFor(() => expect(result.current.unread.count).toBe(1));
    await waitFor(() => expect(result.current.inbox.status).toBe('ready'));
    const slow = deferred<ReturnType<typeof page>>();
    client.inbox.mockReturnValueOnce(slow.promise);
    await act(async () => void result.current.inbox.refresh());
    await act(() => result.current.inbox.markRead('i-1'));
    await act(async () => slow.resolve(page(1, [item(1)])));
    expect(result.current.unread.count).toBe(0);
  });

  it('a failed read keeps the count and does not reject; an unknown device has none', async () => {
    const client = fakeClient();
    client.inbox
      .mockResolvedValueOnce(page(4))
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(deviceUnknown());
    const { result } = renderHook(() => useUnreadCount(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.count).toBe(4));
    await act(() => result.current.refresh());
    expect(result.current.count).toBe(4);
    await act(() => result.current.refresh());
    expect(result.current.count).toBeNull();
  });

  it('a customer who signs out leaves no count behind', async () => {
    const client = fakeClient();
    const next = deferred<ReturnType<typeof page>>();
    client.inbox.mockResolvedValueOnce(page(7)).mockReturnValue(next.promise);
    const { Wrapper, adapter } = sessionWrapper(client, { sub: 's', cid: 'a' });
    const { result } = renderHook(
      () => ({ unread: useUnreadCount(), session: useSession() }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.unread.count).toBe(7));
    adapter.current = null;
    await act(() => result.current.session.refresh());
    expect(result.current.unread.count).toBeNull();
    await act(async () => next.resolve(page(1)));
    expect(result.current.unread.count).toBe(1);
  });
});

describe('useTopics', () => {
  it('loads the topics', async () => {
    const client = fakeClient();
    client.topics.mockResolvedValue([
      { key: 'news', label: 'News', subscribed: true },
    ]);
    const { result } = renderHook(() => useTopics(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.topics).toEqual([
      { key: 'news', label: 'News', subscribed: true },
    ]);
  });

  it('setTopics saves and updates subscribed', async () => {
    const client = fakeClient();
    client.topics.mockResolvedValue([
      { key: 'news', label: 'News', subscribed: true },
      { key: 'offers', label: 'Offers', subscribed: false },
    ]);
    client.setTopics.mockResolvedValue(undefined);
    const { result } = renderHook(() => useTopics(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(() => result.current.setTopics(['offers']));
    expect(client.setTopics).toHaveBeenCalledWith(['offers']);
    expect(result.current.topics.map((t) => t.subscribed)).toEqual([
      false,
      true,
    ]);
  });

  it('a refused setTopics rejects and keeps the topics', async () => {
    const client = fakeClient();
    client.topics.mockResolvedValue([
      { key: 'news', label: 'News', subscribed: true },
    ]);
    client.setTopics.mockRejectedValue(
      new NotificationsError('unknown_topic', 400, 220101002, 'HTTP 400'),
    );
    const { result } = renderHook(() => useTopics(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      await expect(result.current.setTopics(['x'])).rejects.toMatchObject({
        key: 'unknown_topic',
      });
    });
    expect(result.current.topics[0]!.subscribed).toBe(true);
  });

  it('device_unknown is unregistered', async () => {
    const client = fakeClient();
    client.topics.mockRejectedValue(deviceUnknown());
    const { result } = renderHook(() => useTopics(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('unregistered'));
  });
});

describe('useMessageConsents', () => {
  it('reads the consents when signed in', async () => {
    const client = fakeClient();
    client.consents.mockResolvedValue(CONSENTS);
    const { result } = renderHook(() => useMessageConsents(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    expect(result.current.consents).toEqual(CONSENTS);
  });

  it('is signedOut without a request under a signed-out SessionProvider', async () => {
    const client = fakeClient();
    const { Wrapper } = sessionWrapper(client, null);
    const { result } = renderHook(() => useMessageConsents(), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    expect(client.consents).not.toHaveBeenCalled();
  });

  it.each([
    [
      'not_signed_in',
      () => new NotificationsError('not_signed_in', 0, 0, 'No session'),
    ],
    [
      'session_expired',
      () => new IdentityError('session_expired', 401, 'The session expired'),
    ],
  ])('%s is signedOut', async (_, e) => {
    const client = fakeClient();
    client.consents.mockRejectedValue(e());
    const { result } = renderHook(() => useMessageConsents(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    expect(result.current.error).toBeNull();
  });

  it('update saves the patch and takes the answer', async () => {
    const client = fakeClient();
    client.consents.mockResolvedValue(CONSENTS);
    const after = { ...CONSENTS, email: true, textVersion: 'v2' };
    client.setConsents.mockResolvedValue(after);
    const { result } = renderHook(() => useMessageConsents(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    let answer: NotificationsConsents | undefined;
    await act(async () => {
      answer = await result.current.update({ email: true, textVersion: 'v2' });
    });
    expect(client.setConsents).toHaveBeenCalledWith({
      email: true,
      textVersion: 'v2',
    });
    expect(answer).toEqual(after);
    expect(result.current.consents).toEqual(after);
  });

  it('a cid change clears the consents and reads again', async () => {
    const client = fakeClient();
    client.consents.mockResolvedValueOnce(CONSENTS);
    const { Wrapper, adapter } = sessionWrapper(client, {
      sub: 's1',
      cid: 'c1',
    });
    const { result } = renderHook(
      () => ({ ...useMessageConsents(), session: useSession() }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.consents).toEqual(CONSENTS));
    const second = deferred<NotificationsConsents>();
    client.consents.mockReturnValueOnce(second.promise);
    adapter.current = { sub: 's2', cid: 'c2' };
    await act(() => result.current.session.refresh());
    expect(result.current.consents).toBeNull();
    expect(result.current.status).toBe('loading');
    const other = { ...CONSENTS, sms: true };
    await act(async () => second.resolve(other));
    expect(result.current.consents).toEqual(other);
  });
});
