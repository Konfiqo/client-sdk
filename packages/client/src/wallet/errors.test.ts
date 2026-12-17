// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { KonfiqoError } from '../errors';
import { WALLET_NOT_ENABLED, WalletError, isWalletError } from './index';

describe('WalletError', () => {
  it('errors_carry_code_and_key', () => {
    const e = new WalletError('wallet_not_enabled', 404, 190103001, 'HTTP 404');
    expect(e).toBeInstanceOf(KonfiqoError);
    expect(e.name).toBe('WalletError');
    expect([e.key, e.status, e.code]).toEqual([
      'wallet_not_enabled',
      404,
      WALLET_NOT_ENABLED,
    ]);
    expect(WALLET_NOT_ENABLED).toBe(190103001);
  });

  it('a 0 code takes the SDK code of the key', () => {
    expect(new WalletError('timeout', 0, 0, 'm').code).toBe(210107001);
  });

  it('isWalletError is true for WalletError only', () => {
    expect(isWalletError(new WalletError('x', 0, 0, 'm'))).toBe(true);
    expect(isWalletError(new KonfiqoError('m'))).toBe(false);
    expect(isWalletError(null)).toBe(false);
  });

  it('isWalletError recognises a branded error from another copy', () => {
    const other = new Error('m');
    Object.defineProperty(other, Symbol.for('@konfiqo/client/wallet-error'), {
      value: true,
    });
    expect(isWalletError(other)).toBe(true);
  });
});
