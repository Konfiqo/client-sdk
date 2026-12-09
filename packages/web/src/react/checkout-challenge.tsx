import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type HTMLAttributes,
} from 'react';
import { useCheckoutAttempts } from '@konfiqo/client-react';
import { useTurnstileWidget } from './turnstile-widget';

/** Props of {@link CheckoutChallenge}. */
export interface CheckoutChallengeProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onError'
> {
  /**
   * The store's Turnstile site key (`store.checkoutChallenge?.siteKey`).
   * Null / empty renders an empty `<div>` (the store has no challenge).
   */
  siteKey: string | null | undefined;
  /** A token is ready: pass it to `checkout({ agreementsHash, turnstileToken })`. */
  onToken: (token: string) => void;
  /**
   * The current token can no longer be used: it expired, or a checkout
   * consumed it and the widget was reset. Drop it; a new one follows.
   */
  onExpired?: () => void;
  /** The widget failed to load or render. */
  onError?: (error: Error | string | undefined) => void;
}

/** Imperative handle of {@link CheckoutChallenge} (via `ref`). */
export interface CheckoutChallengeHandle {
  /** Gets a new token (the current one is dropped: `onExpired` is called). */
  reset(): void;
}

/**
 * Renders the store's checkout challenge (Cloudflare Turnstile) with the
 * SDK's `renderTurnstile`. Tokens are single-use: under a
 * `StorefrontProvider` the widget resets itself after every checkout
 * attempt of `useCheckout()`; call `ref.current.reset()` to reset it
 * yourself. The widget is removed on unmount.
 */
export const CheckoutChallenge = forwardRef<
  CheckoutChallengeHandle,
  CheckoutChallengeProps
>(function CheckoutChallenge(
  { siteKey, onToken, onExpired, onError, ...divProps },
  handle,
) {
  const { ref, reset } = useTurnstileWidget(siteKey, {
    onToken,
    onExpired,
    onError,
  });
  useImperativeHandle(handle, () => ({ reset }), [reset]);

  // Tokens are single-use: every settled checkout consumed (or rejected)
  // the current one.
  const attempts = useCheckoutAttempts();
  const seen = useRef(attempts);
  useEffect(() => {
    if (attempts === seen.current) return;
    seen.current = attempts;
    reset();
  });

  return <div {...divProps} ref={ref} />;
});
