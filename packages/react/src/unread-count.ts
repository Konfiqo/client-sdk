import {
  NOTIFICATIONS_DEVICE_UNKNOWN,
  isNotificationsError,
  type NotificationsClient,
} from '@konfiqo/client/notifications';

/** Whose count it is: a customer's `cid`, or `null` for a guest. */
export type UnreadScope = string | null;

export interface UnreadState {
  /** `undefined` until a count is asked for. */
  readonly scope: UnreadScope | undefined;
  /** `null` while it is not known. */
  readonly count: number | null;
}

/** The unread count every hook of one `NotificationsProvider` shares. */
export interface UnreadStore {
  get(): UnreadState;
  subscribe(listener: () => void): () => void;
  /** Reads once for a scope: a counter mounted later takes what is known. */
  start(scope: UnreadScope): void;
  /** Reads again when a counter has started. Never rejects. */
  refresh(): Promise<void>;
  /** A total an inbox page of `scope` told. */
  told(scope: UnreadScope, count: number | null | undefined): void;
  /** An unread item of `scope` was marked read. */
  lower(scope: UnreadScope): void;
}

export function createUnreadStore(client: NotificationsClient): UnreadStore {
  let state: UnreadState = { scope: undefined, count: null };
  // Only the newest read or change counts; an older answer is dropped.
  let seq = 0;
  const listeners = new Set<() => void>();

  function set(count: number | null): void {
    if (count === state.count) return;
    state = { ...state, count };
    for (const listener of listeners) listener();
  }

  async function refresh(): Promise<void> {
    if (state.scope === undefined) return;
    const mine = ++seq;
    try {
      const { unread } = await client.inbox({});
      if (mine === seq) set(unread ?? null);
    } catch (e) {
      const unknown =
        isNotificationsError(e) && e.code === NOTIFICATIONS_DEVICE_UNKNOWN;
      if (mine === seq && unknown) set(null);
    }
  }

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start(scope) {
      if (state.scope === scope) return;
      state = { scope, count: null };
      for (const listener of listeners) listener();
      void refresh();
    },
    refresh,
    told(scope, count) {
      if (state.scope !== scope || count == null) return;
      seq += 1;
      set(count);
    },
    lower(scope) {
      if (state.scope !== scope) return;
      if (state.count === null) return void refresh();
      // A read on its way may still have counted the item.
      seq += 1;
      set(Math.max(0, state.count - 1));
    },
  };
}
