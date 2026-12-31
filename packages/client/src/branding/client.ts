import { createTransport, DEFAULT_TIMEOUT_MS } from '../transport';
import { brandingErrors } from './errors';

/** The app gateway, where the branding route lives. */
export const DEFAULT_GATEWAY_URL = 'https://gateway.konfiqo.com';

const CLIENT_HEADER = 'x-konfiqo-client';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A `@konfiqo/theme` theme document as it was sent. The SDK does not check it:
 * pass it to `validateThemeDocument` of `@konfiqo/theme`.
 */
export type BrandingTheme = Readonly<Record<string, unknown>>;

/** The public look of the business an app belongs to. */
export interface Branding {
  name: string | null;
  /** A signed address that stops working within hours: do not store it. */
  logoUrl: string | null;
  /**
   * The theme chosen in the panel; `null` when none was chosen (use the
   * app's own). Absent when it is not known right now: keep the one in use.
   */
  theme?: BrandingTheme | null;
}

/** Options of {@link createBrandingClient}. */
export interface BrandingClientOptions {
  /** The app client id (a UUID), sent as `x-konfiqo-client`. */
  clientId: string;
  /** The app gateway origin (default {@link DEFAULT_GATEWAY_URL}). */
  baseUrl?: string;
  /** A `fetch` implementation; defaults to the global one (read per call). */
  fetch?: typeof fetch;
  /** Per-request timeout in milliseconds (default `DEFAULT_TIMEOUT_MS`). */
  timeoutMs?: number;
}

/** Reads the look of the app's business; needs no signed-in customer. */
export interface BrandingClient {
  /** The gateway origin, without a trailing slash. */
  readonly baseUrl: string;
  /** The app client id. */
  readonly clientId: string;
  /** The branding now; rejects with a `BrandingError`. */
  read(opts?: { signal?: AbortSignal }): Promise<Branding>;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const textOrNull = (v: unknown): string | null =>
  typeof v === 'string' ? v : null;

/**
 * A branding client for the app `clientId`.
 *
 * @throws TypeError when `clientId` is not a UUID
 */
export function createBrandingClient(
  options: BrandingClientOptions,
): BrandingClient {
  const { clientId } = options ?? {};
  if (typeof clientId !== 'string' || !UUID.test(clientId)) {
    throw new TypeError('createBrandingClient: clientId must be a UUID');
  }
  const baseUrl = (options.baseUrl ?? DEFAULT_GATEWAY_URL).replace(/\/+$/, '');
  const transport = createTransport({
    baseUrl,
    get fetch() {
      return options.fetch;
    },
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    headers: { [CLIENT_HEADER]: clientId },
    errors: brandingErrors,
  });
  return {
    baseUrl,
    clientId,
    async read(opts) {
      const answer = await transport.request<unknown>(
        'GET',
        () => '/v1/branding',
        undefined,
        opts,
      );
      if (!isObject(answer)) throw brandingErrors.invalidResponse(200);
      const { theme } = answer;
      if (theme !== undefined && theme !== null && !isObject(theme)) {
        throw brandingErrors.invalidResponse(200);
      }
      return {
        name: textOrNull(answer.name),
        logoUrl: textOrNull(answer.logoUrl),
        ...(theme === undefined ? {} : { theme }),
      };
    },
  };
}
