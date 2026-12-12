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

  it('isLoyaltyError recognises an error from another copy (brand)', () => {
    // What a second installed copy, or the other half of an ESM/CJS split,
    // throws: not an instance of this copy's class, but branded.
    class OtherCopyError extends Error {
      readonly key = 'not_signed_in';
      readonly status = 0;
      readonly code = 0;
      constructor() {
        super('No signed-in session');
        this.name = 'LoyaltyError';
        Object.defineProperty(
          this,
          Symbol.for('@konfiqo/client/loyalty-error'),
          {
            value: true,
          },
        );
      }
    }
    const e = new OtherCopyError();
    expect(e).not.toBeInstanceOf(LoyaltyError);
    expect(isLoyaltyError(e)).toBe(true);
    expect(
      isLoyaltyError({
        [Symbol.for('@konfiqo/client/loyalty-error')]: true,
        key: 'x',
        status: 0,
        code: 0,
      }),
    ).toBe(true);
    expect(
      isLoyaltyError({ name: 'LoyaltyError', key: 'x', status: 0, code: 0 }),
    ).toBe(false);
  });
});

describe('LoyaltyError SDK-side codes', () => {
  it.each([
    ['network_error', 210105001],
    ['timeout', 210107001],
    ['aborted', 210101003],
    ['invalid_response', 210105002],
    ['not_signed_in', 210102002],
    ['http_error', 210105003],
  ])('%s takes its 21 code when none is given', (key, code) => {
    expect(new LoyaltyError(key, 0, 0, 'm').code).toBe(code);
  });

  it('keeps a service code, and 0 for a key the SDK has no code for', () => {
    expect(new LoyaltyError('not_found', 404, 120103001, 'm').code).toBe(
      120103001,
    );
    expect(new LoyaltyError('mystery', 0, 0, 'm').code).toBe(0);
  });
});
