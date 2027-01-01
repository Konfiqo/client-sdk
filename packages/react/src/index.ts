'use client';

// Every export is a hook or a client component (React Server Components /
// Next.js App Router). esbuild keeps this entry directive in the build.
export { StorefrontProvider, useStorefrontClient } from './provider';
export type { ClientConfig, StorefrontProviderProps } from './provider';
export { useStore, useCategories, useProducts, useProduct } from './catalog';
export { useAddressPlaces, useAddressProfile } from './use-address-lists';
export { useResource } from './use-resource';
export type { ResourceResult } from './use-resource';
export { useCart, useCartStorage } from './use-cart';
export type { UseCartResult } from './use-cart';
export { isDeadCartError, defaultCartStorage } from './cart-store';
export type {
  CartSnapshot,
  CheckoutSnapshot,
  StorefrontHookError,
} from './cart-store';
export { SESSION_RETRY_MS, SessionProvider, useSession } from './use-session';
export type {
  SessionAdapter,
  SessionProviderProps,
  UseSessionResult,
} from './use-session';
export { useAccount } from './use-account';
export type { UseAccountResult } from './use-account';
export { useCheckout, useCheckoutAttempts } from './use-checkout';
export type { CheckoutCallOptions, UseCheckoutResult } from './use-checkout';
export {
  useOrder,
  isOrderSettled,
  orderPollDelay,
  ORDER_POLL_MIN_MS,
  ORDER_POLL_MAX_MS,
} from './use-order';
export type { UseOrderOptions, UseOrderResult } from './use-order';
export { useAccountOrder } from './use-account-order';
export { useReturnActions } from './use-return-actions';
export type {
  UseReturnActionsOptions,
  UseReturnActionsResult,
} from './use-return-actions';
export {
  LoyaltyProvider,
  useLoyaltyClient,
  useLoyalty,
  useLoyaltyMovements,
} from './loyalty';
export type {
  LoyaltyProviderProps,
  UseLoyaltyResult,
  UseLoyaltyMovementsOptions,
  UseLoyaltyMovementsResult,
} from './loyalty';
export {
  NotificationsProvider,
  useNotificationsClient,
  useInbox,
  useUnreadCount,
  useTopics,
  useMessageConsents,
} from './notifications';
export type {
  NotificationsDeviceStatus,
  NotificationsProviderProps,
  UseInboxResult,
  UseUnreadCountResult,
  UseTopicsResult,
  UseMessageConsentsResult,
} from './notifications';
export {
  WalletProvider,
  useWalletClient,
  useWallet,
  useWalletMovements,
  useWalletTopup,
} from './wallet';
export type {
  WalletProviderProps,
  UseWalletResult,
  UseWalletMovementsOptions,
  UseWalletMovementsResult,
  UseWalletTopupResult,
} from './wallet';
export { useBranding } from './branding';
export type {
  BrandingStorage,
  UseBrandingOptions,
  UseBrandingResult,
} from './branding';
export {
  ContentProvider,
  useContentClient,
  useLayout,
  usePosts,
  usePost,
  usePage,
  useStories,
  useBannerSlot,
  usePreview,
} from './content';
export type {
  ContentProviderProps,
  UseContentResult,
  UsePreviewResult,
} from './content';
