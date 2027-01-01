'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  NOTIFICATIONS_DEVICE_UNKNOWN,
  NOTIFICATIONS_INBOX_PAGE_SIZE,
  isNotificationsError,
  type NotificationsClient,
  type NotificationsConsents,
  type NotificationsConsentsPatch,
  type NotificationsInboxItem,
  type NotificationsTopic,
} from '@konfiqo/client/notifications';
import { useOptionalSession } from './use-session';
import { createUnreadStore, type UnreadStore } from './unread-count';

/** Props of {@link NotificationsProvider}. */
export interface NotificationsProviderProps {
  /**
   * The notifications client
   * (`createNotificationsClient({ session, clientId, deviceStore })`).
   */
  client: NotificationsClient;
  /** The app. */
  children?: ReactNode;
}

const NotificationsContext = createContext<NotificationsClient | null>(null);
const UnreadContext = createContext<UnreadStore | null>(null);

/**
 * Makes a notifications client available to {@link useInbox},
 * {@link useUnreadCount}, {@link useTopics} and {@link useMessageConsents}.
 */
export function NotificationsProvider({
  client,
  children,
}: NotificationsProviderProps) {
  const unread = useMemo(() => createUnreadStore(client), [client]);
  return (
    <NotificationsContext.Provider value={client}>
      <UnreadContext.Provider value={unread}>{children}</UnreadContext.Provider>
    </NotificationsContext.Provider>
  );
}

/**
 * The provider's {@link NotificationsClient}.
 *
 * @throws Error outside a `NotificationsProvider`.
 */
export function useNotificationsClient(): NotificationsClient {
  const client = useContext(NotificationsContext);
  if (!client) {
    throw new Error(
      'useNotificationsClient must be used inside a NotificationsProvider',
    );
  }
  return client;
}

function useUnreadStore(): UnreadStore {
  useNotificationsClient(); // the one error of a missing provider
  return useContext(UnreadContext) as UnreadStore;
}

function toError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e));
}

/** The device is not registered (or no longer known): register it. */
function isDeviceUnknown(e: unknown): boolean {
  return isNotificationsError(e) && e.code === NOTIFICATIONS_DEVICE_UNKNOWN;
}

/**
 * Whether `e` means the customer is not signed in: a 401 from the gateway,
 * the client's local `not_signed_in`, or the session's `IdentityError`
 * `session_expired`. The IdentityError is recognised by `name` and `code`,
 * not `instanceof`, so an error from another copy of `@konfiqo/client`
 * counts too.
 */
function isSignedOut(e: unknown): boolean {
  if (isNotificationsError(e)) {
    return e.status === 401 || e.key === 'not_signed_in';
  }
  if (typeof e !== 'object' || e === null) return false;
  const { name, code } = e as { name?: unknown; code?: unknown };
  return name === 'IdentityError' && code === 'session_expired';
}

/**
 * Status of the device hooks: `loading` until the first read answers;
 * `unregistered` when the service does not know this device (register it,
 * then call `refresh()`); `ready` after a read answered.
 */
export type NotificationsDeviceStatus = 'loading' | 'ready' | 'unregistered';

/** What {@link useInbox} returns. */
export interface UseInboxResult {
  /** The loaded pages, newest first. */
  items: NotificationsInboxItem[];
  status: NotificationsDeviceStatus;
  /** The last read's error (not `device_unknown`); the items are kept. */
  error: Error | null;
  /** Whether another page can be loaded. */
  hasMore: boolean;
  /** A `loadMore()` is in flight. */
  loadingMore: boolean;
  /** Loads the page before the last item and appends it; a no-op without one. */
  loadMore(): Promise<void>;
  /** Reloads the first page and replaces the list. */
  refresh(): Promise<void>;
  /** Marks an item read, then shows it read. Rejects with the client's error. */
  markRead(id: string): Promise<void>;
}

interface InboxState {
  items: NotificationsInboxItem[];
  status: NotificationsDeviceStatus;
  error: Error | null;
  hasMore: boolean;
  loadingMore: boolean;
}

const INBOX_LOADING: InboxState = {
  items: [],
  status: 'loading',
  error: null,
  hasMore: false,
  loadingMore: false,
};

/**
 * This device's inbox, a page at a time (`before` = the last item's `at`).
 * Guests see the items of their subscribed topics; a signed-in customer
 * also sees their own (once the device is linked with `client.refresh()`).
 * Under a `SessionProvider` it waits for the session and, when the customer
 * changes or signs out, clears the list and reads again. A page that
 * arrives after that, or after `refresh()`, is dropped.
 */
