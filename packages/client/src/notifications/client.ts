import {
  createTransport,
  DEFAULT_TIMEOUT_MS,
  type TransportFlags,
  type TransportMethod,
} from '../transport';
import type { Session } from '../session/session';
import {
  NOTIFICATIONS_DEVICE_UNKNOWN,
  NotificationsError,
  isNotificationsError,
  notificationsErrors,
} from './errors';

/** The app gateway, where the notifications routes live. */
export const DEFAULT_GATEWAY_URL = 'https://gateway.konfiqo.com';

/** Items per inbox page; a shorter page is the last. */
export const NOTIFICATIONS_INBOX_PAGE_SIZE = 50;

/** The header that names the app client on guest calls. */
const CLIENT_HEADER = 'x-konfiqo-client';
/** The header that names the device after registration. */
const SECRET_HEADER = 'x-device-secret';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Where the device secret lives between app starts (for example the
 * platform's secure storage). The secret names this install's device on
 * every call after registration; treat it as a credential.
 */
export interface DeviceSecretStore {
  /** The stored secret, or `null` before registration. */
  get(): Promise<string | null>;
  /** Stores the secret registration returned. */
  set(secret: string): Promise<void>;
  /** Forgets the secret (the device is unknown to the service). */
  clear(): Promise<void>;
}

/** The platform of a registered device. */
export type NotificationsPlatform = 'ios' | 'android';

/** A message channel of the consent routes. */
export type NotificationsChannel = 'email' | 'sms' | 'whatsapp' | 'push';

/** Input of {@link NotificationsClient.register}. */
export interface NotificationsRegisterInput {
  /** The Expo push token of this install. */
  expoPushToken: string;
  platform: NotificationsPlatform;
  /** The app's version, as the app reports it. */
  appVersion: string;
}

/** Input of {@link NotificationsClient.refresh}; omitted fields stay. */
export interface NotificationsRefreshInput {
  expoPushToken?: string;
  appVersion?: string;
  /**
   * Not sent. With `expoPushToken` and `appVersion`, it lets a client that
   * has not registered in this run register again after `device_unknown`
   * (for example a device removed while the app was closed).
   */
  platform?: NotificationsPlatform;
}

/** What {@link NotificationsClient.register} resolves. */
export interface NotificationsRegistration {
  /** The new device's id. The secret goes to the `deviceStore`. */
  deviceId: string;
}

/** A topic of the store and whether this device is subscribed. */
export interface NotificationsTopic {
  key: string;
  label: string;
  subscribed: boolean;
}

/**
 * What an inbox item is: a topic announcement, or an item for the
 * signed-in customer. Unknown values pass through.
 */
export type NotificationsInboxItemKind = 'topic' | 'personal' | (string & {});

/** One inbox item. */
export interface NotificationsInboxItem {
  id: string;
  kind: NotificationsInboxItemKind;
  /**
   * The topic key of a topic item; `null` for a personal item (and for an
   * item from a service that does not send it).
   */
  topic: string | null;
  title: string;
  body: string;
  link: string | null;
  /** When the item was created (RFC 3339). */
  at: string;
  read: boolean;
}

/**
 * A page of the inbox, newest first, at most
 * {@link NOTIFICATIONS_INBOX_PAGE_SIZE} items. The next page is
 * `inbox({ before: <last item's at> })`.
 */
export interface NotificationsInboxPage {
  items: NotificationsInboxItem[];
  /**
   * How many items of the whole inbox are unread, the same on every page;
   * `null` from a service that does not send it.
   */
  unread: number | null;
}

/** Parameters of {@link NotificationsClient.inbox}. */
export interface NotificationsInboxParams {
  /** Only items created before this instant (RFC 3339). */
  before?: string;
}

/** The signed-in customer's marketing consent per channel. */
export interface NotificationsConsents {
  email: boolean;
  sms: boolean;
  whatsapp: boolean;
  push: boolean;
  /** The consent text version of the newest active grant; `null` without one. */
  textVersion: string | null;
}

/**
 * Input of {@link NotificationsClient.setConsents}: `true` grants, `false`
 * withdraws, an omitted channel stays as it is. `textVersion` names the
 * consent text the customer was shown.
 */
export interface NotificationsConsentsPatch {
  email?: boolean;
  sms?: boolean;
  whatsapp?: boolean;
  push?: boolean;
  textVersion: string;
}

/** Options of {@link createNotificationsClient}. */
export interface NotificationsClientOptions {
  /**
   * The customer's session (`createSession`). While it is signed in, calls
   * are DPoP-signed and never sent as a guest; without one, or signed out,
   * calls are guest calls.
   */
  session?: Session;
  /** The app client id (a UUID) that guest calls send as `x-konfiqo-client`. */
  clientId: string;
  /** Where the device secret is kept. */
  deviceStore: DeviceSecretStore;
  /** The app gateway origin (default {@link DEFAULT_GATEWAY_URL}). */
  baseUrl?: string;
  /** A `fetch` implementation; defaults to the global one (read per call). */
  fetch?: typeof fetch;
  /** Per-request timeout in milliseconds (default `DEFAULT_TIMEOUT_MS`). */
  timeoutMs?: number;
}

/** Per-call options. */
export interface NotificationsCallOptions {
  /** Aborts the request (`aborted`). */
  signal?: AbortSignal;
}

/**
 * The notifications API of the app gateway: this install's device, its
 * topics and inbox (guest or signed in), and the signed-in customer's
 * marketing consent.
 */
export interface NotificationsClient {
  /** The gateway origin, without a trailing slash. */
  readonly baseUrl: string;
  /**
   * Registers this install as a new device and stores its secret in the
   * `deviceStore`. Signed in, the device is linked to the customer. Call it
   * once per install (when the store holds no secret); afterwards use
   * {@link refresh}.
   *
   * @throws TypeError when an input field is missing or `platform` is not
   * `ios` or `android`
   */
  register(
    input: NotificationsRegisterInput,
    opts?: NotificationsCallOptions,
  ): Promise<NotificationsRegistration>;
  /**
   * Updates the push token or app version, and links the device to the
   * signed-in customer (or unlinks it as a guest). Call it at start with
   * `{ expoPushToken, appVersion, platform }` (so a removed device can be
   * registered again), and after sign-in and sign-out. Topics stay.
   */
  refresh(
    input?: NotificationsRefreshInput,
    opts?: NotificationsCallOptions,
  ): Promise<void>;
  /** The store's active topics and whether this device is subscribed. */
  topics(opts?: NotificationsCallOptions): Promise<NotificationsTopic[]>;
  /**
   * Makes the device's subscriptions exactly `keys` (active topics only;
   * an unknown key refuses the whole call with `unknown_topic`).
   *
   * @throws TypeError when `keys` is not an array of strings
   */
  setTopics(keys: string[], opts?: NotificationsCallOptions): Promise<void>;
  /**
   * One page of the inbox: topic items of the subscribed topics (last 30
   * days) and, signed in, the customer's own items.
   */
  inbox(
    params?: NotificationsInboxParams,
    opts?: NotificationsCallOptions,
  ): Promise<NotificationsInboxPage>;
  /**
   * Marks an item read.
   *
   * @throws TypeError when `id` is empty
   */
  markRead(id: string, opts?: NotificationsCallOptions): Promise<void>;
  /** The signed-in customer's consent; a guest gets `not_signed_in`. */
  consents(opts?: NotificationsCallOptions): Promise<NotificationsConsents>;
  /**
   * Grants or withdraws per channel and answers the state after the
   * change. A guest gets `not_signed_in` without a request.
   *
   * @throws TypeError when `textVersion` is missing or a channel is not a
   * boolean
   */
  setConsents(
    patch: NotificationsConsentsPatch,
    opts?: NotificationsCallOptions,
  ): Promise<NotificationsConsents>;
}

const CHANNELS: readonly NotificationsChannel[] = [
  'email',
  'sms',
  'whatsapp',
  'push',
];

function nonEmpty(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

function isDeviceUnknown(e: unknown): boolean {
  return isNotificationsError(e) && e.code === NOTIFICATIONS_DEVICE_UNKNOWN;
}

/**
 * Creates the notifications client of `@konfiqo/client/notifications`.
 *
 * A device call answered `device_unknown` clears the stored secret,
 * registers again once with the last registration input this client knows
 * (from `register`, or a `refresh` with token, version and `platform`,
 * updated by later refreshes), and retries the call once. Without such
 * input, or when that registration fails, the `device_unknown` is surfaced.
 *
 * @throws TypeError when `clientId` is not a UUID, without a
 * `deviceStore`, or when `timeoutMs` is not a positive number.
 */
export function createNotificationsClient(
  options: NotificationsClientOptions,
): NotificationsClient {
  const { session, clientId, deviceStore } = options ?? {};
  if (typeof clientId !== 'string' || !UUID.test(clientId)) {
    throw new TypeError('createNotificationsClient: clientId must be a UUID');
  }
  if (
    !deviceStore ||
    typeof deviceStore.get !== 'function' ||
    typeof deviceStore.set !== 'function' ||
    typeof deviceStore.clear !== 'function'
  ) {
    throw new TypeError('createNotificationsClient: deviceStore is required');
  }
  const baseUrl = (options.baseUrl ?? DEFAULT_GATEWAY_URL).replace(/\/+$/, '');
  const common = {
    baseUrl,
    get fetch() {
      return options.fetch;
    },
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    errors: notificationsErrors,
  };
  // Signed in: the session's DPoP headers only. A refused token is
  // refreshed once by the transport, never retried as a guest.
  const signed = session ? createTransport({ ...common, auth: session }) : null;
  // A guest: the app client id, no Authorization or DPoP at all.
  const guest = createTransport({
    ...common,
    headers: { [CLIENT_HEADER]: clientId },
  });

  /** The last registration input, for a re-registration. */
  let known: NotificationsRegisterInput | null = null;
  /** A re-registration in flight (single flight). */
  let recovering: Promise<boolean> | null = null;

  async function isSignedIn(): Promise<boolean> {
    return session ? session.signedIn() : false;
  }

  async function send<T>(
    method: TransportMethod,
    path: () => string,
    body: unknown,
    opts: NotificationsCallOptions | undefined,
    secret: string | null,
    flags: TransportFlags = {},
  ): Promise<T> {
    const transport = signed && (await isSignedIn()) ? signed : guest;
    const headers: Record<string, string> = secret
      ? { [SECRET_HEADER]: secret }
      : {};
    return transport.request<T>(method, path, body, opts, headers, flags);
  }

  async function registerNow(
    input: NotificationsRegisterInput,
    opts?: NotificationsCallOptions,
  ): Promise<NotificationsRegistration> {
    const res = await send<{ deviceId?: unknown; deviceSecret?: unknown }>(
      'POST',
      () => '/v1/notifications/devices',
      {
        expoPushToken: input.expoPushToken,
        platform: input.platform,
        appVersion: input.appVersion,
      },
      opts,
      null,
    );
    if (!nonEmpty(res?.deviceSecret) || !nonEmpty(res?.deviceId)) {
      throw new NotificationsError(
        'invalid_response',
        201,
        0,
        'The registration answer has no device secret',
      );
    }
    await deviceStore.set(res.deviceSecret);
    known = { ...input };
    return { deviceId: res.deviceId };
  }

  /**
   * After `device_unknown` for `stale`: whether the call may be retried
   * (the device was registered again, here or by a concurrent call).
   */
  function recover(stale: string | null): Promise<boolean> {
    recovering ??= (async () => {
      const current = await deviceStore.get();
      if (current !== null && current !== stale) return true;
      // Nothing to clear without a secret (and a first register may be
      // storing one right now).
      if (stale !== null) await deviceStore.clear();
      if (!known) return false;
      try {
        await registerNow(known);
      } catch {
        // The caller surfaces its own device_unknown.
        return false;
      }
      return true;
    })().finally(() => {
      recovering = null;
    });
    return recovering;
  }

  /** A call that names the device; recovers once from `device_unknown`. */
  async function deviceCall<T>(
    method: TransportMethod,
    path: () => string,
    body: unknown,
    opts: NotificationsCallOptions | undefined,
    flags: TransportFlags = {},
  ): Promise<T> {
    const secret = await deviceStore.get();
    try {
      return await send<T>(method, path, body, opts, secret, flags);
    } catch (e) {
      if (!isDeviceUnknown(e) || !(await recover(secret))) throw e;
      const fresh = await deviceStore.get();
      return send<T>(method, path, body, opts, fresh, flags);
    }
  }

  /** A consent call: refused locally without a signed-in session. */
  async function consentCall(
    method: 'GET' | 'PUT',
    body: unknown,
    opts: NotificationsCallOptions | undefined,
  ): Promise<NotificationsConsents> {
    if (!signed || !(await isSignedIn())) {
      throw new NotificationsError(
        'not_signed_in',
        0,
        0,
        'No signed-in session',
      );
    }
    const secret = await deviceStore.get();
    const headers: Record<string, string> = secret
      ? { [SECRET_HEADER]: secret }
      : {};
    return signed.request<NotificationsConsents>(
      method,
      () => '/v1/notifications/consents',
      body,
      opts,
      headers,
    );
  }

  return {
    baseUrl,

    register(input, opts) {
      const { expoPushToken, platform, appVersion } = input ?? {};
      if (!nonEmpty(expoPushToken) || !nonEmpty(appVersion)) {
        return Promise.reject(
          new TypeError('register: expoPushToken and appVersion are required'),
        );
      }
      if (platform !== 'ios' && platform !== 'android') {
        return Promise.reject(
          new TypeError("register: platform must be 'ios' or 'android'"),
        );
      }
      return registerNow({ expoPushToken, platform, appVersion }, opts);
    },

    async refresh(input, opts) {
      const body: { expoPushToken?: string; appVersion?: string } = {};
      if (input?.expoPushToken !== undefined) {
        body.expoPushToken = input.expoPushToken;
      }
      if (input?.appVersion !== undefined) body.appVersion = input.appVersion;
      // What the app has now is what a re-registration should send.
      if (known) {
        known = { ...known, ...body };
      } else if (
        nonEmpty(body.expoPushToken) &&
        nonEmpty(body.appVersion) &&
        (input?.platform === 'ios' || input?.platform === 'android')
      ) {
        known = {
          expoPushToken: body.expoPushToken,
          appVersion: body.appVersion,
          platform: input.platform,
        };
      }
      await deviceCall<void>(
        'PUT',
        () => '/v1/notifications/devices/me',
        body,
        opts,
        { emptyOk: true },
      );
    },

    topics(opts) {
      return deviceCall<NotificationsTopic[]>(
        'GET',
        () => '/v1/notifications/topics',
        undefined,
        opts,
      );
    },

    async setTopics(keys, opts) {
      if (!Array.isArray(keys) || !keys.every((k) => typeof k === 'string')) {
        throw new TypeError('setTopics: keys must be an array of strings');
      }
      await deviceCall<void>(
        'PUT',
        () => '/v1/notifications/devices/me/topics',
        { topics: [...keys] },
        opts,
        { emptyOk: true },
      );
    },

    async inbox(params, opts) {
      const before = params?.before;
      const qs =
        before !== undefined
          ? `?${new URLSearchParams({ before }).toString()}`
          : '';
      const page = await deviceCall<{ items?: unknown; unread?: unknown }>(
        'GET',
        () => `/v1/notifications/inbox${qs}`,
        undefined,
        opts,
      );
      if (!Array.isArray(page?.items)) {
        throw new NotificationsError(
          'invalid_response',
          200,
          0,
          'The inbox answer has no items',
        );
      }
      return {
        items: page.items.map((raw) => {
          const item = raw as Record<string, unknown> | null;
          const topic = item?.topic ?? null;
          if (typeof item !== 'object' || item === null) {
            throw new NotificationsError(
              'invalid_response',
              200,
              0,
              'An inbox item is not an object',
            );
          }
          if (topic !== null && typeof topic !== 'string') {
            throw new NotificationsError(
              'invalid_response',
              200,
              0,
              'An inbox item topic is not a string or null',
            );
          }
          return { ...item, topic } as unknown as NotificationsInboxItem;
        }),
        unread:
          Number.isSafeInteger(page.unread) && (page.unread as number) >= 0
            ? (page.unread as number)
            : null,
      };
    },

    async markRead(id, opts) {
      if (!nonEmpty(id)) throw new TypeError('markRead: id is required');
      await deviceCall<void>(
        'POST',
        () => `/v1/notifications/inbox/${encodeURIComponent(id)}/read`,
        undefined,
        opts,
        { emptyOk: true },
      );
    },

    consents(opts) {
      return consentCall('GET', undefined, opts);
    },

    async setConsents(patch, opts) {
      if (!nonEmpty(patch?.textVersion)) {
        throw new TypeError('setConsents: textVersion is required');
      }
      const body: Record<string, unknown> = { textVersion: patch.textVersion };
      for (const ch of CHANNELS) {
        const v = patch[ch];
        if (v === undefined) continue;
        if (typeof v !== 'boolean') {
          throw new TypeError(`setConsents: ${ch} must be a boolean`);
        }
        body[ch] = v;
      }
      return consentCall('PUT', body, opts);
    },
  };
}
