// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as {
  name?: string;
  version?: string;
  files?: string[];
  dependencies?: object;
  exports?: Record<string, unknown>;
};

describe('package.json', () => {
  it('is @konfiqo/client at 0.26.0 and ships only dist, README and LICENSE', () => {
    expect(pkg.name).toBe('@konfiqo/client');
    expect(pkg.version).toBe('0.26.0');
    expect(pkg.files).toEqual(['dist', 'README.md', 'LICENSE']);
  });

  it('has no runtime dependencies', () => {
    expect(pkg.dependencies).toBeUndefined();
  });

  it('exports exactly the root, /branding, /commerce, /content, /identity, /loyalty, /notifications, /wallet and package.json', () => {
    expect(Object.keys(pkg.exports ?? {}).sort()).toEqual([
      '.',
      './branding',
      './commerce',
      './content',
      './identity',
      './loyalty',
      './notifications',
      './package.json',
      './wallet',
    ]);
  });

  it('package exports list includes ./notifications', () => {
    expect(pkg.exports).toHaveProperty(['./notifications']);
  });
});
