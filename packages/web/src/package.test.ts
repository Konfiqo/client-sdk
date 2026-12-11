// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as {
  name?: string;
  version?: string;
  files?: string[];
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  exports?: Record<string, unknown>;
};

describe('package.json', () => {
  it('is @konfiqo/web at 0.18.0 and ships only dist, README and LICENSE', () => {
    expect(pkg.name).toBe('@konfiqo/web');
    expect(pkg.version).toBe('0.18.0');
    expect(pkg.files).toEqual(['dist', 'README.md', 'LICENSE']);
  });

  it('depends on Markdoc only', () => {
    expect(Object.keys(pkg.dependencies ?? {})).toEqual(['@markdoc/markdoc']);
    expect(pkg.dependencies?.['@markdoc/markdoc']).toBe('^0.5.14');
  });

  it('exports exactly the root, /react and package.json', () => {
    expect(Object.keys(pkg.exports ?? {}).sort()).toEqual([
      '.',
      './package.json',
      './react',
    ]);
  });

  it('takes the client as an exact peer, react and @konfiqo/client-react as optional peers', () => {
    expect(pkg.peerDependencies).toEqual({
      '@konfiqo/client': '0.18.0',
      '@konfiqo/client-react': '0.18.0',
      react: '>=18',
    });
    expect(pkg.peerDependenciesMeta).toEqual({
      '@konfiqo/client-react': { optional: true },
      react: { optional: true },
    });
  });
});
