import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  WalletError,
  type WalletClient,
  type WalletMovement,
  type WalletSummary,
} from '@konfiqo/client/wallet';
import { IdentityError } from '@konfiqo/client';
import {
  WalletProvider,
  useWallet,
  useWalletClient,
  useWalletTopup,
  useWalletMovements,
} from './wallet';
import { SessionProvider, useSession } from './use-session';
import { deferred } from './test-utils';

const summary = (mainMinor = 12000): WalletSummary => ({
  mainMinor,
  bonusMinor: 0,
  heldMinor: 0,
  availableMinor: mainMinor,
  currency: 'TRY',
  bonusExpiringSoon: { amountMinor: 0, by: null },
  limits: {
    topupMinMinor: null,
    topupMaxMinor: null,
    dailyTopupMaxMinor: null,
    maxBalanceMinor: null,
    presetAmountsMinor: [],
  },
  issuerName: null,
});

const mv = (n: number): WalletMovement => ({
  id: `m${n}`,
  type: 'topup',
  amountMinor: n,
  mainMinor: n,
  bonusMinor: 0,
  balanceAfterMinor: n,
  receiptNo: `W${n}`,
  createdAt: '2026-12-01T00:00:00.000Z',
});

function fakeClient() {
  return {
    baseUrl: 'https://gateway.test',
    me: vi.fn(),
    movements: vi.fn(),
    movement: vi.fn(),
    startTopup: vi.fn(),
    topup: vi.fn(),
  } satisfies WalletClient;
}

const err = (status: number, key = 'x') =>
  new WalletError(key as never, status, 0, `HTTP ${status}`);

/** What the real client rejects with when no customer is signed in. */
const signedOutErrors: [string, () => unknown][] = [
  [
    'not_signed_in (no tokens, status 0)',
    () => new WalletError('not_signed_in', 0, 0, 'No signed-in session'),
  ],
  [
    'IdentityError session_expired (refresh refused)',
    () => new IdentityError('session_expired', 401, 'The session has expired'),
  ],
];

function plain(client: WalletClient) {
  return function Wrapper({ children }: { children?: ReactNode }) {
    return <WalletProvider client={client}>{children}</WalletProvider>;
  };
}

type Who = { sub: string; cid: string } | null;

/**
 * A SessionProvider over a mutable adapter. `adapter.current` is what whoami
 * answers; refresh the session to switch customer in place (the hook under test stays
 * mounted, as it does when a customer switches in a real app).
 */
function sessionWrapper(client: WalletClient, initial: Who) {
  const adapter = {
    current: initial,
    whoami: async () => adapter.current,
    signOut: async () => {},
  };
  function Wrapper({ children }: { children?: ReactNode }) {
    return (
      <SessionProvider adapter={adapter}>
        <WalletProvider client={client}>{children}</WalletProvider>
      </SessionProvider>
    );
  }
  return { Wrapper, adapter };
}

