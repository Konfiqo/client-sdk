import { act, renderHook, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Branding, BrandingClient } from '@konfiqo/client/branding';
import {
  useBranding,
  type BrandingStorage,
  type UseBrandingOptions,
} from './branding';
import { deferred } from './test-utils';

const A = '0b7d3c2e-5f1a-4c8e-9d6b-2a1f3e4c5d6e';
const B = '1b7d3c2e-5f1a-4c8e-9d6b-2a1f3e4c5d6e';
const KEY = `konfiqo.branding.${A}`;
const orange = { schemaVersion: 1, brand: { primary: '#f97316' } };
const blue = { schemaVersion: 1, brand: { primary: '#2563eb' } };
const acme = (theme?: Branding['theme'], logo = 'l1'): Branding => ({
  name: 'Acme',
  logoUrl: `https://files.example/${logo}`,
  ...(theme === undefined ? {} : { theme }),
});

function fakeClient(clientId = A) {
  const read = vi.fn<BrandingClient['read']>();
  read.mockResolvedValue(acme(orange));
  return { baseUrl: 'https://gateway.test', clientId, read };
}

/** An asynchronous store, as AsyncStorage is. */
function memory(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: vi.fn(async (k: string) => values.get(k) ?? null),
    setItem: vi.fn(async (k: string, v: string) => {
      values.set(k, v);
    }),
  };
}

const stored = (b: object) => ({ [KEY]: JSON.stringify(b) });
const render = (options: UseBrandingOptions) =>
  renderHook((o: UseBrandingOptions) => useBranding(o), {
    initialProps: options,
  });

