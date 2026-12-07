// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('@konfiqo/web/react', () => {
  it('exposes the browser components of @konfiqo/storefront-react 0.12.1 and the sign-in parts', async () => {
    const mod = (await import('./index')) as Record<string, unknown>;
    expect(Object.keys(mod).sort()).toEqual(
      [
        'PaymentForm',
        'CheckoutChallenge',
        'SignInChallenge',
        'browserSessionAdapter',
        'Content',
        'renderContent',
        'ConsentProvider',
        'useConsent',
        'OPTIONAL_CATEGORIES',
        'configureAnalytics',
        'track',
        'recordConsent',
        'resetAnalytics',
        'AnalyticsTracker',
        'configurePixels',
        'firePixel',
        'onSecretPage',
        'resetPixels',
        'scrubbedLocation',
        'AdPixelsLoader',
      ].sort(),
    );
  });

  it('starts with the "use client" directive', () => {
    const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/^'use client';/);
  });
});
