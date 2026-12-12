import { describe, expect, it } from 'vitest';
import { IdentityError, identityErrors } from './errors';

const hdr = new Headers();
const read = (status: number, body: unknown) =>
  identityErrors.response(status, body, hdr) as IdentityError;

describe('IdentityError numericCode', () => {
  it('reads { error: { code, key }, message }', () => {
    const e = read(400, {
      error: { code: 130101002, key: 'invalid_code' },
      message: 'The code is wrong',
    });
    expect([e.code, e.numericCode, e.message]).toEqual([
      'invalid_code',
      130101002,
      'The code is wrong',
    ]);
  });

  it('reads the OAuth body: error string and error_code', () => {
    const e = read(400, {
      error: 'invalid_grant',
      error_description: 'x',
      error_code: 130102009,
    });
    expect([e.code, e.numericCode, e.message]).toEqual([
      'invalid_grant',
      130102009,
      'x',
    ]);
  });

  it('has no number for an older identity body, and http_error for no body', () => {
    expect(read(400, { error: 'invalid_code' }).numericCode).toBeNull();
    const bare = read(502, undefined);
    expect([bare.code, bare.numericCode]).toEqual(['http_error', 210105003]);
  });

  it('gives the SDK-own errors their 21 codes', () => {
    expect(new IdentityError('session_expired', 401, 'x').numericCode).toBe(
      210102003,
    );
    expect(new IdentityError('not_signed_in', 0, 'x').numericCode).toBe(
      210102002,
    );
    expect(
      new IdentityError('some_server_key', 400, 'x').numericCode,
    ).toBeNull();
  });
});
