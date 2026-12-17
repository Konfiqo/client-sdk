'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  isWalletError,
  type WalletClient,
  type WalletMovement,
  type WalletSummary,
  type StartTopupParams,
  type TopupStart,
} from '@konfiqo/client/wallet';
import { useOptionalSession } from './use-session';

/** Props of {@link WalletProvider}. */
export interface WalletProviderProps {
  /** The wallet client (`createWalletClient({ session })`). */
  client: WalletClient;
  /** The app. */
  children?: ReactNode;
}

const WalletContext = createContext<WalletClient | null>(null);

/** Makes a wallet client available to {@link useWallet} and {@link useWalletMovements}. */
export function WalletProvider({ client, children }: WalletProviderProps) {
  return (
    <WalletContext.Provider value={client}>{children}</WalletContext.Provider>
  );
}

/**
 * The provider's {@link WalletClient}.
 *
 * @throws Error outside a `WalletProvider`.
 */
export function useWalletClient(): WalletClient {
  const client = useContext(WalletContext);
  if (!client) {
    throw new Error('useWalletClient must be used inside a WalletProvider');
  }
  return client;
}

function toError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e));
}

/**
 * Status after an error that is not a sign-out: a customer who was signed in stays so (a
 * null summary or an empty list are valid data); from `loading`, a signed-in
 * session gate decides, and without a SessionProvider the read gave no proof.
 */
function errorStatus(
  prev: 'loading' | 'signedOut' | 'signedIn',
  gate: string,
): 'signedOut' | 'signedIn' {
  if (prev === 'signedIn') return 'signedIn';
  return prev === 'loading' && gate === 'signedIn' ? 'signedIn' : 'signedOut';
}

/**
 * Whether `e` means the customer is not signed in: a 401 from the gateway,
 * the client's local `not_signed_in` (no tokens), or the session's
 * `IdentityError` `session_expired` (identity refused the refresh). The
 * IdentityError is recognised by `name` and `code`, not `instanceof`, so an
 * error from another copy of `@konfiqo/client` counts too.
 */
function isSignedOut(e: unknown): boolean {
  if (isWalletError(e)) return e.status === 401 || e.key === 'not_signed_in';
  if (typeof e !== 'object' || e === null) return false;
  const { name, code } = e as { name?: unknown; code?: unknown };
  return name === 'IdentityError' && code === 'session_expired';
}

/** What {@link useWallet} returns. */
export interface UseWalletResult {
  /**
   * The signed-in customer's wallet; null while loading or signed out. A
   * customer without a wallet has a summary with zeros. A store without a
   * wallet sets `error` (a `WalletError`, code `190103001`).
   */
  summary: WalletSummary | null;
  /**
   * `loading` until the first read answers; `signedOut` when the read finds
   * no signed-in customer (a 401, `not_signed_in`, or the session's
   * `session_expired`). Under a `SessionProvider` it follows `useSession()`
   * (no read while signed out).
   */
  status: 'loading' | 'signedOut' | 'signedIn';
  /** The last read's other error; the last summary is kept. */
  error: Error | null;
  /** Reads the summary again. */
  refresh(): Promise<void>;
}

interface SummaryState {
  summary: WalletSummary | null;
  status: UseWalletResult['status'];
  error: Error | null;
}

/**
 * The customer's wallet (`client.me()`). Follows the session the
 * way `useAccount` does: read only while signed in, cleared when the
 * customer changes or signs out.
 */
