// @konfiqo/client/wallet: the signed-in customer's wallet (balances, history,
// receipts and card top-ups) through the app gateway (DPoP-signed by the
// session).
export { DEFAULT_GATEWAY_URL, createWalletClient } from './client';
export type {
  TopupBuyer,
  Topup,
  TopupStart,
  TopupState,
  StartTopupParams,
  WalletCallOptions,
  WalletClient,
  WalletClientOptions,
  WalletLimits,
  WalletMovement,
  WalletMovementDetail,
  WalletMovementsPage,
  WalletMovementsParams,
  WalletSummary,
} from './client';
export { WALLET_NOT_ENABLED, WalletError, isWalletError } from './errors';
export type { WalletClientErrorKey, WalletErrorKey } from './errors';
