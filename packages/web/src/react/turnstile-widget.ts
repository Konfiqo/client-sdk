import { useCallback, useEffect, useRef, type RefObject } from 'react';
import {
  loadTurnstile,
  renderTurnstile,
  type TurnstileWidget,
} from '@konfiqo/web';

/** Callbacks of {@link useTurnstileWidget}. */
export interface TurnstileWidgetCallbacks {
  onToken: (token: string) => void;
  onExpired?: () => void;
  onError?: (error: Error | string | undefined) => void;
}

/**
 * Renders a Turnstile widget with `renderTurnstile` into the returned
 * `ref` while `siteKey` is set, and removes it on unmount or a new key.
 * `reset()` drops the current token (`onExpired`) and gets a new one.
 * The callbacks are read at call time (no re-render needed). Internal.
 */
export function useTurnstileWidget(
  siteKey: string | null | undefined,
  callbacks: TurnstileWidgetCallbacks,
): { ref: RefObject<HTMLDivElement | null>; reset: () => void } {
  const ref = useRef<HTMLDivElement>(null);
  const widget = useRef<TurnstileWidget | null>(null);
  const latest = useRef(callbacks);
  useEffect(() => {
    latest.current = callbacks;
  });

  useEffect(() => {
    const element = ref.current;
    if (!element || !siteKey) return;
    let active = true;
    let rendered: TurnstileWidget | null = null;
    // Wait for the script first: a mount that ended meanwhile (StrictMode, a
    // quick remount) must not render at all. Turnstile refuses a second
    // widget in the same element, so the live mount would get none.
    const render = async () => {
      await loadTurnstile(element.ownerDocument);
      if (!active) return null;
      return renderTurnstile(element, siteKey, {
        onToken: (t) => latest.current.onToken(t),
        onExpired: () => latest.current.onExpired?.(),
        onError: (code) => latest.current.onError?.(code),
      });
    };
    render().then(
      (w) => {
        if (!w) return;
        if (!active) {
          w.remove();
          return;
        }
        rendered = w;
        widget.current = w;
      },
      (e: unknown) => {
        if (active)
          latest.current.onError?.(
            e instanceof Error ? e : new Error(String(e)),
          );
      },
    );
    return () => {
      active = false;
      if (rendered) {
        rendered.remove();
        if (widget.current === rendered) widget.current = null;
      }
    };
  }, [siteKey]);

  const reset = useCallback(() => {
    if (!widget.current) return;
    latest.current.onExpired?.();
    widget.current.reset();
  }, []);
  return { ref, reset };
}
