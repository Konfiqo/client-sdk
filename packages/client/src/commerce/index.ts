/** The commerce area: the Storefront API client and its helpers. */
export {
  createStorefrontClient,
  REOPEN_AGREEMENTS_HASH,
  DEFAULT_TIMEOUT_MS,
  PUBLISHABLE_KEY_HEADER,
  STOREFRONT_KEY_HEADER,
  BUYER_IP_HEADER,
  BUYER_USER_AGENT_HEADER,
  TURNSTILE_TOKEN_HEADER,
} from './client';
export type {
  CheckoutOptions,
  RequestOptions,
  StorefrontClient,
  StorefrontClientOptions,
} from './client';
export { LEGAL_KEYS } from './legal';
export type { LegalKey } from './legal';
export { StorefrontError, isStorefrontError } from './errors';
export type {
  AnyStorefrontError,
  BuyerDetailField,
  CheckoutMissing,
  StorefrontApiErrorCode,
  StorefrontClientErrorCode,
  StorefrontErrorCode,
  StorefrontErrorDetails,
  StorefrontErrorDetailsMap,
  ValidationIssue,
} from './errors';
export type * from './models';
export type * from './address-lists';
export { THEME_FONTS, isKnownThemeSection } from './theme';
export type {
  CategoryGridSection,
  FeaturedProductsSection,
  HeroSection,
  KnownThemeSection,
  RichTextSection,
  ThemeColors,
  ThemeFont,
  ThemeFooter,
  ThemeHomepage,
  ThemeLink,
  ThemeSection,
  ThemeSocial,
  ThemeV1,
  UnknownThemeSection,
} from './theme';
export { formatMoney } from './money';
export { cookiesForHost, onDefaultDomain, pixelsForHost } from './host-pixels';
export {
  cartIdKey,
  clearCartId,
  cookieCartStorage,
  loadCartId,
  saveCartId,
} from './cart-storage';
export type { CartIdStorage, CookieJar } from './cart-storage';
