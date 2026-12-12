import { describe, expect, it } from 'vitest';
import {
  StorefrontError,
  errorFromResponse,
  isStorefrontError,
} from './errors';
import { KonfiqoError } from '../index';

const BRAND = Symbol.for('@konfiqo/storefront-sdk/error');

describe('isStorefrontError', () => {
  it('accepts an error of this copy', () => {
    const e = new StorefrontError('timeout', 0, 'slow', { timeoutMs: 1 });
    expect(isStorefrontError(e)).toBe(true);
    expect((e as unknown as Record<symbol, unknown>)[BRAND]).toBe(true);
  });

  it('accepts an error from another copy of the SDK (same global brand)', () => {
    // A second installed copy has its own class, so `instanceof` fails.
    class OtherCopyError extends Error {
      readonly [BRAND] = true;
      readonly code = 'cart_not_found';
      readonly status = 404;
      readonly details = undefined;
    }
    const e = new OtherCopyError('gone');
    expect(e instanceof StorefrontError).toBe(false);
    expect(isStorefrontError(e)).toBe(true);
  });

  it('refuses look-alikes without the brand', () => {
    for (const v of [
      new Error('x'),
      { code: 'cart_not_found', status: 404 },
      { [BRAND]: false },
      { [Symbol('@konfiqo/storefront-sdk/error')]: true },
      null,
      undefined,
      'cart_not_found',
    ]) {
      expect(isStorefrontError(v)).toBe(false);
    }
  });
});

describe('order return errors', () => {
  const headers = new Headers();

  it('parses invalid_return (400) without details', () => {
    const e = errorFromResponse(
      400,
      { error: 'invalid_return', message: 'm' },
      headers,
    );
    expect(e.code).toBe('invalid_return');
    expect(e.details).toBeUndefined();
  });

  it('parses a coded identity_unavailable (503) as a known code', () => {
    const e = errorFromResponse(
      503,
      { error: { code: 140405002, key: 'identity_unavailable' } },
      headers,
    );
    expect(e.code).toBe('identity_unavailable');
    expect(e.numericCode).toBe(140405002);
  });

  it('parses return_not_found (404) without details', () => {
    const e = errorFromResponse(404, { error: 'return_not_found' }, headers);
    expect(e.code).toBe('return_not_found');
    expect(e.details).toBeUndefined();
  });

  it.each([
    'unpaid',
    'refunded',
    'cancelled',
    'window_closed',
    'open_return',
    'too_many_returns',
    'nothing_left',
  ])('exposes the reason %s of return_not_allowed', (reason) => {
    const e = errorFromResponse(
      409,
      { error: 'return_not_allowed', reason },
      headers,
    );
    expect(e.code).toBe('return_not_allowed');
    expect(e.details).toEqual({ reason });
  });

  it('leaves the reason out when the server sent none or an unknown one', () => {
    for (const body of [
      { error: 'return_not_allowed' },
      { error: 'return_not_allowed', reason: 7 },
    ]) {
      const e = errorFromResponse(409, body, headers);
      expect(e.code).toBe('return_not_allowed');
      expect(e.details).toEqual({});
    }
  });

  it('passes a reason this SDK does not know through', () => {
    const e = errorFromResponse(
      409,
      { error: 'return_not_allowed', reason: 'brand_new' },
      headers,
    );
    expect(e.details).toEqual({ reason: 'brand_new' });
  });
});

describe('base error', () => {
  it('makes StorefrontError a KonfiqoError (and still an Error)', () => {
    const e = new StorefrontError('timeout', 0, 'slow', { timeoutMs: 1 });
    expect(e instanceof KonfiqoError).toBe(true);
    expect(e instanceof Error).toBe(true);
    expect(e.name).toBe('StorefrontError');
  });
});
