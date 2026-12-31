'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Branding,
  BrandingClient,
  BrandingTheme,
} from '@konfiqo/client/branding';

/**
 * Where the last seen look is kept: the shape of `localStorage` and of
 * React Native's AsyncStorage. The look is public, so it needs no secure
 * store.
 */
export interface BrandingStorage {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void | Promise<void>;
}

/** Options of {@link useBranding}. */
export interface UseBrandingOptions {
  /** The branding client (`createBrandingClient({ clientId })`). */
  client: BrandingClient;
  /** Keeps the last seen name and theme for the next start. */
  storage?: BrandingStorage;
  /**
   * Whether the app can use this theme, for example
   * `(t) => validateThemeDocument(t).ok` of `@konfiqo/theme`. A refused theme
   * counts as not known: the one in use stays.
   */
  acceptTheme?: (theme: BrandingTheme) => boolean;
  /**
   * Calls `listener` whenever the app comes back to the front and returns
   * the unsubscribe; the look is then read again. Default: a web page
   * becoming visible. On React Native pass one over `AppState`.
   */
  onActive?: (listener: () => void) => () => void;
}

/** What {@link useBranding} returns. */
export interface UseBrandingResult {
  /**
   * The look in use: the last seen one, then the one just read. `null` before
   * the storage was read and while nothing is known. `theme` is `null` when
   * the business chose none and absent when it is not known: the app then
   * uses its own. The same theme is the same object.
   */
  branding: Branding | null;
  /**
   * The storage was read (it does not wait for the network). Keep the splash
   * screen until then, so that the app opens in the last seen colours.
   */
  restored: boolean;
  /**
   * Why the last read failed, or that `acceptTheme` refused its theme, or
   * `null`; the look in use stays.
   */
  error: Error | null;
  /** Reads the look again. */
  refresh(): void;
}

interface State {
  client: BrandingClient;
  branding: Branding | null;
  restored: boolean;
  error: Error | null;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** The stored look, or `null` for none or an unreadable one. */
function parse(text: string | null): Branding | null {
  let value: unknown;
  try {
    value = text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(value)) return null;
  const { name, theme } = value;
  return {
    name: typeof name === 'string' ? name : null,
    // Its signed address has ended by now, so it was not stored.
    logoUrl: null,
    ...(theme === null || isObject(theme) ? { theme } : {}),
  };
}

/** `next` after `last`: a theme that is not known, or refused, is the last one. */
function follow(
  last: Branding | null,
  next: Branding,
  accept: UseBrandingOptions['acceptTheme'],
): Branding {
  const { theme, ...rest } = next;
  const known =
    theme === null || (theme !== undefined && (accept?.(theme) ?? true));
  const kept = !known || same(theme, last?.theme) ? last?.theme : theme;
  return kept === undefined ? rest : { ...rest, theme: kept };
}

/** Calls `listener` when the page becomes visible; nothing without a page. */
function onPageVisible(listener: () => void): () => void {
  if (typeof document === 'undefined' || !document.addEventListener) {
    return () => {};
  }
  const changed = () => {
    if (document.visibilityState === 'visible') listener();
  };
  document.addEventListener('visibilitychange', changed);
  return () => document.removeEventListener('visibilitychange', changed);
}

/**
 * The name, logo and theme of the app's business: opens with the last seen
 * look, reads the current one in the background and again each time the app
 * comes back to the front. A failed read changes nothing.
 */
export function useBranding(options: UseBrandingOptions): UseBrandingResult {
  const { client } = options;
  const [state, setState] = useState<State>({
    client,
    branding: null,
    restored: false,
    error: null,
  });
  // Inline options do not start over: the latest ones are read when needed.
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });
  const readAgain = useRef<() => void>(() => {});

  useEffect(() => {
    const key = `konfiqo.branding.${client.clientId}`;
    const controller = new AbortController();
    const { signal } = controller;
    let branding: Branding | null = null;
    // Not before the storage was read: what is known must not be forgotten.
    let reading = true;
    let again = false;

    const show = (error: Error | null) =>
      setState({ client, branding, restored: true, error });

    const keep = async (text: string) => {
      try {
        await latest.current.storage?.setItem(key, text);
      } catch {
        // The next start then opens with an older look.
      }
    };

    const read = async () => {
      if (reading) {
        // The running one may have started before the app was left.
        again = true;
        return;
      }
      reading = true;
      again = false;
      try {
        const next = await client.read({ signal });
        if (signal.aborted) return;
        const accept = latest.current.acceptTheme;
        const refused = !!next.theme && !(accept?.(next.theme) ?? true);
        branding = follow(branding, next, accept);
        show(refused ? new Error('The app cannot use this theme') : null);
        void keep(
          JSON.stringify({ name: branding.name, theme: branding.theme }),
        );
      } catch (e) {
        if (signal.aborted) return;
        show(e instanceof Error ? e : new Error(String(e)));
      } finally {
        reading = false;
        if (again && !signal.aborted) void read();
      }
    };

    const start = async () => {
      let text: string | null = null;
      try {
        text = (await latest.current.storage?.getItem(key)) ?? null;
      } catch {
        // As if nothing was stored.
      }
      if (signal.aborted) return;
      const last = parse(text);
      if (last) branding = follow(null, last, latest.current.acceptTheme);
      show(null);
      reading = false;
      await read();
    };

    void start();
    readAgain.current = () => void read();
    const stop = (latest.current.onActive ?? onPageVisible)(() => void read());
    return () => {
      controller.abort();
      stop();
    };
  }, [client]);

  const refresh = useCallback(() => readAgain.current(), []);
  // Until the effect runs for a new client, do not show the old one's look.
  const { branding, restored, error } =
    state.client === client
      ? state
      : { branding: null, restored: false, error: null };
  return { branding, restored, error, refresh };
}
