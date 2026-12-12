/** Version of the `@konfiqo/client` package. */
export const SDK_VERSION = '0.20.0';

export { KonfiqoError } from './errors';
export {
  SDK_ERROR_CODES,
  readErrorBody,
  sdkErrorCode,
} from './sdk-error-codes';
export type { SdkErrorKey } from './sdk-error-codes';
export { DEFAULT_TIMEOUT_MS, createTransport } from './transport';
export type {
  Transport,
  TransportCallOptions,
  TransportErrors,
  TransportFlags,
  TransportMethod,
  TransportOptions,
} from './transport';
export type { TransportAuth } from './transport';

export { memoryTokenStore } from './session/token-store';
export type { Tokens, TokenStore } from './session/token-store';
export { createDpopProof, webCryptoDpopSigner } from './session/dpop';
export type {
  DpopRequest,
  DpopSigner,
  WebCryptoDpopSigner,
} from './session/dpop';
export { REFRESH_LEEWAY_MS, createSession } from './session/session';
export type { Session, SessionOptions } from './session/session';
export { IdentityError } from './session/errors';
export type {
  IdentityApiErrorCode,
  IdentityClientErrorCode,
} from './session/errors';
