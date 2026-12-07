import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Account, StorefrontClient } from '@konfiqo/client/commerce';
import { StorefrontProvider } from './provider';
import { useAccount } from './use-account';
import {
  SESSION_RETRY_MS,
  SessionProvider,
  useSession,
  type SessionAdapter,
} from './use-session';
import { apiError, deferred, memoryStorage, mockClient } from './test-utils';

const who = { sub: 'u-1', cid: 'c-1' };

function fakeAdapter(
  initial: { sub: string; cid: string } | null = null,
): SessionAdapter & {
  whoami: ReturnType<typeof vi.fn>;
  signOut: ReturnType<typeof vi.fn>;
  current: { sub: string; cid: string } | null;
} {
  const adapter = {
    current: initial,
    whoami: vi.fn(async () => adapter.current),
    signOut: vi.fn(async () => {
      adapter.current = null;
    }),
  };
  return adapter;
}

const sessionWrapper = (adapter: SessionAdapter) =>
  function Wrapper({ children }: { children?: ReactNode }) {
    return <SessionProvider adapter={adapter}>{children}</SessionProvider>;
  };

describe('useSession', () => {
  it('is loading, then signedOut when whoami answers null', async () => {
    const adapter = fakeAdapter(null);
    const { result } = renderHook(() => useSession(), {
      wrapper: sessionWrapper(adapter),
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.cid).toBeNull();
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    expect(adapter.whoami).toHaveBeenCalledTimes(1);
  });

  it('is signedIn with the cid', async () => {
    const { result } = renderHook(() => useSession(), {
      wrapper: sessionWrapper(fakeAdapter(who)),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    expect(result.current.cid).toBe('c-1');
  });

  it('refresh asks again (after a sign-in)', async () => {
    const adapter = fakeAdapter(null);
    const { result } = renderHook(() => useSession(), {
      wrapper: sessionWrapper(adapter),
    });
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    adapter.current = who;
    await act(() => result.current.refresh());
    expect(result.current).toMatchObject({ status: 'signedIn', cid: 'c-1' });
  });

  it('signOut calls the adapter and ends signedOut', async () => {
    const adapter = fakeAdapter(who);
    const { result } = renderHook(() => useSession(), {
      wrapper: sessionWrapper(adapter),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    await act(() => result.current.signOut());
    expect(adapter.signOut).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ status: 'signedOut', cid: null });
  });

  it('a failed signOut rejects and keeps the session', async () => {
    const adapter = fakeAdapter(who);
    adapter.signOut.mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useSession(), {
      wrapper: sessionWrapper(adapter),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    await act(async () => {
      await expect(result.current.signOut()).rejects.toThrow('offline');
    });
    expect(result.current.status).toBe('signedIn');
  });

  it('a failed whoami keeps a signed-in session and reports the error', async () => {
    const adapter = fakeAdapter(who);
    const { result } = renderHook(() => useSession(), {
      wrapper: sessionWrapper(adapter),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    adapter.whoami.mockRejectedValueOnce(new Error('offline'));
    await act(() => result.current.refresh());
    expect(result.current.status).toBe('signedIn');
    expect(result.current.error?.message).toBe('offline');
  });

  it('a failed first whoami stays loading with the error, then retries once', async () => {
    vi.useFakeTimers();
    try {
      const adapter = fakeAdapter(who);
      adapter.whoami.mockRejectedValueOnce(new Error('offline'));
      const { result } = renderHook(() => useSession(), {
        wrapper: sessionWrapper(adapter),
      });
      await act(async () => {});
      expect(result.current.status).toBe('loading');
      expect(result.current.error?.message).toBe('offline');
      await act(() => vi.advanceTimersByTimeAsync(SESSION_RETRY_MS - 1));
      expect(adapter.whoami).toHaveBeenCalledTimes(1);
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(adapter.whoami).toHaveBeenCalledTimes(2);
      expect(result.current).toMatchObject({
        status: 'signedIn',
        cid: 'c-1',
        error: null,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failed retry is signedOut with the error, and is not retried again', async () => {
    vi.useFakeTimers();
    try {
      const adapter = fakeAdapter(null);
      adapter.whoami.mockRejectedValue(new Error('offline'));
      const { result } = renderHook(() => useSession(), {
        wrapper: sessionWrapper(adapter),
      });
      await act(async () => {});
      expect(result.current.status).toBe('loading');
      await act(() => vi.advanceTimersByTimeAsync(SESSION_RETRY_MS));
      expect(result.current.status).toBe('signedOut');
      expect(result.current.error?.message).toBe('offline');
      await act(() => vi.advanceTimersByTimeAsync(10 * SESSION_RETRY_MS));
      expect(adapter.whoami).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a stale whoami answer does not overwrite a newer one', async () => {
    const adapter = fakeAdapter(null);
    const first = deferred<{ sub: string; cid: string } | null>();
    adapter.whoami.mockReturnValueOnce(first.promise);
    const { result } = renderHook(() => useSession(), {
      wrapper: sessionWrapper(adapter),
    });
    adapter.current = who;
    await act(() => result.current.refresh());
    expect(result.current.status).toBe('signedIn');
    await act(async () => first.resolve(null));
    expect(result.current.status).toBe('signedIn');
  });

  it('throws outside a SessionProvider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useSession())).toThrow(/SessionProvider/);
  });
});

describe('useAccount under a SessionProvider', () => {
  const account = (): Account => ({
    email: 'a@acme.example',
    name: null,
    surname: null,
    phone: null,
    savedAddresses: [],
    orders: [],
  });

  const both = (
    adapter: SessionAdapter,
    client: ReturnType<typeof mockClient>,
  ) =>
    function Both({ children }: { children?: ReactNode }) {
      return (
        <StorefrontProvider
          storeId="store-1"
          client={client as unknown as StorefrontClient}
          cartStorage={memoryStorage()}
        >
          <SessionProvider adapter={adapter}>{children}</SessionProvider>
        </StorefrontProvider>
      );
    };

  it('signed out: signedOut without reading the account', async () => {
    const client = mockClient();
    const { result } = renderHook(() => useAccount(), {
      wrapper: both(fakeAdapter(null), client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
    expect(client.account.get).not.toHaveBeenCalled();
  });

  it('signed in: reads the account', async () => {
    const client = mockClient();
    client.account.get.mockResolvedValue(account());
    const { result } = renderHook(() => useAccount(), {
      wrapper: both(fakeAdapter(who), client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    expect(result.current.account?.email).toBe('a@acme.example');
  });

  it('follows the session: sign-in reads, sign-out drops the account', async () => {
    const client = mockClient();
    client.account.get.mockResolvedValue(account());
    const adapter = fakeAdapter(null);
    const { result } = renderHook(
      () => ({ account: useAccount(), session: useSession() }),
      { wrapper: both(adapter, client) },
    );
    await waitFor(() =>
      expect(result.current.account.status).toBe('signedOut'),
    );
    adapter.current = who;
    await act(() => result.current.session.refresh());
    await waitFor(() => expect(result.current.account.status).toBe('signedIn'));
    await act(() => result.current.session.signOut());
    expect(result.current.account).toMatchObject({
      status: 'signedOut',
      account: null,
    });
  });

  it('a 401 from commerce while signed in is signedOut', async () => {
    const client = mockClient();
    client.account.get.mockRejectedValue(
      apiError('not_signed_in', 401, undefined),
    );
    const { result } = renderHook(() => useAccount(), {
      wrapper: both(fakeAdapter(who), client),
    });
    await waitFor(() => expect(result.current.status).toBe('signedOut'));
  });
});
