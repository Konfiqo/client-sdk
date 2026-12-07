/** Version of the `@konfiqo/client` package. */
export const SDK_VERSION = '0.13.0';

export { KonfiqoError } from './errors';
export { DEFAULT_TIMEOUT_MS, createTransport } from './transport';
export type {
  Transport,
  TransportCallOptions,
  TransportErrors,
  TransportFlags,
  TransportMethod,
  TransportOptions,
} from './transport';
