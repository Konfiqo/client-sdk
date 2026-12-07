// @vitest-environment node
// Browser-only components rendered on the server (moves with them in Task 4).
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CheckoutChallenge } from './checkout-challenge';
import { ConsentProvider } from './consent-provider';
import { useConsent } from './consent-provider';
import { onSecretPage } from './ad-pixels';
import { PaymentForm } from './payment-form';

describe('browser components on the server (no window)', () => {
  it('renders PaymentForm and CheckoutChallenge without browser globals', () => {
    expect(typeof window).toBe('undefined');
    const html = renderToString(
      <main>
        <PaymentForm presentation={{ presentation: 'closed', page: 'paid' }} />
        <CheckoutChallenge siteKey="0x4" onToken={() => {}} />
      </main>,
    );
    expect(typeof html).toBe('string');
  });
});

describe('consent on the server', () => {
  it('renders with the choice unknown and no bar', () => {
    function Probe() {
      const consent = useConsent();
      return (
        <p>{`${String(consent.needed)}|${String(consent.known)}|${String(consent.showBar)}`}</p>
      );
    }
    const html = renderToString(
      <ConsentProvider
        cookies={[
          {
            name: '_vid',
            category: 'analytics',
            purpose: 'p',
            durationDays: 1,
          },
        ]}
        version="v1"
      >
        <Probe />
      </ConsentProvider>,
    );
    expect(html).toContain('true|false|false');
  });
});

describe('onSecretPage on the server', () => {
  it('needs no location: no path defaults to a non-secret page', () => {
    expect(typeof location).toBe('undefined');
    expect(onSecretPage()).toBe(false);
    expect(onSecretPage('/orders/o1')).toBe(true);
  });
});
