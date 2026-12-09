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
  isLoyaltyError,
  type LoyaltyClient,
  type LoyaltyMovement,
  type LoyaltySummary,
} from '@konfiqo/client/loyalty';
import { useOptionalSession } from './use-session';

/** Props of {@link LoyaltyProvider}. */
export interface LoyaltyProviderProps {
  /** The loyalty client (`createLoyaltyClient({ session })`). */
  client: LoyaltyClient;
  /** The app. */
  children?: ReactNode;
}

const LoyaltyContext = createContext<LoyaltyClient | null>(null);

/** Makes a loyalty client available to {@link useLoyalty} and {@link useLoyaltyMovements}. */
export function LoyaltyProvider({ client, children }: LoyaltyProviderProps) {
  return (
    <LoyaltyContext.Provider value={client}>{children}</LoyaltyContext.Provider>
  );
}

/**
 * The provider's {@link LoyaltyClient}.
 *
 * @throws Error outside a `LoyaltyProvider`.
 */
export function useLoyaltyClient(): LoyaltyClient {
  const client = useContext(LoyaltyContext);
  if (!client) {
    throw new Error('useLoyaltyClient must be used inside a LoyaltyProvider');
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
  if (isLoyaltyError(e)) return e.status === 401 || e.key === 'not_signed_in';
  if (typeof e !== 'object' || e === null) return false;
  const { name, code } = e as { name?: unknown; code?: unknown };
  return name === 'IdentityError' && code === 'session_expired';
}

/** What {@link useLoyalty} returns. */
export interface UseLoyaltyResult {
  /**
   * The signed-in customer's summary; null while loading, signed out, or
   * when loyalty is not set up for this store. A customer without a loyalty
   * account has a summary (zeros, `tier: null`).
   */
  summary: LoyaltySummary | null;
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
  summary: LoyaltySummary | null;
  status: UseLoyaltyResult['status'];
  error: Error | null;
}

/**
 * The customer's loyalty summary (`client.me()`). Follows the session the
 * way `useAccount` does: read only while signed in, cleared when the
 * customer changes or signs out.
 */
export function useLoyalty(): UseLoyaltyResult {
  const client = useLoyaltyClient();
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

/** Options of {@link useLoyaltyMovements}. */
export interface UseLoyaltyMovementsOptions {
  /** Page size, 1 to 50. Default: the server's. */
  limit?: number;
}

/** What {@link useLoyaltyMovements} returns. */
export interface UseLoyaltyMovementsResult {
  /** The loaded pages, newest first, in order. */
  items: LoyaltyMovement[];
  /** As {@link UseLoyaltyResult.status}. */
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
  items: LoyaltyMovement[];
  status: UseLoyaltyMovementsResult['status'];
  error: Error | null;
  nextCursor: string | null;
  loadingMore: boolean;
}

/**
 * The customer's point history, a page at a time. Follows the session like
 * {@link useLoyalty}. A page that arrives after the customer changed, the
 * customer signed out or `refresh()` ran is dropped.
 */
export function useLoyaltyMovements(
  options: UseLoyaltyMovementsOptions = {},
): UseLoyaltyMovementsResult {
  const client = useLoyaltyClient();
  const limit = options.limit;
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
      const page = await client.movements({ limit });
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
  }, [client, gate, cid, limit]);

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
      const page = await client.movements({ limit, cursor: nextCursor });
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
  }, [client, limit]);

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
