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
  it('is @konfiqo/client at 0.18.1 and ships only dist, README and LICENSE', () => {
    expect(pkg.name).toBe('@konfiqo/client');
    expect(pkg.version).toBe('0.18.1');
    expect(pkg.files).toEqual(['dist', 'README.md', 'LICENSE']);
  });

  it('has no runtime dependencies', () => {
    expect(pkg.dependencies).toBeUndefined();
  });

  it('exports exactly the root, /commerce, /identity, /loyalty and package.json', () => {
    expect(Object.keys(pkg.exports ?? {}).sort()).toEqual([
      '.',
      './commerce',
      './identity',
      './loyalty',
      './package.json',
    ]);
  });
});
