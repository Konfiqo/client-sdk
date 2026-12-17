// @konfiqo/client/notifications: this install's device, its topics and
// inbox (as a guest or signed in), and the signed-in customer's marketing
// consent, through the app gateway.
export {
  DEFAULT_GATEWAY_URL,
  NOTIFICATIONS_INBOX_PAGE_SIZE,
  createNotificationsClient,
} from './client';
export type {
  DeviceSecretStore,
  NotificationsCallOptions,
  NotificationsChannel,
  NotificationsClient,
  NotificationsClientOptions,
  NotificationsConsents,
  NotificationsConsentsPatch,
  NotificationsInboxItem,
  NotificationsInboxItemKind,
  NotificationsInboxPage,
  NotificationsInboxParams,
  NotificationsPlatform,
  NotificationsRefreshInput,
  NotificationsRegisterInput,
  NotificationsRegistration,
  NotificationsTopic,
} from './client';
export {
  NOTIFICATIONS_DEVICE_UNKNOWN,
  NotificationsError,
  isNotificationsError,
} from './errors';
export type {
  NotificationsClientErrorKey,
  NotificationsErrorKey,
} from './errors';