describe('useWallet', () => {
  it('reads the summary when signed in', async () => {
    const client = fakeClient();
    client.me.mockResolvedValue(summary());
    const { result } = renderHook(() => useWallet(), {
      wrapper: plain(client),
    });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    expect(result.current.summary?.mainMinor).toBe(12000);
  });

  it('a store without a wallet sets the error and no summary', async () => {
    const client = fakeClient();
    client.me.mockRejectedValue(
      new WalletError('wallet_not_enabled', 404, 190103001, 'HTTP 404'),
    );
    const { result } = renderHook(() => useWallet(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.summary).toBeNull();
    expect(result.current.error).toMatchObject({ code: 190103001 });
  });

  it('is signedOut without a request under a signed-out SessionProvider', async () => {
    const client = fakeClient();
    const { Wrapper } = sessionWrapper(client, null);
    const { result } = renderHook(
      () => ({ ...useWallet(), session: useSession() }),
      {
        wrapper: Wrapper,
      },
    );
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    expect(client.me).not.toHaveBeenCalled();
  });

  it('a 401 WalletError is signedOut', async () => {
    const client = fakeClient();
    client.me.mockRejectedValue(err(401, 'unauthorized'));
    const { result } = renderHook(() => useWallet(), {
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
      const { result } = renderHook(() => useWallet(), {
        wrapper: plain(client),
      });
      await waitFor(() => expect(result.current.summary?.mainMinor).toBe(9));
      client.me.mockRejectedValueOnce(make());
      await act(() => result.current.refresh());
      expect(result.current.status).toBe('signedOut');
      expect(result.current.summary).toBeNull();
      expect(result.current.error).toBeNull();
    },
  );

  it('a customer without a wallet is signedIn with zeros', async () => {
    const client = fakeClient();
    client.me.mockResolvedValue(summary(0));
    const { result } = renderHook(() => useWallet(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    expect(result.current.summary?.availableMinor).toBe(0);
  });

  it('a 503 keeps the last summary and sets error', async () => {
    const client = fakeClient();
    client.me.mockResolvedValueOnce(summary(7));
    const { result } = renderHook(() => useWallet(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    client.me.mockRejectedValueOnce(err(503, 'http_error'));
    await act(() => result.current.refresh());
    expect(result.current.summary?.mainMinor).toBe(7);
    expect(result.current.status).toBe('signedIn');
    expect(result.current.error).toBeInstanceOf(WalletError);
  });

  it('a cid change clears the summary to loading and reads again', async () => {
    const client = fakeClient();
    client.me.mockResolvedValueOnce(summary(1));
    const { Wrapper, adapter } = sessionWrapper(client, {
      sub: 'u-1',
      cid: 'c-1',
    });
    const { result } = renderHook(
      () => ({ ...useWallet(), session: useSession() }),
      {
        wrapper: Wrapper,
      },
    );
    await waitFor(() => expect(result.current.summary?.mainMinor).toBe(1));
    const second = deferred<WalletSummary>();
    client.me.mockReturnValueOnce(second.promise);
    adapter.current = { sub: 'u-2', cid: 'c-2' };
    await act(() => result.current.session.refresh());
    await waitFor(() => expect(client.me).toHaveBeenCalledTimes(2));
    expect(result.current.summary).toBeNull();
    expect(result.current.status).toBe('loading');
    await act(async () => second.resolve(summary(2)));
    await waitFor(() => expect(result.current.summary?.mainMinor).toBe(2));
  });
});

describe('useWalletMovements', () => {
  it('loads the first page with the limit', async () => {
    const client = fakeClient();
    client.movements.mockResolvedValue({
      items: [mv(1), mv(2)],
      nextCursor: null,
    });
    const { result } = renderHook(() => useWalletMovements({ limit: 20 }), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    expect(client.movements).toHaveBeenCalledWith({ limit: 20 });
    expect(result.current.items).toHaveLength(2);
    expect(result.current.hasMore).toBe(false);
  });

  it('passes type, from and to on every page', async () => {
    const client = fakeClient();
    client.movements
      .mockResolvedValueOnce({ items: [mv(1)], nextCursor: 'c1' })
      .mockResolvedValueOnce({ items: [mv(2)], nextCursor: null });
    const opts = { limit: 5, type: 'topup', from: 'a', to: 'b' };
    const { result } = renderHook(() => useWalletMovements(opts), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(async () => {
      await result.current.loadMore();
    });
    expect(client.movements).toHaveBeenNthCalledWith(1, opts);
    expect(client.movements).toHaveBeenNthCalledWith(2, {
      ...opts,
      cursor: 'c1',
    });
  });

  it('loadMore appends the next page and hasMore follows nextCursor', async () => {
    const client = fakeClient();
    client.movements
      .mockResolvedValueOnce({ items: [mv(1)], nextCursor: 'c2' })
      .mockResolvedValueOnce({ items: [mv(2)], nextCursor: null });
    const { result } = renderHook(() => useWalletMovements({ limit: 1 }), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(() => result.current.loadMore());
    expect(client.movements).toHaveBeenLastCalledWith({
      limit: 1,
      cursor: 'c2',
    });
    expect(result.current.items.map((m) => m.amountMinor)).toEqual([1, 2]);
    expect(result.current.hasMore).toBe(false);
    expect(result.current.loadingMore).toBe(false);
    await act(() => result.current.loadMore());
    expect(client.movements).toHaveBeenCalledTimes(2);
  });

  it('two loadMore calls in a row make one request', async () => {
    const client = fakeClient();
    const second = deferred<{ items: WalletMovement[]; nextCursor: null }>();
    client.movements
      .mockResolvedValueOnce({ items: [mv(1)], nextCursor: 'c2' })
      .mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => useWalletMovements(), {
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
    expect(result.current.items.map((m) => m.amountMinor)).toEqual([1, 2]);
  });

  it('a page arriving after the cid changed is dropped', async () => {
    const client = fakeClient();
    const late = deferred<{ items: WalletMovement[]; nextCursor: null }>();
    client.movements
      .mockResolvedValueOnce({ items: [mv(1)], nextCursor: 'c2' })
      .mockReturnValueOnce(late.promise)
      .mockResolvedValueOnce({ items: [mv(99)], nextCursor: null });
    const { Wrapper, adapter } = sessionWrapper(client, {
      sub: 'u-1',
      cid: 'c-1',
    });
    const { result } = renderHook(
      () => ({ ...useWalletMovements(), session: useSession() }),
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
      expect(result.current.items.map((m) => m.amountMinor)).toEqual([99]),
    );
    await act(async () => {
      late.resolve({ items: [mv(2)], nextCursor: null });
      await pending;
    });
    expect(result.current.items.map((m) => m.amountMinor)).toEqual([99]);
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
      () => ({ ...useWalletMovements(), session: useSession() }),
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
    const { result } = renderHook(() => useWalletMovements(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(() => result.current.loadMore());
    expect(result.current.items).toHaveLength(2);
    await act(() => result.current.refresh());
    expect(result.current.items.map((m) => m.amountMinor)).toEqual([5]);
    expect(result.current.hasMore).toBe(false);
  });
});

describe('useWallet / useWalletMovements error status', () => {
  it('a 503 after a null summary stays signedIn with error', async () => {
    const client = fakeClient();
    client.me.mockResolvedValueOnce(null);
    const { result } = renderHook(() => useWallet(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    client.me.mockRejectedValueOnce(err(503, 'http_error'));
    await act(() => result.current.refresh());
    expect(result.current.status).toBe('signedIn');
    expect(result.current.summary).toBeNull();
    expect(result.current.error).toBeInstanceOf(WalletError);
  });

  it('a 503 after an empty first page stays signedIn with error', async () => {
    const client = fakeClient();
    client.movements.mockResolvedValueOnce({ items: [], nextCursor: null });
    const { result } = renderHook(() => useWalletMovements(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    client.movements.mockRejectedValueOnce(err(503, 'http_error'));
    await act(() => result.current.refresh());
    expect(result.current.status).toBe('signedIn');
    expect(result.current.items).toEqual([]);
    expect(result.current.error).toBeInstanceOf(WalletError);
  });

  it('a first read failing under a signed-in session is signedIn with error', async () => {
    const client = fakeClient();
    client.me.mockRejectedValue(err(503, 'http_error'));
    const { Wrapper } = sessionWrapper(client, { sub: 'u-1', cid: 'c-1' });
    const { result } = renderHook(() => useWallet(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.status).toBe('signedIn');
  });
});

describe('useWalletMovements refresh vs loadMore', () => {
  type Page = { items: WalletMovement[]; nextCursor: string | null };

  it('loadMore during a pending refresh is a no-op and the list is the refreshed page', async () => {
    const client = fakeClient();
    const fresh = deferred<Page>();
    client.movements
      .mockResolvedValueOnce({ items: [mv(1)], nextCursor: 'old' })
      .mockReturnValueOnce(fresh.promise)
      .mockResolvedValueOnce({ items: [mv(11)], nextCursor: null });
    const { result } = renderHook(() => useWalletMovements(), {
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
    expect(result.current.items.map((x) => x.amountMinor)).toEqual([10]);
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
    const { result } = renderHook(() => useWalletMovements(), {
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
    expect(result.current.items.map((x) => x.amountMinor)).toEqual([1]);
    await act(async () => {
      fresh.resolve({ items: [mv(10)], nextCursor: 'new' });
      await r;
    });
    expect(result.current.items.map((x) => x.amountMinor)).toEqual([10]);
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
      const { result } = renderHook(() => useWalletMovements(), {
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
      const { result } = renderHook(() => useWalletMovements(), {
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
    const { result } = renderHook(() => useWalletMovements(), {
      wrapper: plain(client),
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(() => result.current.loadMore());
    expect(result.current.items).toHaveLength(1);
    expect(result.current.error).toBeInstanceOf(WalletError);
    expect(result.current.hasMore).toBe(true);
    expect(result.current.loadingMore).toBe(false);
  });
});

describe('useWalletClient', () => {
  it('outside a provider throws', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useWalletClient())).toThrow(
      'useWalletClient must be used inside a WalletProvider',
    );
    spy.mockRestore();
  });
});

const BUYER = {
  name: 'Ada',
  surname: 'L',
  gsmNumber: '05321234567',
  identityNumber: '10000000146',
  email: 'a@b.co',
  address: 'x',
  city: 'y',
};
const STARTED = {
  id: 't1',
  state: 'pending',
  returnUrl: 'https://s.example/r',
  failureReturnUrl: 'https://s.example/f',
  presentation: 'redirect',
  url: 'https://pay.example/x',
};

describe('useWalletTopup', () => {
  it('start resolves the payment page and keeps it in result', async () => {
    const client = fakeClient();
    client.startTopup.mockResolvedValue(STARTED);
    const { result } = renderHook(() => useWalletTopup(), {
      wrapper: plain(client),
    });
    expect(result.current.result).toBeNull();
    let started: unknown;
    await act(async () => {
      started = await result.current.start({ amountMinor: 5000, buyer: BUYER });
    });
    expect(started).toEqual(STARTED);
    expect(result.current.result).toEqual(STARTED);
    expect(result.current.pending).toBe(false);
    expect(client.startTopup).toHaveBeenCalledWith({
      amountMinor: 5000,
      buyer: BUYER,
    });
  });

  it('start_while_in_flight_reuses_the_pending_request', async () => {
    const client = fakeClient();
    const d = deferred<typeof STARTED>();
    client.startTopup.mockReturnValue(d.promise);
    const { result } = renderHook(() => useWalletTopup(), {
      wrapper: plain(client),
    });
    let a!: Promise<unknown>;
    let b!: Promise<unknown>;
    act(() => {
      a = result.current.start({ amountMinor: 5000, buyer: BUYER });
      b = result.current.start({ amountMinor: 5000, buyer: BUYER });
    });
    expect(a).toBe(b);
    await act(async () => {
      d.resolve(STARTED);
      await a;
    });
    expect(client.startTopup).toHaveBeenCalledTimes(1);
    expect(await b).toEqual(STARTED);
    // Settled: the next start is a new request.
    client.startTopup.mockResolvedValue({ ...STARTED, id: 't2' });
    await act(async () => {
      await result.current.start({ amountMinor: 5000, buyer: BUYER });
    });
    expect(client.startTopup).toHaveBeenCalledTimes(2);
  });

  it('is pending while in flight', async () => {
    const client = fakeClient();
    const d = deferred<typeof STARTED>();
    client.startTopup.mockReturnValue(d.promise);
    const { result } = renderHook(() => useWalletTopup(), {
      wrapper: plain(client),
    });
    let p!: Promise<unknown>;
    act(() => {
      p = result.current.start({ amountMinor: 5000, buyer: BUYER });
    });
    expect(result.current.pending).toBe(true);
    await act(async () => {
      d.resolve(STARTED);
      await p;
    });
    expect(result.current.pending).toBe(false);
  });

  it('an error rejects, is kept, and reset clears it', async () => {
    const client = fakeClient();
    client.startTopup.mockRejectedValue(
      new WalletError('daily_topup_limit', 422, 190106001, 'HTTP 422'),
    );
    const { result } = renderHook(() => useWalletTopup(), {
      wrapper: plain(client),
    });
    await act(async () => {
      await expect(
        result.current.start({ amountMinor: 5000, buyer: BUYER }),
      ).rejects.toMatchObject({ code: 190106001 });
    });
    expect(result.current.error).toMatchObject({ key: 'daily_topup_limit' });
    expect(result.current.result).toBeNull();
    act(() => result.current.reset());
    expect(result.current.error).toBeNull();
  });
});

describe('useWalletTopup watch', () => {
  const topupOf = (state: string) => ({
    id: 't1',
    amountMinor: 5000,
    state,
    createdAt: '2026-12-01T00:00:00Z',
    settledAt: null,
  });
  const tick = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  it('use_topup_polls_until_settled', async () => {
    vi.useFakeTimers();
    try {
      const client = fakeClient();
      client.topup
        .mockResolvedValueOnce(topupOf('pending'))
        .mockResolvedValueOnce(topupOf('pending'))
        .mockResolvedValue(topupOf('settled'));
      const { result } = renderHook(() => useWalletTopup(), {
        wrapper: plain(client),
      });
      act(() => result.current.watch('t1'));
      await tick(0);
      expect(result.current.watchStatus).toBe('watching');
      expect(result.current.topup?.state).toBe('pending');
      await tick(2000);
      expect(client.topup).toHaveBeenCalledTimes(2);
      await tick(2000);
      expect(client.topup).toHaveBeenCalledTimes(3);
      expect(result.current.watchStatus).toBe('done');
      expect(result.current.topup?.state).toBe('settled');
      await tick(10000);
      expect(client.topup).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['failed', 'expired'])('stops on %s', async (state) => {
    vi.useFakeTimers();
    try {
      const client = fakeClient();
      client.topup.mockResolvedValue(topupOf(state));
      const { result } = renderHook(() => useWalletTopup(), {
        wrapper: plain(client),
      });
      act(() => result.current.watch('t1'));
      await tick(10000);
      expect(client.topup).toHaveBeenCalledTimes(1);
      expect(result.current.watchStatus).toBe('done');
    } finally {
      vi.useRealTimers();
    }
  });

  it('use_topup_stops_after_60s', async () => {
    vi.useFakeTimers();
    try {
      const client = fakeClient();
      client.topup.mockResolvedValue(topupOf('pending'));
      const { result } = renderHook(() => useWalletTopup(), {
        wrapper: plain(client),
      });
      act(() => result.current.watch('t1'));
      await tick(59_000);
      expect(result.current.watchStatus).toBe('watching');
      await tick(1_000);
      expect(result.current.watchStatus).toBe('timedOut');
      const calls = client.topup.mock.calls.length;
      expect(calls).toBe(30);
      await tick(20_000);
      expect(client.topup).toHaveBeenCalledTimes(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a transient error does not stop it; a 4xx does', async () => {
    vi.useFakeTimers();
    try {
      const client = fakeClient();
      client.topup
        .mockRejectedValueOnce(new WalletError('http_error', 503, 0, 'x'))
        .mockRejectedValueOnce(new WalletError('network_error', 0, 0, 'x'))
        .mockResolvedValueOnce(topupOf('pending'))
        .mockRejectedValueOnce(
          new WalletError('topup_not_found', 404, 190103002, 'x'),
        );
      const { result } = renderHook(() => useWalletTopup(), {
        wrapper: plain(client),
      });
      act(() => result.current.watch('t1'));
      await tick(0);
      expect(result.current.watchStatus).toBe('watching');
      await tick(4000);
      expect(result.current.topup?.state).toBe('pending');
      await tick(2000);
      expect(result.current.watchStatus).toBe('error');
      expect(result.current.error).toMatchObject({ code: 190103002 });
      await tick(10000);
      expect(client.topup).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a_hung_read_still_times_out_at_60s', async () => {
    vi.useFakeTimers();
    try {
      const client = fakeClient();
      const hung = deferred<ReturnType<typeof topupOf>>();
      client.topup.mockReturnValue(hung.promise);
      const { result } = renderHook(() => useWalletTopup(), {
        wrapper: plain(client),
      });
      act(() => result.current.watch('t1'));
      await tick(59_000);
      expect(result.current.watchStatus).toBe('watching');
      await tick(1_000);
      expect(result.current.watchStatus).toBe('timedOut');
      await act(async () => {
        hung.resolve(topupOf('settled'));
      });
      expect(result.current.watchStatus).toBe('timedOut');
      expect(result.current.topup).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a_new_watch_clears_the_previous_topup', async () => {
    vi.useFakeTimers();
    try {
      const client = fakeClient();
      client.topup
        .mockResolvedValueOnce(topupOf('pending'))
        .mockReturnValue(new Promise(() => {}));
      const { result } = renderHook(() => useWalletTopup(), {
        wrapper: plain(client),
      });
      act(() => result.current.watch('t1'));
      await tick(0);
      expect(result.current.topup?.id).toBe('t1');
      act(() => result.current.watch('t2'));
      expect(result.current.topup).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('429_keeps_polling', async () => {
    vi.useFakeTimers();
    try {
      const client = fakeClient();
      client.topup
        .mockRejectedValueOnce(new WalletError('rate_limited', 429, 1, 'x'))
        .mockRejectedValueOnce(new WalletError('timeout', 408, 1, 'x'))
        .mockResolvedValue(topupOf('settled'));
      const { result } = renderHook(() => useWalletTopup(), {
        wrapper: plain(client),
      });
      act(() => result.current.watch('t1'));
      await tick(4000);
      expect(result.current.watchStatus).toBe('done');
      expect(client.topup).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a late answer after reset or a superseding watch is dropped', async () => {
    vi.useFakeTimers();
    try {
      const client = fakeClient();
      const first = deferred<ReturnType<typeof topupOf>>();
      client.topup
        .mockReturnValueOnce(first.promise)
        .mockResolvedValue({ ...topupOf('pending'), id: 't2' });
      const { result } = renderHook(() => useWalletTopup(), {
        wrapper: plain(client),
      });
      act(() => result.current.watch('t1'));
      act(() => result.current.watch('t2'));
      await tick(0);
      await act(async () => {
        first.resolve(topupOf('settled'));
      });
      expect(result.current.topup?.id).toBe('t2');
      expect(result.current.watchStatus).toBe('watching');
      const late = deferred<ReturnType<typeof topupOf>>();
      client.topup.mockReturnValue(late.promise);
      await tick(2000);
      act(() => result.current.reset());
      await act(async () => {
        late.resolve(topupOf('settled'));
      });
      expect(result.current.topup).toBeNull();
      expect(result.current.watchStatus).toBe('idle');
    } finally {
      vi.useRealTimers();
    }
  });

  it('watch_stops_on_unmount', async () => {
    vi.useFakeTimers();
    try {
      const client = fakeClient();
      client.topup.mockResolvedValue(topupOf('pending'));
      const { result, unmount } = renderHook(() => useWalletTopup(), {
        wrapper: plain(client),
      });
      act(() => result.current.watch('t1'));
      await tick(2000);
      const calls = client.topup.mock.calls.length;
      unmount();
      await tick(20000);
      expect(client.topup).toHaveBeenCalledTimes(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it('signing_out_clears_wallet_state', async () => {
    vi.useFakeTimers();
    try {
      const client = fakeClient();
      client.startTopup.mockResolvedValue(STARTED);
      client.topup.mockResolvedValue(topupOf('pending'));
      const { Wrapper, adapter } = sessionWrapper(client, {
        sub: 's',
        cid: 'c1',
      });
      const { result } = renderHook(
        () => ({ topup: useWalletTopup(), session: useSession() }),
        { wrapper: Wrapper },
      );
      await tick(0);
      await act(async () => {
        await result.current.topup.start({ amountMinor: 5000, buyer: BUYER });
      });
      act(() => result.current.topup.watch('t1'));
      await tick(0);
      expect(result.current.topup.topup).not.toBeNull();
      adapter.current = null;
      await act(async () => {
        await result.current.session.refresh();
      });
      await tick(0);
      expect(result.current.topup.result).toBeNull();
      expect(result.current.topup.topup).toBeNull();
      expect(result.current.topup.watchStatus).toBe('idle');
      const calls = client.topup.mock.calls.length;
      await tick(20000);
      expect(client.topup).toHaveBeenCalledTimes(calls);
    } finally {
      vi.useRealTimers();
    }
  });
});