describe('useBranding', () => {
  it('opens with the last seen look and then takes the new one', async () => {
    const client = fakeClient();
    const answer = deferred<Branding>();
    client.read.mockReturnValue(answer.promise);
    const storage = memory(stored({ name: 'Acme', theme: orange }));
    const { result } = render({ client, storage });
    expect(result.current).toMatchObject({ branding: null, restored: false });
    await waitFor(() => expect(result.current.restored).toBe(true));
    // No logo: the address of the last time has ended.
    expect(result.current.branding).toEqual({
      name: 'Acme',
      logoUrl: null,
      theme: orange,
    });
    await act(async () => answer.resolve(acme(blue)));
    expect(result.current.branding).toEqual(acme(blue));
    expect(JSON.parse(storage.values.get(KEY)!)).toEqual({
      name: 'Acme',
      theme: blue,
    });
  });

  it('works without a storage and under StrictMode', async () => {
    const client = fakeClient();
    const { result } = renderHook(() => useBranding({ client }), {
      wrapper: StrictMode,
    });
    await waitFor(() => expect(result.current.branding).toEqual(acme(orange)));
    expect(result.current.restored).toBe(true);
  });

  it('keeps the look it has when the read fails, and says why', async () => {
    const client = fakeClient();
    const failure = new Error('offline');
    client.read.mockRejectedValue(failure);
    const storage = memory(stored({ name: 'Acme', theme: orange }));
    const { result } = render({ client, storage });
    await waitFor(() => expect(result.current.error).toBe(failure));
    expect(result.current.branding?.theme).toEqual(orange);
    client.read.mockResolvedValue(acme(blue));
    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.branding?.theme).toEqual(blue));
    expect(result.current.error).toBeNull();
  });

  it('keeps the theme when it is not known, and drops it when none is chosen', async () => {
    const client = fakeClient();
    client.read.mockResolvedValue({ ...acme(), name: 'Acme 2' });
    const storage = memory(stored({ name: 'Acme', theme: orange }));
    const { result } = render({ client, storage });
    await waitFor(() => expect(result.current.branding?.name).toBe('Acme 2'));
    expect(result.current.branding?.theme).toEqual(orange);
    client.read.mockResolvedValue(acme(null));
    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.branding?.theme).toBeNull());
    expect(JSON.parse(storage.values.get(KEY)!).theme).toBeNull();
  });

  it('never gives a theme the app refuses, read or stored', async () => {
    const client = fakeClient();
    const acceptTheme = (t: object) => !('broken' in t);
    client.read.mockResolvedValue(acme({ broken: true }));
    const good = render({
      client,
      acceptTheme,
      storage: memory(stored({ name: 'Acme', theme: orange })),
    });
    await waitFor(() =>
      expect(good.result.current.branding?.logoUrl).toBeTruthy(),
    );
    expect(good.result.current.branding?.theme).toEqual(orange);
    // An app too old for the theme can tell why nothing changes.
    expect(good.result.current.error?.message).toMatch(/theme/);

    const bad = render({
      client,
      acceptTheme,
      storage: memory(stored({ name: 'Acme', theme: { broken: true } })),
    });
    await waitFor(() =>
      expect(bad.result.current.branding?.logoUrl).toBeTruthy(),
    );
    expect(bad.result.current.branding).not.toHaveProperty('theme');
  });

  it('gives the same theme object while the theme does not change', async () => {
    const client = fakeClient();
    const { result } = render({ client });
    await waitFor(() => expect(result.current.branding).not.toBeNull());
    const { theme } = result.current.branding!;
    client.read.mockResolvedValue(acme(structuredClone(orange), 'l2'));
    act(() => result.current.refresh());
    await waitFor(() =>
      expect(result.current.branding?.logoUrl).toContain('l2'),
    );
    expect(result.current.branding!.theme).toBe(theme);
  });

  it('reads again when the app comes back, one read at a time', async () => {
    const client = fakeClient();
    let back = () => {};
    const stop = vi.fn();
    const onActive = (listener: () => void) => {
      back = listener;
      return stop;
    };
    const { result, unmount } = render({ client, onActive });
    await waitFor(() => expect(result.current.branding).not.toBeNull());
    const answer = deferred<Branding>();
    client.read.mockReturnValue(answer.promise);
    act(() => {
      back();
      back();
    });
    expect(client.read).toHaveBeenCalledTimes(2);
    // The second return came during a read that may already be old: once more.
    client.read.mockResolvedValue(acme(blue));
    await act(async () => answer.resolve(acme(orange)));
    await waitFor(() => expect(result.current.branding?.theme).toEqual(blue));
    expect(client.read).toHaveBeenCalledTimes(3);
    unmount();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('reads once more when the app came back during a read that then failed', async () => {
    const client = fakeClient();
    const suspended = deferred<Branding>();
    client.read.mockReturnValueOnce(suspended.promise);
    let back = () => {};
    const onActive = (listener: () => void) => {
      back = listener;
      return () => {};
    };
    const { result } = render({ client, onActive });
    await waitFor(() => expect(client.read).toHaveBeenCalledTimes(1));
    act(() => back());
    await act(async () => suspended.reject(new Error('suspended')));
    await waitFor(() => expect(result.current.branding?.theme).toEqual(orange));
    expect(result.current.error).toBeNull();
    expect(client.read).toHaveBeenCalledTimes(2);
  });

  it('does not read before the storage was read', async () => {
    const client = fakeClient();
    client.read.mockResolvedValue({ ...acme(), name: 'Acme 2' });
    const slow = deferred<string | null>();
    const storage = memory();
    storage.getItem.mockReturnValue(slow.promise);
    let back = () => {};
    const onActive = (listener: () => void) => {
      back = listener;
      return () => {};
    };
    const { result } = render({ client, storage, onActive });
    await act(async () => back());
    act(() => result.current.refresh());
    expect(client.read).not.toHaveBeenCalled();
    expect(result.current.restored).toBe(false);
    await act(async () =>
      slow.resolve(JSON.stringify({ name: 'Acme', theme: orange })),
    );
    await waitFor(() => expect(result.current.branding?.name).toBe('Acme 2'));
    expect(JSON.parse(storage.values.get(KEY)!).theme).toEqual(orange);
  });

  it('reads again when a web page becomes visible', async () => {
    const client = fakeClient();
    const { result } = render({ client });
    await waitFor(() => expect(result.current.branding).not.toBeNull());
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(client.read).toHaveBeenCalledTimes(2);
  });

  it("never shows another business's look", async () => {
    const storage = memory(stored({ name: 'Acme', theme: orange }));
    const first = fakeClient(A);
    const late = deferred<Branding>();
    first.read.mockReturnValue(late.promise);
    const { result, rerender } = render({ client: first, storage });
    await waitFor(() => expect(result.current.branding).not.toBeNull());
    const second = fakeClient(B);
    second.read.mockRejectedValue(new Error('offline'));
    rerender({ client: second, storage });
    expect(result.current).toMatchObject({ branding: null, restored: false });
    await waitFor(() => expect(result.current.restored).toBe(true));
    await act(async () => late.resolve(acme(orange)));
    expect(result.current.branding).toBeNull();
  });

  it.each<[string, BrandingStorage]>([
    ['holds rubbish', memory({ [KEY]: '{"theme":' })],
    ['holds something else', memory({ [KEY]: '[1]' })],
    [
      'fails',
      {
        getItem: () => Promise.reject(new Error('x')),
        setItem: () => Promise.reject(new Error('x')),
      },
    ],
    [
      'throws',
      {
        getItem: () => {
          throw new Error('x');
        },
        setItem: () => {
          throw new Error('x');
        },
      },
    ],
  ])('goes on when the storage %s', async (_what, storage) => {
    const { result } = render({ client: fakeClient(), storage });
    await waitFor(() => expect(result.current.branding).toEqual(acme(orange)));
    expect(result.current).toMatchObject({ restored: true, error: null });
  });
});
