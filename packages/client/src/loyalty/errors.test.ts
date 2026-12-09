// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { KonfiqoError } from '../errors';
import { LoyaltyError, isLoyaltyError } from './index';

describe('LoyaltyError', () => {
  it('is a KonfiqoError with key, code and status', () => {
    const e = new LoyaltyError('not_found', 404, 120103001, 'HTTP 404');
    expect(e).toBeInstanceOf(KonfiqoError);
    expect(e.name).toBe('LoyaltyError');
    expect([e.key, e.status, e.code]).toEqual(['not_found', 404, 120103001]);
  });

  it('isLoyaltyError is true for LoyaltyError only', () => {
    expect(isLoyaltyError(new LoyaltyError('x', 0, 0, 'm'))).toBe(true);
    expect(isLoyaltyError(new KonfiqoError('m'))).toBe(false);
    expect(isLoyaltyError(null)).toBe(false);
  });
});