export function useWallet(): UseWalletResult {
  const client = useWalletClient();
  const [state, setState] = useState<SummaryState>({
    summary: null,
    status: 'loading',
    error: null,
  });
  const seq = useRef(0);
  const alive = useRef(true);
  const session = useOptionalSession();
  const gate = session ? session.status : 'any';
  const cid = session?.cid ?? null;
  const readFor = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    if (gate === 'loading') return;
    if (gate === 'signedOut') {
      readFor.current = null;
      setState({ summary: null, status: 'signedOut', error: null });
      return;
    }
    if (gate === 'signedIn' && readFor.current !== cid) {
      readFor.current = cid;
      setState({ summary: null, status: 'loading', error: null });
    }
    try {
      const summary = await client.me();
      if (!alive.current || mine !== seq.current) return;
      setState({ summary, status: 'signedIn', error: null });
    } catch (e) {
      if (!alive.current || mine !== seq.current) return;
      if (isSignedOut(e)) {
        setState({ summary: null, status: 'signedOut', error: null });
        return;
      }
      const error = toError(e);
      setState((s) => ({
        summary: s.summary,
        status: errorStatus(s.status, gate),
        error,
      }));
    }
  }, [client, gate, cid]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    return () => {
      alive.current = false;
    };
  }, [refresh]);

  return { ...state, refresh };
}

/** Options of {@link useWalletMovements}. */
export interface UseWalletMovementsOptions {
  /** Page size, 1 to 50. Default: the server's. */
  limit?: number;
  /** Only movements of this type. */
  type?: string;
  /** Only movements at or after this instant (RFC 3339). */
  from?: string;
  /** Only movements before or at this instant (RFC 3339). */
  to?: string;
}

/** What {@link useWalletMovements} returns. */
export interface UseWalletMovementsResult {
  /** The loaded pages, newest first, in order. */
  items: WalletMovement[];
  /** As {@link UseWalletResult.status}. */
  status: 'loading' | 'signedOut' | 'signedIn';
  /** The last read's error when it was not a sign-out; the items are kept. */
  error: Error | null;
  /** Whether another page can be loaded. */
  hasMore: boolean;
  /** A `loadMore()` is in flight. */
  loadingMore: boolean;
  /** Loads the next page and appends it; a no-op without one. */
  loadMore(): Promise<void>;
  /** Reloads the first page and replaces the list. */
  refresh(): Promise<void>;
}

interface MovementsState {
  items: WalletMovement[];
  status: UseWalletMovementsResult['status'];
  error: Error | null;
  nextCursor: string | null;
  loadingMore: boolean;
}

/**
 * The customer's wallet history, a page at a time. Follows the session like
 * {@link useWallet}. A page that arrives after the customer changed, the
 * customer signed out or `refresh()` ran is dropped.
 */
export function useWalletMovements(
  options: UseWalletMovementsOptions = {},
): UseWalletMovementsResult {
  const client = useWalletClient();
  const { limit, type, from, to } = options;
  const [state, setState] = useState<MovementsState>({
    items: [],
    status: 'loading',
    error: null,
    nextCursor: null,
    loadingMore: false,
  });
  const stateRef = useRef(state);
  stateRef.current = state;
  const seq = useRef(0);
  const alive = useRef(true);
  const busy = useRef(false);
  // A first-page read is in flight: loadMore would use a stale cursor.
  const refreshing = useRef(false);
  const session = useOptionalSession();
  const gate = session ? session.status : 'any';
  const cid = session?.cid ?? null;
  const readFor = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    busy.current = false;
    refreshing.current = false;
    if (gate === 'loading') return;
    if (gate === 'signedOut') {
      readFor.current = null;
      setState({
        items: [],
        status: 'signedOut',
        error: null,
        nextCursor: null,
        loadingMore: false,
      });
      return;
    }
    if (gate === 'signedIn' && readFor.current !== cid) {
      readFor.current = cid;
      setState({
        items: [],
        status: 'loading',
        error: null,
        nextCursor: null,
        loadingMore: false,
      });
    } else {
      setState((s) => (s.loadingMore ? { ...s, loadingMore: false } : s));
    }
    refreshing.current = true;
    try {
      const page = await client.movements({ limit, type, from, to });
      if (!alive.current || mine !== seq.current) return;
      refreshing.current = false;
      setState({
        items: page.items,
        status: 'signedIn',
        error: null,
        nextCursor: page.nextCursor,
        loadingMore: false,
      });
    } catch (e) {
      if (!alive.current || mine !== seq.current) return;
      refreshing.current = false;
      if (isSignedOut(e)) {
        setState({
          items: [],
          status: 'signedOut',
          error: null,
          nextCursor: null,
          loadingMore: false,
        });
        return;
      }
      const error = toError(e);
      setState((s) => ({
        ...s,
        status: errorStatus(s.status, gate),
        error,
      }));
    }
  }, [client, gate, cid, limit, type, from, to]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    return () => {
      alive.current = false;
    };
  }, [refresh]);

  const loadMore = useCallback(async () => {
    const { nextCursor, status } = stateRef.current;
    if (
      !nextCursor ||
      status !== 'signedIn' ||
      busy.current ||
      refreshing.current
    ) {
      return;
    }
    const mine = seq.current;
    busy.current = true;
    setState((s) => ({ ...s, loadingMore: true }));
    try {
      const page = await client.movements({
        limit,
        type,
        from,
        to,
        cursor: nextCursor,
      });
      if (!alive.current || mine !== seq.current) return;
      busy.current = false;
      if (stateRef.current.nextCursor !== nextCursor) return;
      setState((s) => ({
        items: [...s.items, ...page.items],
        status: 'signedIn',
        error: null,
        nextCursor: page.nextCursor,
        loadingMore: false,
      }));
    } catch (e) {
      if (!alive.current || mine !== seq.current) return;
      busy.current = false;
      if (isSignedOut(e)) {
        setState({
          items: [],
          status: 'signedOut',
          error: null,
          nextCursor: null,
          loadingMore: false,
        });
        return;
      }
      const error = toError(e);
      setState((s) => ({ ...s, error, loadingMore: false }));
    }
  }, [client, limit, type, from, to]);

  return {
    items: state.items,
    status: state.status,
    error: state.error,
    hasMore: state.nextCursor !== null,
    loadingMore: state.loadingMore,
    loadMore,
    refresh,
  };
}

