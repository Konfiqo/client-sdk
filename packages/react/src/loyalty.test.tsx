import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  LoyaltyError,
  type LoyaltyClient,
  type LoyaltyMovement,
  type LoyaltySummary,
} from '@konfiqo/client/loyalty';
import { IdentityError } from '@konfiqo/client';
import {
  LoyaltyProvider,
  useLoyalty,
  useLoyaltyClient,
  useLoyaltyMovements,
} from './loyalty';
import { SessionProvider, useSession } from './use-session';
import { deferred } from './test-utils';

const summary = (balance = 120): LoyaltySummary => ({
  balance,
  pending: 0,
  expiringSoon: { points: 0, by: null },
  tier: { name: 'silver', label: 'Silver' },
  nextTier: null,
  program: { currency: 'TRY' },
});

const mv = (n: number): LoyaltyMovement => ({
  type: 'earn',
  points: n,
  occurredAt: '2026-12-01T00:00:00.000Z',
});

function fakeClient() {
  return {
    baseUrl: 'https://gateway.test',
    me: vi.fn(),
    movements: vi.fn(),
  } satisfies LoyaltyClient;
}

const err = (status: number, key = 'x') =>
  new LoyaltyError(key as never, status, 0, `HTTP ${status}`);

/** What the real client rejects with when no customer is signed in. */
const signedOutErrors: [string, () => unknown][] = [
  [
    'not_signed_in (no tokens, status 0)',
    () => new LoyaltyError('not_signed_in', 0, 0, 'No signed-in session'),
  ],
  [
    'IdentityError session_expired (refresh refused)',
    () => new IdentityError('session_expired', 401, 'The session has expired'),
  ],
];

function plain(client: LoyaltyClient) {
  return function Wrapper({ children }: { children?: ReactNode }) {
    return <LoyaltyProvider client={client}>{children}</LoyaltyProvider>;
  };
}

type Who = { sub: string; cid: string } | null;

/**
 * A SessionProvider over a mutable adapter. `adapter.current` is what whoami
 * answers; refresh the session to switch customer in place (the hook under test stays
 * mounted, as it does when a customer switches in a real app).
 */
function sessionWrapper(client: LoyaltyClient, initial: Who) {
  const adapter = {
    current: initial,
    whoami: async () => adapter.current,
    signOut: async () => {},
  };
  function Wrapper({ children }: { children?: ReactNode }) {
    return (
      <SessionProvider adapter={adapter}>
        <LoyaltyProvider client={client}>{children}</LoyaltyProvider>
      </SessionProvider>
    );
  }
  return { Wrapper, adapter };
}

