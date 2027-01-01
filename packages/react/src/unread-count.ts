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
  /** Call when asking for an inbox page; its total is told with the answer. */
  asked(): number;
  /** The total an inbox page of `scope` told; `at` is what `asked` gave. */
  told(at: number, scope: UnreadScope, count: number | null | undefined): void;
  /** An unread item of `scope` was marked read. */
  lower(scope: UnreadScope): void;
}

export function createUnreadStore(client: NotificationsClient): UnreadStore {
  let state: UnreadState = { scope: undefined, count: null };
  // Reads and changes are numbered when they start. An answer counts when
  // nothing that started after it is known yet.
  let clock = 0;
  let known = 0;
  const listeners = new Set<() => void>();

  function set(count: number | null): void {
    if (count === state.count) return;
    state = { ...state, count };
    for (const listener of listeners) listener();
  }

  function take(at: number, count: number | null): void {
    if (at <= known) return;
    known = at;
    set(count);
  }

  async function refresh(): Promise<void> {
    if (state.scope === undefined) return;
    const at = ++clock;
    try {
      const { unread } = await client.inbox({});
      take(at, unread ?? null);
    } catch (e) {
      const unknown =
        isNotificationsError(e) && e.code === NOTIFICATIONS_DEVICE_UNKNOWN;
      if (unknown) take(at, null);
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
      known = ++clock;
      for (const listener of listeners) listener();
      void refresh();
    },
    refresh,
    asked: () => ++clock,
    told(at, scope, count) {
      if (state.scope === scope && count != null) take(at, count);
    },
    lower(scope) {
      if (state.scope !== scope) return;
      // A read on its way may still have counted the item.
      known = ++clock;
      if (state.count === null) return void refresh();
      set(Math.max(0, state.count - 1));
    },
  };
}
