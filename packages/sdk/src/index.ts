// Temporary: `@konfiqo/storefront-sdk` re-exports the commerce area of
// `@konfiqo/client` plus the browser helpers that still live here
// (`payment`, `turnstile`) until they move to `@konfiqo/web`.

/** Version of the Storefront SDK package. */
export const SDK_VERSION = '0.12.1';

export * from '@konfiqo/client/commerce';
export { mountPayment } from './payment';
export type {
  ClosedPaymentMount,
  EmbeddedPaymentMount,
  MountPaymentOptions,
  PaymentMount,
  PaymentPresentation,
  RedirectPaymentMount,
  UnsupportedPaymentMount,
} from './payment';
export {
  TURNSTILE_SCRIPT_URL,
  loadTurnstile,
  renderTurnstile,
} from './turnstile';
export type {
  RenderTurnstileOptions,
  TurnstileApi,
  TurnstileWidget,
} from './turnstile';