export function useInbox(): UseInboxResult {
  const client = useNotificationsClient();
  const unread = useUnreadStore();
  const [state, setState] = useState<InboxState>(INBOX_LOADING);
  const stateRef = useRef(state);
  stateRef.current = state;
  const seq = useRef(0);
  const alive = useRef(true);
  const busy = useRef(false);
  // A first-page read is in flight: loadMore would read past a stale item.
  const refreshing = useRef(false);
  const session = useOptionalSession();
  const gate = session ? session.status : 'any';
  const cid = session?.cid ?? null;
  const readFor = useRef<string | null | undefined>(undefined);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    busy.current = false;
    refreshing.current = false;
    if (gate === 'loading') return;
    if (readFor.current !== cid) {
      readFor.current = cid;
      setState(INBOX_LOADING);
    } else {
      setState((s) => (s.loadingMore ? { ...s, loadingMore: false } : s));
    }
    refreshing.current = true;
    try {
      const asked = unread.asked();
      const page = await client.inbox({});
      if (!alive.current || mine !== seq.current) return;
      refreshing.current = false;
      unread.told(asked, cid, page.unread);
      setState({
        items: page.items,
        status: 'ready',
        error: null,
        hasMore: page.items.length >= NOTIFICATIONS_INBOX_PAGE_SIZE,
        loadingMore: false,
      });
    } catch (e) {
      if (!alive.current || mine !== seq.current) return;
      refreshing.current = false;
      if (isDeviceUnknown(e)) {
        setState({ ...INBOX_LOADING, status: 'unregistered' });
        return;
      }
      const error = toError(e);
      setState((s) => ({
        ...s,
        status: s.status === 'loading' ? 'ready' : s.status,
        error,
      }));
    }
  }, [client, unread, gate, cid]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    return () => {
      alive.current = false;
    };
  }, [refresh]);

  const loadMore = useCallback(async () => {
    const { items, hasMore, status } = stateRef.current;
    const last = items[items.length - 1];
    if (
      !last ||
      !hasMore ||
      status !== 'ready' ||
      busy.current ||
      refreshing.current
    ) {
      return;
    }
    const mine = seq.current;
    busy.current = true;
    setState((s) => ({ ...s, loadingMore: true }));
    try {
      const asked = unread.asked();
      const page = await client.inbox({ before: last.at });
      if (!alive.current || mine !== seq.current) return;
      busy.current = false;
      unread.told(asked, cid, page.unread);
      const now = stateRef.current.items;
      if (now[now.length - 1] !== last) return;
      setState((s) => ({
        items: [...s.items, ...page.items],
        status: 'ready',
        error: null,
        hasMore: page.items.length >= NOTIFICATIONS_INBOX_PAGE_SIZE,
        loadingMore: false,
      }));
    } catch (e) {
      if (!alive.current || mine !== seq.current) return;
      busy.current = false;
      if (isDeviceUnknown(e)) {
        setState({ ...INBOX_LOADING, status: 'unregistered' });
        return;
      }
      const error = toError(e);
      setState((s) => ({ ...s, error, loadingMore: false }));
    }
  }, [client, unread, cid]);

  const markRead = useCallback(
    async (id: string) => {
      await client.markRead(id);
      const read = (items: NotificationsInboxItem[]) =>
        items.map((i) => (i.id === id && !i.read ? { ...i, read: true } : i));
      const shown = stateRef.current;
      if (shown.items.some((i) => i.id === id && !i.read)) {
        // Now, not at the next render: marked twice, it counts once.
        stateRef.current = { ...shown, items: read(shown.items) };
        unread.lower(cid);
      }
      if (!alive.current) return;
      setState((s) => ({ ...s, items: read(s.items) }));
    },
    [client, unread, cid],
  );

  return { ...state, loadMore, refresh, markRead };
}

/** What {@link useUnreadCount} returns. */
export interface UseUnreadCountResult {
  /**
   * How many items of this device's inbox are unread; `null` while it is not
   * known (before the first answer, for a device that is not registered, and
   * from a service that does not send it).
   */
  count: number | null;
  /** Reads it again. Does not reject: a failed read leaves the count. */
  refresh(): Promise<void>;
}

/**
 * The unread count for a bell or a badge. Every use under one
 * `NotificationsProvider` shares it, and so does {@link useInbox}: a page it
 * reads and an item it marks read change the count. Under a
 * `SessionProvider` it waits for the session and is read again when the
 * customer changes or signs out.
 */
export function useUnreadCount(): UseUnreadCountResult {
  const store = useUnreadStore();
  const session = useOptionalSession();
  const waiting = session?.status === 'loading';
  const cid = session?.cid ?? null;
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  useEffect(() => {
    if (!waiting) store.start(cid);
  }, [store, waiting, cid]);
  return {
    // Never the count of the customer before.
    count: !waiting && state.scope === cid ? state.count : null,
    refresh: store.refresh,
  };
}

