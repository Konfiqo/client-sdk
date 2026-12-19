// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { KonfiqoError } from '../errors';
import {
  CONTENT_INVALID_QUERY,
  CONTENT_NOT_FOUND,
  CONTENT_PREVIEW_INVALID,
  CONTENT_PREVIEW_UNAVAILABLE,
  ContentError,
  isContentError,
} from './index';

describe('ContentError', () => {
  it('errors_carry_code_and_key', () => {
    const e = new ContentError('content_not_found', 404, 240103001, 'HTTP 404');
    expect(e).toBeInstanceOf(KonfiqoError);
    expect(e.name).toBe('ContentError');
    expect([e.key, e.status, e.code]).toEqual([
      'content_not_found',
      404,
      CONTENT_NOT_FOUND,
    ]);
  });

  it('pins the content service codes of the pool', () => {
    expect(CONTENT_NOT_FOUND).toBe(240103001);
    expect(CONTENT_INVALID_QUERY).toBe(240101001);
    expect(CONTENT_PREVIEW_INVALID).toBe(240302001);
    expect(CONTENT_PREVIEW_UNAVAILABLE).toBe(240305001);
  });

  it('a 0 code takes the SDK code of the key', () => {
    expect(new ContentError('timeout', 0, 0, 'm').code).toBe(210107001);
  });

  it('isContentError is true for ContentError only', () => {
    expect(isContentError(new ContentError('x', 0, 0, 'm'))).toBe(true);
    expect(isContentError(new KonfiqoError('m'))).toBe(false);
    expect(isContentError(null)).toBe(false);
  });

  it('isContentError recognises a branded error from another copy', () => {
    const other = new Error('m');
    Object.defineProperty(other, Symbol.for('@konfiqo/client/content-error'), {
      value: true,
    });
    expect(isContentError(other)).toBe(true);
  });
});
