// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as {
  name?: string;
  version?: string;
  files?: string[];
  sideEffects?: boolean;
  engines?: Record<string, string>;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  exports?: Record<string, unknown>;
};

describe('exports', () => {
  it('exposes the signer, the stores, the session and the adapter', async () => {
    const mod = (await import('./index')) as Record<string, unknown>;
    expect(Object.keys(mod).sort()).toEqual([
      'createNativeSession',
      'jwkThumbprint',
      'nativeDpopSigner',
      'nativeSessionAdapter',
      'secureTokenStore',
    ]);
    for (const name of Object.keys(mod)) {
      expect(typeof mod[name], name).toBe('function');
    }
  });
});

describe('package.json', () => {
  it('is @konfiqo/react-native at 0.18.0 and ships only dist, README and LICENSE', () => {
    expect(pkg.name).toBe('@konfiqo/react-native');
    expect(pkg.version).toBe('0.18.0');
    expect(pkg.files).toEqual(['dist', 'README.md', 'LICENSE']);
    expect(pkg.sideEffects).toBe(false);
  });

  it('needs a Node that can require() ESM-only noble', () => {
    expect(pkg.engines?.node).toBe('^20.19.0 || >=22.12.0');
  });

  it('depends on @noble/curves and @noble/hashes only', () => {
    expect(Object.keys(pkg.dependencies ?? {}).sort()).toEqual([
      '@noble/curves',
      '@noble/hashes',
    ]);
  });

  it('takes the client as an exact peer and the Expo modules as optional peers', () => {
    expect(pkg.peerDependencies).toEqual({
      '@konfiqo/client': '0.18.0',
      '@konfiqo/client-react': '0.18.0',
      'expo-crypto': '*',
      'expo-secure-store': '*',
    });
    expect(pkg.peerDependenciesMeta).toEqual({
      '@konfiqo/client-react': { optional: true },
      'expo-crypto': { optional: true },
      'expo-secure-store': { optional: true },
    });
  });

  it('exports exactly the root and package.json', () => {
    expect(Object.keys(pkg.exports ?? {}).sort()).toEqual([
      '.',
      './package.json',
    ]);
  });
});
