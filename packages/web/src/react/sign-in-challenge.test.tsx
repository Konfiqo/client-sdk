import { StrictMode, createRef } from 'react';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider, useSession } from '@konfiqo/client-react';
import type { TurnstileApi } from '@konfiqo/web';
import { browserSessionAdapter } from './browser-session';
import {
  SignInChallenge,
  type SignInChallengeHandle,
} from './sign-in-challenge';

type Win = Window & { turnstile?: TurnstileApi };
const win = window as Win;
let fake: {
  render: ReturnType<typeof vi.fn>;
  reset: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  fake = { render: vi.fn(() => 'w-1'), reset: vi.fn(), remove: vi.fn() };
  win.turnstile = fake as unknown as TurnstileApi;
});
afterEach(() => {
  delete win.turnstile;
});

const flush = () => act(async () => {});

describe('SignInChallenge', () => {
  it('renders the widget with the site key, passes tokens, resets and removes', async () => {
    const onToken = vi.fn();
    const onExpired = vi.fn();
    const ref = createRef<SignInChallengeHandle>();
    const { container, unmount } = render(
      <SignInChallenge
        ref={ref}
        siteKey="1x00000000000000000000AA"
        onToken={onToken}
        onExpired={onExpired}
        className="challenge"
      />,
    );
    await flush();
    expect(fake.render).toHaveBeenCalledTimes(1);
    const [el, params] = fake.render.mock.calls[0]! as [
      HTMLElement,
      { sitekey: string; callback: (t: string) => void },
    ];
    expect(el).toBe(container.firstChild);
    expect(el.className).toBe('challenge');
    expect(params.sitekey).toBe('1x00000000000000000000AA');
    params.callback('tok-1');
    expect(onToken).toHaveBeenCalledWith('tok-1');
    act(() => ref.current!.reset());
    expect(onExpired).toHaveBeenCalledTimes(1);
    expect(fake.reset).toHaveBeenCalledWith('w-1');
    unmount();
    expect(fake.remove).toHaveBeenCalledWith('w-1');
  });

  it('renders once when the effect is mounted twice (StrictMode, a quick remount)', async () => {
    // Cloudflare rejects a second render into a container that has a widget.
    fake.render.mockImplementationOnce(() => 'w-1');
    fake.render.mockImplementation(() => undefined);
    const onError = vi.fn();
    const onToken = vi.fn();
    render(
      <StrictMode>
        <SignInChallenge
          siteKey="1x00000000000000000000AA"
          onToken={onToken}
          onError={onError}
        />
      </StrictMode>,
    );
    await flush();
    expect(fake.render).toHaveBeenCalledTimes(1);
    expect(fake.remove).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    const [, params] = fake.render.mock.calls[0]! as [
      HTMLElement,
      { callback: (t: string) => void },
    ];
    params.callback('tok-1');
    expect(onToken).toHaveBeenCalledWith('tok-1');
  });

  it('renders nothing without a site key', async () => {
    render(<SignInChallenge siteKey={null} onToken={() => {}} />);
    await flush();
    expect(fake.render).not.toHaveBeenCalled();
  });
});

describe('browserSessionAdapter', () => {
  it('drives a SessionProvider from the browser identity', async () => {
    const identity = {
      whoami: vi.fn(async () => ({ sub: 'u-1', cid: 'c-1' })),
      signOut: vi.fn(async () => {}),
    };
    const adapter = browserSessionAdapter(identity);
    const { result } = renderHook(() => useSession(), {
      wrapper: ({ children }) => (
        <SessionProvider adapter={adapter}>{children}</SessionProvider>
      ),
    });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    expect(result.current.cid).toBe('c-1');
    await act(() => result.current.signOut());
    expect(identity.signOut).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('signedOut');
  });
});
