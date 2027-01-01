// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as {
  name?: string;
  version?: string;
  files?: string[];
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

describe('exports', () => {
  it('exposes the hooks and the provider', async () => {
    const mod = (await import('./index')) as Record<string, unknown>;
    for (const name of [
      'StorefrontProvider',
      'useStorefrontClient',
      'useStore',
      'useCategories',
      'useProducts',
      'useProduct',
      'useAddressProfile',
      'useAddressPlaces',
      'useCart',
      'useCartStorage',
      'isDeadCartError',
      'defaultCartStorage',
      'useAccount',
      'SessionProvider',
      'useSession',
      'useCheckout',
      'useOrder',
      'isOrderSettled',
      'orderPollDelay',
      'useReturnActions',
      'LoyaltyProvider',
      'useLoyaltyClient',
      'useLoyalty',
      'useLoyaltyMovements',
      'NotificationsProvider',
      'useNotificationsClient',
      'useInbox',
      'useTopics',
      'useMessageConsents',
      'WalletProvider',
      'useWalletClient',
      'useWallet',
      'useWalletMovements',
      'useWalletTopup',
      'ContentProvider',
      'useContentClient',
      'useLayout',
      'usePosts',
      'usePost',
      'usePage',
      'useStories',
      'useBannerSlot',
      'usePreview',
      'useBranding',
      // Building blocks for @konfiqo/web/react's components.
      'useResource',
      'useCheckoutAttempts',
    ]) {
      expect(typeof mod[name], name).toBe('function');
    }
    expect(typeof mod.ORDER_POLL_MIN_MS).toBe('number');
    expect(typeof mod.ORDER_POLL_MAX_MS).toBe('number');
  });

  it('leaves the browser-only components to @konfiqo/web', async () => {
    const mod = (await import('./index')) as Record<string, unknown>;
    for (const name of [
      'PaymentForm',
      'CheckoutChallenge',
      'Content',
      'renderContent',
      'ConsentProvider',
      'useConsent',
      'OPTIONAL_CATEGORIES',
      'configureAnalytics',
      'track',
      'AnalyticsTracker',
      'configurePixels',
      'firePixel',
      'AdPixelsLoader',
    ]) {
      expect(mod[name], name).toBeUndefined();
    }
  });
});

describe('package.json', () => {
  it('is @konfiqo/client-react 0.26.0 and ships only dist, README and LICENSE', () => {
    expect(pkg.name).toBe('@konfiqo/client-react');
    expect(pkg.version).toBe('0.26.0');
    expect(pkg.files).toEqual(['dist', 'README.md', 'LICENSE']);
  });

  it('has no runtime dependencies', () => {
    expect(pkg.dependencies).toBeUndefined();
  });

  it('takes @konfiqo/client as an exact peer, so app and package share one copy', () => {
    expect(pkg.peerDependencies?.['@konfiqo/client']).toBe('0.26.0');
    expect(Object.keys(pkg.peerDependencies ?? {}).sort()).toEqual([
      '@konfiqo/client',
      'react',
    ]);
  });
});

describe('imports', () => {
  it('no source file imports @konfiqo/web or @konfiqo/storefront-sdk', () => {
    const files = readdirSync(new URL('.', import.meta.url)).filter(
      (f) => /\.tsx?$/.test(f) && f !== 'package.test.ts',
    );
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const src = readFileSync(new URL(f, import.meta.url), 'utf8');
      expect(src, f).not.toMatch(/@konfiqo\/web|@konfiqo\/storefront-sdk/);
    }
  });
});
