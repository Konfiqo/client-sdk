import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

/**
 * How {@link SessionProvider} asks who is signed in and signs out. In a
 * browser use `browserSessionAdapter(createBrowserIdentity(...))` of the
 * web package; in an app, wrap your identity client.
 */
export interface SessionAdapter {
  /** The signed-in buyer, or null when signed out. Rejects on a failure. */
  whoami(): Promise<{ sub: string; cid: string } | null>;
  /** Ends the session. */
  signOut(): Promise<void>;
}

/** What {@link useSession} returns. */
export interface UseSessionResult {
  /** `loading` until the first `whoami` answers. */
  status: 'loading' | 'signedOut' | 'signedIn';
  /** The signed-in buyer's customer id, or null. */
  cid: string | null;
  /**
   * The last `whoami` failure (network, timeout), else null. A signed-in
   * session stays signed in on one; before the first answer it reads as
   * signed out.
   */
  error: Error | null;
  /** Signs out (rejects, keeping the session, when that fails). */
  signOut(): Promise<void>;
  /** Asks `whoami` again: call after a sign-in. */
  refresh(): Promise<void>;
}

/** Props of {@link SessionProvider}. */
export interface SessionProviderProps {
  /** Asks the identity service; keep it stable (create it once). */
  adapter: SessionAdapter;
  children?: ReactNode;
}

interface State {
  status: UseSessionResult['status'];
  cid: string | null;
  error: Error | null;
}

const SessionContext = createContext<UseSessionResult | null>(null);

/**
 * Holds the buyer's sign-in state for {@link useSession} and
 * `useAccount` below it. Asks `adapter.whoami()` after mount (never during
 * server rendering).
 */
export function SessionProvider({ adapter, children }: SessionProviderProps) {
  const [state, setState] = useState<State>({
    status: 'loading',
    cid: null,
    error: null,
  });
  const seq = useRef(0);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const who = await adapter.whoami();
      if (!alive.current || mine !== seq.current) return;
      setState(
        who
          ? { status: 'signedIn', cid: who.cid, error: null }
          : { status: 'signedOut', cid: null, error: null },
      );
    } catch (e) {
      if (!alive.current || mine !== seq.current) return;
      const error = e instanceof Error ? e : new Error(String(e));
      setState((s) =>
        s.status === 'signedIn'
          ? { ...s, error }
          : { status: 'signedOut', cid: null, error },
      );
    }
  }, [adapter]);

  const signOut = useCallback(async () => {
    await adapter.signOut();
    // A whoami still in flight must not sign back in.
    seq.current++;
    if (alive.current)
      setState({ status: 'signedOut', cid: null, error: null });
  }, [adapter]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    return () => {
      alive.current = false;
    };
  }, [refresh]);

  const value = useMemo(
    () => ({ ...state, signOut, refresh }),
    [state, signOut, refresh],
  );
  return createElement(SessionContext.Provider, { value }, children);
}

/**
 * The buyer's sign-in state from the nearest {@link SessionProvider}.
 *
 * @throws Error outside a `SessionProvider`.
 */
export function useSession(): UseSessionResult {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession must be used inside <SessionProvider>');
  }
  return ctx;
}

/** The session, or null outside a provider. Internal. */
export function useOptionalSession(): UseSessionResult | null {
  return useContext(SessionContext);
}
