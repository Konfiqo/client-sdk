// @konfiqo/client/loyalty: the signed-in customer's loyalty summary and
// point history through the app gateway (DPoP-signed by the session).
export { DEFAULT_GATEWAY_URL, createLoyaltyClient } from './client';
export type {
  LoyaltyCallOptions,
  LoyaltyClient,
  LoyaltyClientOptions,
  LoyaltyMovement,
  LoyaltyMovementType,
  LoyaltyMovementsPage,
  LoyaltyMovementsParams,
  LoyaltySummary,
} from './client';
export { LOYALTY_NOT_FOUND, LoyaltyError, isLoyaltyError } from './errors';
export type { LoyaltyClientErrorKey, LoyaltyErrorKey } from './errors';
