import { forwardRef, useImperativeHandle, type HTMLAttributes } from 'react';
import { useTurnstileWidget } from './turnstile-widget';

/** Props of {@link SignInChallenge}. */
export interface SignInChallengeProps extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children' | 'onError'
> {
  /**
   * The Turnstile site key of the login flow
   * (`(await identity.start()).challenge.siteKey`). Null / empty renders
   * an empty `<div>`.
   */
  siteKey: string | null | undefined;
  /** A token is ready: pass it to `identity.requestCode(flow, email, token)`. */
  onToken: (token: string) => void;
  /**
   * The current token can no longer be used: it expired, or the widget
   * was reset. Drop it; a new one follows.
   */
  onExpired?: () => void;
  /** The widget failed to load or render. */
  onError?: (error: Error | string | undefined) => void;
}

/** Imperative handle of {@link SignInChallenge} (via `ref`). */
export interface SignInChallengeHandle {
  /** Gets a new token (the current one is dropped: `onExpired` is called). */
  reset(): void;
}

/**
 * Renders the sign-in challenge (Cloudflare Turnstile) of a browser login
 * flow with the SDK's `renderTurnstile`. Tokens are single-use: after a
 * code request (sent or refused), call `ref.current.reset()` before the
 * buyer asks for another code. The widget is removed on unmount.
 */
export const SignInChallenge = forwardRef<
  SignInChallengeHandle,
  SignInChallengeProps
>(function SignInChallenge(
  { siteKey, onToken, onExpired, onError, ...divProps },
  handle,
) {
  const { ref, reset } = useTurnstileWidget(siteKey, {
    onToken,
    onExpired,
    onError,
  });
  useImperativeHandle(handle, () => ({ reset }), [reset]);
  return <div {...divProps} ref={ref} />;
});
