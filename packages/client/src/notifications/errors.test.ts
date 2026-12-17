// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { KonfiqoError } from '../errors';
import { NotificationsError, isNotificationsError } from './index';

describe('NotificationsError', () => {
  it('is a KonfiqoError with key, code and status', () => {
    const e = new NotificationsError(
      'device_unknown',
      404,
      220102003,
      'HTTP 404',
    );
    expect(e).toBeInstanceOf(KonfiqoError);
    expect(e.name).toBe('NotificationsError');
    expect([e.key, e.status, e.code]).toEqual([
      'device_unknown',
      404,
      220102003,
    ]);
  });

  it('isNotificationsError is true for NotificationsError only', () => {
    expect(isNotificationsError(new NotificationsError('x', 0, 0, 'm'))).toBe(
      true,
    );
    expect(isNotificationsError(new KonfiqoError('m'))).toBe(false);
    expect(isNotificationsError(null)).toBe(false);
  });

  it('isNotificationsError recognises an error from another copy (brand)', () => {
    // What a second installed copy, or the other half of an ESM/CJS split,
    // throws: not an instance of this copy's class, but branded.
    class OtherCopyError extends Error {
      readonly key = 'not_signed_in';
      readonly status = 0;
      readonly code = 0;
      constructor() {
        super('No signed-in session');
        this.name = 'NotificationsError';
        Object.defineProperty(
          this,
          Symbol.for('@konfiqo/client/notifications-error'),
          {
            value: true,
          },
        );
      }
    }
    const e = new OtherCopyError();
    expect(e).not.toBeInstanceOf(NotificationsError);
    expect(isNotificationsError(e)).toBe(true);
    expect(
      isNotificationsError({
        [Symbol.for('@konfiqo/client/notifications-error')]: true,
        key: 'x',
        status: 0,
        code: 0,
      }),
    ).toBe(true);
    expect(
      isNotificationsError({
        name: 'NotificationsError',
        key: 'x',
        status: 0,
        code: 0,
      }),
    ).toBe(false);
  });
});

describe('NotificationsError SDK-side codes', () => {
  it.each([
    ['network_error', 210105001],
    ['timeout', 210107001],
    ['aborted', 210101003],
    ['invalid_response', 210105002],
    ['not_signed_in', 210102002],
    ['http_error', 210105003],
  ])('%s takes its 21 code when none is given', (key, code) => {
    expect(new NotificationsError(key, 0, 0, 'm').code).toBe(code);
  });

  it('keeps a service code, and 0 for a key the SDK has no code for', () => {
    expect(
      new NotificationsError('device_unknown', 404, 220102003, 'm').code,
    ).toBe(220102003);
    expect(new NotificationsError('mystery', 0, 0, 'm').code).toBe(0);
  });
});