/** What {@link useTopics} returns. */
export interface UseTopicsResult {
  /** The store's active topics and whether this device is subscribed. */
  topics: NotificationsTopic[];
  status: NotificationsDeviceStatus;
  /** The last read's error (not `device_unknown`); the topics are kept. */
  error: Error | null;
  /** Reads the topics again. */
  refresh(): Promise<void>;
  /**
   * Makes the subscriptions exactly `keys`, then shows them. Rejects with
   * the client's error (for example `unknown_topic`) and keeps the topics.
   */
  setTopics(keys: string[]): Promise<void>;
}

interface TopicsState {
  topics: NotificationsTopic[];
  status: NotificationsDeviceStatus;
  error: Error | null;
}

/** This device's topics and subscriptions (guest or signed in). */
export function useTopics(): UseTopicsResult {
  const client = useNotificationsClient();
  const unread = useUnreadStore();
  const [state, setState] = useState<TopicsState>({
    topics: [],
    status: 'loading',
    error: null,
  });
  const seq = useRef(0);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const topics = await client.topics();
      if (!alive.current || mine !== seq.current) return;
      setState({ topics, status: 'ready', error: null });
    } catch (e) {
      if (!alive.current || mine !== seq.current) return;
      if (isDeviceUnknown(e)) {
        setState({ topics: [], status: 'unregistered', error: null });
        return;
      }
      const error = toError(e);
      setState((s) => ({
        ...s,
        status: s.status === 'loading' ? 'ready' : s.status,
        error,
      }));
    }
  }, [client]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    return () => {
      alive.current = false;
    };
  }, [refresh]);

  const setTopics = useCallback(
    async (keys: string[]) => {
      await client.setTopics(keys);
      // Other topics, other items to count.
      void unread.refresh();
      if (!alive.current) return;
      // A read in flight would show the old subscriptions.
      ++seq.current;
      const on = new Set(keys);
      setState((s) => ({
        ...s,
        topics: s.topics.map((t) => ({ ...t, subscribed: on.has(t.key) })),
      }));
    },
    [client, unread],
  );

  return { ...state, refresh, setTopics };
}

/** What {@link useMessageConsents} returns. */
export interface UseMessageConsentsResult {
  /** The signed-in customer's consent per channel; null while loading or signed out. */
  consents: NotificationsConsents | null;
  /**
   * `loading` until the first read answers; `signedOut` when there is no
   * signed-in customer (a 401, `not_signed_in`, or the session's
   * `session_expired`). Under a `SessionProvider` it follows `useSession()`
   * (no read while signed out).
   */
  status: 'loading' | 'signedOut' | 'signedIn';
  /** The last read's other error; the last consents are kept. */
  error: Error | null;
  /** Reads the consents again. */
  refresh(): Promise<void>;
  /**
   * Grants (`true`) or withdraws (`false`) per channel and shows the state
   * the service answers. Rejects with the client's error.
   */
  update(patch: NotificationsConsentsPatch): Promise<NotificationsConsents>;
}

interface ConsentsState {
  consents: NotificationsConsents | null;
  status: UseMessageConsentsResult['status'];
  error: Error | null;
}

/**
 * The signed-in customer's marketing consent per channel
 * (`client.consents()`). Follows the session like `useLoyalty`: read only
 * while signed in, cleared when the customer changes or signs out.
 */
export function useMessageConsents(): UseMessageConsentsResult {
  const client = useNotificationsClient();
  const [state, setState] = useState<ConsentsState>({
    consents: null,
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
      setState({ consents: null, status: 'signedOut', error: null });
      return;
    }
    if (gate === 'signedIn' && readFor.current !== cid) {
      readFor.current = cid;
      setState({ consents: null, status: 'loading', error: null });
    }
    try {
      const consents = await client.consents();
      if (!alive.current || mine !== seq.current) return;
      setState({ consents, status: 'signedIn', error: null });
    } catch (e) {
      if (!alive.current || mine !== seq.current) return;
      if (isSignedOut(e)) {
        setState({ consents: null, status: 'signedOut', error: null });
        return;
      }
      const error = toError(e);
      setState((s) => ({
        consents: s.consents,
        status:
          s.status === 'signedIn' ||
          (s.status === 'loading' && gate === 'signedIn')
            ? 'signedIn'
            : 'signedOut',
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

  const update = useCallback(
    async (patch: NotificationsConsentsPatch) => {
      const consents = await client.setConsents(patch);
      if (alive.current) {
        // A read in flight would show the state before the change.
        ++seq.current;
        setState({ consents, status: 'signedIn', error: null });
      }
      return consents;
    },
    [client],
  );

  return { ...state, refresh, update };
}
