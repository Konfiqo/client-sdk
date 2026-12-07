'use client';

// Browser components for React: payment, checkout and sign-in
// challenges, the browser session adapter, store content, cookie consent, analytics and ad pixels. Every export is a hook
// or a client component (React Server Components / Next.js App Router).
export { PaymentForm } from './payment-form';
export type { PaymentFormProps } from './payment-form';
export { CheckoutChallenge } from './checkout-challenge';
export type {
  CheckoutChallengeHandle,
  CheckoutChallengeProps,
} from './checkout-challenge';
export { SignInChallenge } from './sign-in-challenge';
export type {
  SignInChallengeHandle,
  SignInChallengeProps,
} from './sign-in-challenge';
export { browserSessionAdapter } from './browser-session';
export { Content, renderContent } from './content';
export type { ContentComponents, ContentProps } from './content';
export { ConsentProvider, useConsent } from './consent-provider';
export type { ConsentProviderProps, ConsentState } from './consent-provider';
export { OPTIONAL_CATEGORIES } from './consent';
export type {
  ConsentRecord,
  OptionalCookieCategory,
  StoredConsent,
} from './consent';
export {
  configureAnalytics,
  track,
  recordConsent,
  resetAnalytics,
} from './analytics';
export type { AnalyticsEventType, AnalyticsExtra } from './analytics';
export { AnalyticsTracker } from './analytics-tracker';
export type { AnalyticsTrackerProps } from './analytics-tracker';
export {
  configurePixels,
  firePixel,
  onSecretPage,
  resetPixels,
  scrubbedLocation,
} from './ad-pixels';
export type { PixelEvent } from './ad-pixels';
export { AdPixelsLoader } from './ad-pixels-loader';
export type { AdPixelsLoaderProps } from './ad-pixels-loader';
