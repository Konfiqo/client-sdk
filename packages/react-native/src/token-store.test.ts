import { beforeEach, describe, expect, it } from 'vitest';
import { resetSecureStore, secureStoreEntries } from './test-mocks';
import { secureTokenStore } from './token-store';

const tokens = {
  accessToken: 'access-token',
  refreshToken: 'refresh-token',
  expiresAt: 1_800_000_000_000,
};

const bytes = (s: string) => new TextEncoder().encode(s).length;

beforeEach(() => resetSecureStore());

describe('secureTokenStore', () => {
  it('round-trips tokens', async () => {
    const store = secureTokenStore({ jkt: 'A' });
    expect(await store.get()).toBeNull();
    await store.set(tokens);
    expect(await store.get()).toEqual(tokens);
    expect([...secureStoreEntries().keys()].sort()).toEqual([
      'konfiqo.session.access',
      'konfiqo.session.refresh',
    ]);
  });

  it('uses the given prefix', async () => {
    await secureTokenStore({ jkt: 'A', prefix: 'app' }).set(tokens);
    expect([...secureStoreEntries().keys()].sort()).toEqual([
      'app.access',
      'app.refresh',
    ]);
  });

  it('get is null and both entries are cleared when the jkt differs', async () => {
    await secureTokenStore({ jkt: 'A' }).set(tokens);
    expect(await secureTokenStore({ jkt: 'B' }).get()).toBeNull();
    expect(secureStoreEntries().size).toBe(0);
  });

  it('get is null when the refresh entry is missing', async () => {
    const store = secureTokenStore({ jkt: 'A' });
    await store.set(tokens);
    secureStoreEntries().delete('konfiqo.session.refresh');
    expect(await store.get()).toBeNull();
    expect(secureStoreEntries().size).toBe(0);
  });

  it('get is null when the access entry is missing', async () => {
    const store = secureTokenStore({ jkt: 'A' });
    await store.set(tokens);
    secureStoreEntries().delete('konfiqo.session.access');
    expect(await store.get()).toBeNull();
    expect(secureStoreEntries().size).toBe(0);
  });

  it('get is null when the refresh entry is not valid JSON', async () => {
    const store = secureTokenStore({ jkt: 'A' });
    await store.set(tokens);
    secureStoreEntries().set('konfiqo.session.refresh', '{nope');
    expect(await store.get()).toBeNull();
    expect(secureStoreEntries().size).toBe(0);
  });

  it('clear deletes both entries', async () => {
    const store = secureTokenStore({ jkt: 'A' });
    await store.set(tokens);
    await store.clear();
    expect(secureStoreEntries().size).toBe(0);
    expect(await store.get()).toBeNull();
  });

  it('each stored value is under 2048 bytes', async () => {
    const store = secureTokenStore({ jkt: 'A'.repeat(43) });
    await store.set({ ...tokens, accessToken: 'a'.repeat(1500) });
    for (const value of secureStoreEntries().values()) {
      expect(bytes(value)).toBeLessThan(2048);
    }
  });
});
