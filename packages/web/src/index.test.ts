// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('@konfiqo/web', () => {
  it('exposes the payment and turnstile helpers', async () => {
    const mod = (await import('./index')) as Record<string, unknown>;
    expect(Object.keys(mod).sort()).toEqual([
      'TURNSTILE_SCRIPT_URL',
      'loadTurnstile',
      'mountPayment',
      'renderTurnstile',
    ]);
    expect(mod.TURNSTILE_SCRIPT_URL).toMatch(/^https:\/\//);
  });

  it('is not marked as client code (server components may import it)', () => {
    const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/['"]use client['"]/);
  });
});