describe('useLoyalty', () => {
  it('reads the summary when signed in', async () => {
    const client = fakeClient();
    client.me.mockResolvedValue(summary());
    const { result } = renderHook(() => useLoyalty(), {
      wrapper: plain(client),
    });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    expect(result.current.summary?.balance).toBe(120);
  });

  it('is signedIn with summary null when me() answers null', async () => {
    const client = fakeClient();
    client.me.mockResolvedValue(null);
    const { result } = renderHook(() => useLoyalty(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    expect(result.current.summary).toBeNull();
  });

  it('is signedOut without a request under a signed-out SessionProvider', async () => {
    const client = fakeClient();
    const { Wrapper } = sessionWrapper(client, null);
    const { result } = renderHook(
      () => ({ ...useLoyalty(), session: useSession() }),
      {
        wrapper: Wrapper,
      },
    );
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    expect(client.me).not.toHaveBeenCalled();
  });

  it('a 401 LoyaltyError is signedOut', async () => {
    const client = fakeClient();
    client.me.mockRejectedValue(err(401, 'unauthorized'));
    const { result } = renderHook(() => useLoyalty(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    expect(result.current.error).toBeNull();
  });

  it.each(signedOutErrors)(
    'a signedIn summary goes signedOut and clears on %s',
    async (_label, make) => {
      const client = fakeClient();
      client.me.mockResolvedValueOnce(summary(9));
      const { result } = renderHook(() => useLoyalty(), {
        wrapper: plain(client),
      });
      await waitFor(() => expect(result.current.summary?.balance).toBe(9));
      client.me.mockRejectedValueOnce(make());
      await act(() => result.current.refresh());
      expect(result.current.status).toBe('signedOut');
      expect(result.current.summary).toBeNull();
      expect(result.current.error).toBeNull();
    },
  );

  it('a customer without an account is signedIn with tier null', async () => {
    const client = fakeClient();
    client.me.mockResolvedValue({
      ...summary(0),
      tier: null,
      program: { currency: null },
    });
    const { result } = renderHook(() => useLoyalty(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    expect(result.current.summary?.tier).toBeNull();
  });

  it('a 503 keeps the last summary and sets error', async () => {
    const client = fakeClient();
    client.me.mockResolvedValueOnce(summary(7));
    const { result } = renderHook(() => useLoyalty(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    client.me.mockRejectedValueOnce(err(503, 'http_error'));
    await act(() => result.current.refresh());
    expect(result.current.summary?.balance).toBe(7);
    expect(result.current.status).toBe('signedIn');
    expect(result.current.error).toBeInstanceOf(LoyaltyError);
  });

  it('a cid change clears the summary to loading and reads again', async () => {
    const client = fakeClient();
    client.me.mockResolvedValueOnce(summary(1));
    const { Wrapper, adapter } = sessionWrapper(client, {
      sub: 'u-1',
      cid: 'c-1',
    });
    const { result } = renderHook(
      () => ({ ...useLoyalty(), session: useSession() }),
      {
        wrapper: Wrapper,
      },
    );
    await waitFor(() => expect(result.current.summary?.balance).toBe(1));
    const second = deferred<LoyaltySummary>();
    client.me.mockReturnValueOnce(second.promise);
    adapter.current = { sub: 'u-2', cid: 'c-2' };
    await act(() => result.current.session.refresh());
    await waitFor(() => expect(client.me).toHaveBeenCalledTimes(2));
    expect(result.current.summary).toBeNull();
    expect(result.current.status).toBe('loading');
    await act(async () => second.resolve(summary(2)));
    await waitFor(() => expect(result.current.summary?.balance).toBe(2));
  });
});

describe('useLoyaltyMovements', () => {
  it('loads the first page with the limit', async () => {
    const client = fakeClient();
    client.movements.mockResolvedValue({
      items: [mv(1), mv(2)],
      nextCursor: null,
    });
    const { result } = renderHook(() => useLoyaltyMovements({ limit: 20 }), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    expect(client.movements).toHaveBeenCalledWith({ limit: 20 });
    expect(result.current.items).toHaveLength(2);
    expect(result.current.hasMore).toBe(false);
  });

  it('loadMore appends the next page and hasMore follows nextCursor', async () => {
    const client = fakeClient();
    client.movements
      .mockResolvedValueOnce({ items: [mv(1)], nextCursor: 'c2' })
      .mockResolvedValueOnce({ items: [mv(2)], nextCursor: null });
    const { result } = renderHook(() => useLoyaltyMovements({ limit: 1 }), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(() => result.current.loadMore());
    expect(client.movements).toHaveBeenLastCalledWith({
      limit: 1,
      cursor: 'c2',
    });
    expect(result.current.items.map((m) => m.points)).toEqual([1, 2]);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.loadingMore).toBe(false);
    await act(() => result.current.loadMore());
    expect(client.movements).toHaveBeenCalledTimes(2);
  });

  it('two loadMore calls in a row make one request', async () => {
    const client = fakeClient();
    const second = deferred<{ items: LoyaltyMovement[]; nextCursor: null }>();
    client.movements
      .mockResolvedValueOnce({ items: [mv(1)], nextCursor: 'c2' })
      .mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => useLoyaltyMovements(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    let a!: Promise<void>;
    let b!: Promise<void>;
    act(() => {
      a = result.current.loadMore();
      b = result.current.loadMore();
    });
    expect(client.movements).toHaveBeenCalledTimes(2);
    await act(async () => {
      second.resolve({ items: [mv(2)], nextCursor: null });
      await Promise.all([a, b]);
    });
    expect(client.movements).toHaveBeenCalledTimes(2);
    expect(result.current.items.map((m) => m.points)).toEqual([1, 2]);
  });

  it('a page arriving after the cid changed is dropped', async () => {
    const client = fakeClient();
    const late = deferred<{ items: LoyaltyMovement[]; nextCursor: null }>();
    client.movements
      .mockResolvedValueOnce({ items: [mv(1)], nextCursor: 'c2' })
      .mockReturnValueOnce(late.promise)
      .mockResolvedValueOnce({ items: [mv(99)], nextCursor: null });
    const { Wrapper, adapter } = sessionWrapper(client, {
      sub: 'u-1',
      cid: 'c-1',
    });
    const { result } = renderHook(
      () => ({ ...useLoyaltyMovements(), session: useSession() }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    let pending!: Promise<void>;
    act(() => {
      pending = result.current.loadMore();
    });
    adapter.current = { sub: 'u-2', cid: 'c-2' };
    await act(() => result.current.session.refresh());
    await waitFor(() =>
      expect(result.current.items.map((m) => m.points)).toEqual([99]),
    );
    await act(async () => {
      late.resolve({ items: [mv(2)], nextCursor: null });
      await pending;
    });
    expect(result.current.items.map((m) => m.points)).toEqual([99]);
    expect(result.current.loadingMore).toBe(false);
  });

  it('sign-out clears items', async () => {
    const client = fakeClient();
    client.movements.mockResolvedValue({ items: [mv(1)], nextCursor: null });
    const { Wrapper, adapter } = sessionWrapper(client, {
      sub: 'u-1',
      cid: 'c-1',
    });
    const { result } = renderHook(
      () => ({ ...useLoyaltyMovements(), session: useSession() }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    adapter.current = null;
    await act(() => result.current.session.refresh());
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    expect(result.current.items).toEqual([]);
    expect(result.current.hasMore).toBe(false);
  });

  it('refresh replaces the list', async () => {
    const client = fakeClient();
    client.movements
      .mockResolvedValueOnce({ items: [mv(1)], nextCursor: 'c2' })
      .mockResolvedValueOnce({ items: [mv(2)], nextCursor: 'c3' })
      .mockResolvedValueOnce({ items: [mv(5)], nextCursor: null });
    const { result } = renderHook(() => useLoyaltyMovements(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(() => result.current.loadMore());
    expect(result.current.items).toHaveLength(2);
    await act(() => result.current.refresh());
    expect(result.current.items.map((m) => m.points)).toEqual([5]);
    expect(result.current.hasMore).toBe(false);
  });
});

describe('useLoyalty / useLoyaltyMovements error status', () => {
  it('a 503 after a null summary stays signedIn with error', async () => {
    const client = fakeClient();
    client.me.mockResolvedValueOnce(null);
    const { result } = renderHook(() => useLoyalty(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    client.me.mockRejectedValueOnce(err(503, 'http_error'));
    await act(() => result.current.refresh());
    expect(result.current.status).toBe('signedIn');
    expect(result.current.summary).toBeNull();
    expect(result.current.error).toBeInstanceOf(LoyaltyError);
  });

  it('a 503 after an empty first page stays signedIn with error', async () => {
    const client = fakeClient();
    client.movements.mockResolvedValueOnce({ items: [], nextCursor: null });
    const { result } = renderHook(() => useLoyaltyMovements(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    client.movements.mockRejectedValueOnce(err(503, 'http_error'));
    await act(() => result.current.refresh());
    expect(result.current.status).toBe('signedIn');
    expect(result.current.items).toEqual([]);
    expect(result.current.error).toBeInstanceOf(LoyaltyError);
  });

  it('a first read failing under a signed-in session is signedIn with error', async () => {
    const client = fakeClient();
    client.me.mockRejectedValue(err(503, 'http_error'));
    const { Wrapper } = sessionWrapper(client, { sub: 'u-1', cid: 'c-1' });
    const { result } = renderHook(() => useLoyalty(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.status).toBe('signedIn');
  });
});

describe('useLoyaltyMovements refresh vs loadMore', () => {
  type Page = { items: LoyaltyMovement[]; nextCursor: string | null };

  it('loadMore during a pending refresh is a no-op and the list is the refreshed page', async () => {
    const client = fakeClient();
    const fresh = deferred<Page>();
    client.movements
      .mockResolvedValueOnce({ items: [mv(1)], nextCursor: 'old' })
      .mockReturnValueOnce(fresh.promise)
      .mockResolvedValueOnce({ items: [mv(11)], nextCursor: null });
    const { result } = renderHook(() => useLoyaltyMovements(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    let r!: Promise<void>;
    let m!: Promise<void>;
    act(() => {
      r = result.current.refresh();
      m = result.current.loadMore();
    });
    expect(client.movements).toHaveBeenCalledTimes(2);
    await act(async () => {
      fresh.resolve({ items: [mv(10)], nextCursor: 'new' });
      await Promise.all([r, m]);
    });
    expect(result.current.items.map((x) => x.points)).toEqual([10]);
    await act(() => result.current.loadMore());
    expect(client.movements).toHaveBeenLastCalledWith({
      limit: undefined,
      cursor: 'new',
    });
  });

  it('refresh drops an in-flight loadMore page, and loadMore stays blocked until it answers', async () => {
    const client = fakeClient();
    const late = deferred<Page>();
    const fresh = deferred<Page>();
    client.movements
      .mockResolvedValueOnce({ items: [mv(1)], nextCursor: 'old' })
      .mockReturnValueOnce(late.promise)
      .mockReturnValueOnce(fresh.promise);
    const { result } = renderHook(() => useLoyaltyMovements(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    let lm!: Promise<void>;
    let r!: Promise<void>;
    act(() => {
      lm = result.current.loadMore();
    });
    act(() => {
      r = result.current.refresh();
    });
    act(() => {
      void result.current.loadMore();
    });
    expect(client.movements).toHaveBeenCalledTimes(3);
    await act(async () => {
      late.resolve({ items: [mv(2)], nextCursor: null });
      await lm;
    });
    expect(result.current.items.map((x) => x.points)).toEqual([1]);
    await act(async () => {
      fresh.resolve({ items: [mv(10)], nextCursor: 'new' });
      await r;
    });
    expect(result.current.items.map((x) => x.points)).toEqual([10]);
    expect(result.current.hasMore).toBe(true);
    expect(result.current.loadingMore).toBe(false);
  });

  it.each(signedOutErrors)(
    'signedIn items go signedOut and clear on %s (refresh)',
    async (_label, make) => {
      const client = fakeClient();
      client.movements.mockResolvedValueOnce({
        items: [mv(1)],
        nextCursor: 'c2',
      });
      const { result } = renderHook(() => useLoyaltyMovements(), {
        wrapper: plain(client),
      });
      await waitFor(() => expect(result.current.items).toHaveLength(1));
      client.movements.mockRejectedValueOnce(make());
      await act(() => result.current.refresh());
      expect(result.current.status).toBe('signedOut');
      expect(result.current.items).toEqual([]);
      expect(result.current.hasMore).toBe(false);
      expect(result.current.error).toBeNull();
    },
  );

  it.each(signedOutErrors)(
    'signedIn items go signedOut and clear on %s (loadMore)',
    async (_label, make) => {
      const client = fakeClient();
      client.movements.mockResolvedValueOnce({
        items: [mv(1)],
        nextCursor: 'c2',
      });
      const { result } = renderHook(() => useLoyaltyMovements(), {
        wrapper: plain(client),
      });
      await waitFor(() => expect(result.current.hasMore).toBe(true));
      client.movements.mockRejectedValueOnce(make());
      await act(() => result.current.loadMore());
      expect(result.current.status).toBe('signedOut');
      expect(result.current.items).toEqual([]);
      expect(result.current.error).toBeNull();
    },
  );

  it('a loadMore error keeps items, sets error and keeps hasMore', async () => {
    const client = fakeClient();
    client.movements
      .mockResolvedValueOnce({ items: [mv(1)], nextCursor: 'c2' })
      .mockRejectedValueOnce(err(503, 'http_error'));
    const { result } = renderHook(() => useLoyaltyMovements(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(() => result.current.loadMore());
    expect(result.current.items).toHaveLength(1);
    expect(result.current.error).toBeInstanceOf(LoyaltyError);
    expect(result.current.hasMore).toBe(true);
    expect(result.current.loadingMore).toBe(false);
  });
});

describe('useLoyaltyClient', () => {
  it('outside a provider throws', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useLoyaltyClient())).toThrow(
      'useLoyaltyClient must be used inside a LoyaltyProvider',
    );
    spy.mockRestore();
  });
});
