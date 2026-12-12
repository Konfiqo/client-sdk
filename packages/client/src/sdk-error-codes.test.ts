import { describe, expect, it } from 'vitest';
import {
  SDK_ERROR_CODES,
  readErrorBody,
  sdkErrorCode,
} from './sdk-error-codes';

describe('SDK_ERROR_CODES', () => {
  it('is the frozen catalog (21 01 TT NNN)', () => {
    expect({ ...SDK_ERROR_CODES }).toEqual({
      invalid_request: 210101001,
      checkout_incomplete: 210101002,
      aborted: 210101003,
      unauthorized: 210102001,
      not_signed_in: 210102002,
      session_expired: 210102003,
      network_error: 210105001,
      invalid_response: 210105002,
      http_error: 210105003,
      unknown_error: 210105004,
      rate_limited: 210106001,
      timeout: 210107001,
    });
    expect(Object.isFrozen(SDK_ERROR_CODES)).toBe(true);
  });

  it('has nine digits, starts with 21 and is unique', () => {
    const codes = Object.values(SDK_ERROR_CODES);
    for (const c of codes) expect(String(c)).toMatch(/^21\d{7}$/);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('looks up own keys only', () => {
    expect(sdkErrorCode('timeout')).toBe(210107001);
    expect(sdkErrorCode('cart_changed')).toBeNull();
    expect(sdkErrorCode('toString')).toBeNull();
  });
});

describe('readErrorBody', () => {
  it('reads the object, OAuth and legacy shapes', () => {
    expect(readErrorBody({ error: { code: 140201001, key: 'x' } })).toEqual({
      key: 'x',
      numericCode: 140201001,
    });
    expect(
      readErrorBody({ error: 'invalid_grant', error_code: 130102001 }),
    ).toEqual({
      key: 'invalid_grant',
      numericCode: 130102001,
    });
    expect(readErrorBody({ error: 'legacy' })).toEqual({
      key: 'legacy',
      numericCode: null,
    });
    expect(readErrorBody(undefined)).toEqual({ key: null, numericCode: null });
    expect(readErrorBody({ error: { code: '1', key: 5 } })).toEqual({
      key: null,
      numericCode: null,
    });
  });
});
