// @konfiqo/client/branding: the name, logo and theme of the business an app
// belongs to, through the app gateway, before anyone signs in.
export { DEFAULT_GATEWAY_URL, createBrandingClient } from './client';
export type {
  Branding,
  BrandingClient,
  BrandingClientOptions,
  BrandingTheme,
} from './client';
export { BrandingError, isBrandingError } from './errors';
export type { BrandingClientErrorKey, BrandingErrorKey } from './errors';