/** What {@link useWalletTopup} returns. */
export interface UseWalletTopupResult {
  /**
   * Starts a card top-up and resolves the payment page to open (`url` or
   * `embed`); also kept in `result`. Rejects with the client's error, which
   * is also kept in `error`. The Idempotency-Key is generated per `start`
   * unless given.
   */
  start(params: StartTopupParams): Promise<TopupStart>;
  /** The last successful start; null before one or after `reset()`. */
  result: TopupStart | null;
  /** A `start()` is in flight. */
  pending: boolean;
  /** The last start's error; cleared by the next `start()` or `reset()`. */
  error: Error | null;
  /** Clears `result` and `error`. */
  reset(): void;
}

/**
 * Starts a top-up (`client.startTopup`). After the customer returns from the
 * payment page, read `client.topup(id)` or refresh {@link useWallet}.
 */
export function useWalletTopup(): UseWalletTopupResult {
  const client = useWalletClient();
  const [state, setState] = useState<{
    result: TopupStart | null;
    pending: boolean;
    error: Error | null;
  }>({ result: null, pending: false, error: null });
  const alive = useRef(true);
  const seq = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const run = useCallback(
    async (params: StartTopupParams) => {
      const mine = ++seq.current;
      setState((s) => ({ ...s, pending: true, error: null }));
      try {
        const result = await client.startTopup(params);
        if (alive.current && mine === seq.current) {
          setState({ result, pending: false, error: null });
        }
        return result;
      } catch (e) {
        if (alive.current && mine === seq.current) {
          setState((s) => ({ ...s, pending: false, error: toError(e) }));
        }
        throw e;
      }
    },
    [client],
  );

  // The start in flight: a second `start` (a double tap) shares it, so one
  // Idempotency-Key and one top-up.
  const inFlight = useRef<Promise<TopupStart> | null>(null);

  const start = useCallback(
    (params: StartTopupParams): Promise<TopupStart> => {
      if (inFlight.current) return inFlight.current;
      const p = run(params).finally(() => {
        if (inFlight.current === p) inFlight.current = null;
      });
      inFlight.current = p;
      return p;
    },
    [run],
  );

  const reset = useCallback(() => {
    seq.current++;
    setState({ result: null, pending: false, error: null });
  }, []);

  return { ...state, start, reset };
}
