import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StorefrontClient } from '@konfiqo/client/commerce';
import { StorefrontProvider } from './index';
import { defaultCartStorage } from './cart-store';
import { mockClient } from './test-utils';

afterEach(() => vi.unstubAllGlobals());

// React Native has a global `window` with no listeners, no localStorage and
// no document.
describe('React Native environment', () => {
  it('StorefrontProvider mounts when window has no addEventListener', () => {
    vi.stubGlobal('addEventListener', undefined);
    vi.stubGlobal('removeEventListener', undefined);
    expect(typeof window.addEventListener).toBe('undefined');
    const view = render(
      <StorefrontProvider
        storeId="s"
        client={mockClient() as unknown as StorefrontClient}
      >
        <p>child</p>
      </StorefrontProvider>,
    );
    expect(view.getByText('child')).toBeTruthy();
    expect(() => view.unmount()).not.toThrow();
  });

  it('defaultCartStorage is null without localStorage or document', () => {
    vi.stubGlobal('localStorage', undefined);
    vi.stubGlobal('document', undefined);
    expect(defaultCartStorage()).toBeNull();
  });

  it('defaultCartStorage is null when localStorage access throws and there is no document', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('denied');
      },
    });
    vi.stubGlobal('document', undefined);
    try {
      expect(defaultCartStorage()).toBeNull();
    } finally {
      if (original) Object.defineProperty(window, 'localStorage', original);
      else delete (window as unknown as Record<string, unknown>).localStorage;
    }
  });

  it('defaultCartStorage still works through cookies without localStorage', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(defaultCartStorage()).not.toBeNull();
  });
});
