// Export parity with the last releases of the old packages. Every name
// (value or type) that @konfiqo/storefront-sdk or @konfiqo/storefront-react
// 0.12.1 exported must still be importable, from the entry map.json assigns
// it to, and from no other entry. Reads the built declarations, so run it
// after `npm run build` (root script `test:parity`). No network: the
// baseline is checked in (regenerate with scripts/parity-baseline.mjs).
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Each new entry and its built declaration file (ESM; `.d.cts` for CJS). */
const ENTRIES = {
  '@konfiqo/client': 'packages/client/dist/index',
  '@konfiqo/client/commerce': 'packages/client/dist/commerce/index',
  '@konfiqo/react': 'packages/react/dist/index',
  '@konfiqo/web': 'packages/web/dist/index',
  '@konfiqo/web/react': 'packages/web/dist/react/index',
} as const;
type Entry = keyof typeof ENTRIES;

/**
 * The one sanctioned duplicate: `DEFAULT_TIMEOUT_MS` is a single binding
 * exported by both `@konfiqo/client` (the transport it belongs to) and
 * `@konfiqo/client/commerce` (where 0.12.1 commerce code imported it from).
 * map.json assigns it to `/commerce`; the root may export it as well.
 */
const ALSO_EXPORTED_BY: Readonly<Record<string, readonly Entry[]>> = {
  DEFAULT_TIMEOUT_MS: ['@konfiqo/client'],
};

const read = (path: string): unknown =>
  JSON.parse(readFileSync(`${ROOT}/test/parity/${path}`, 'utf8'));
const baseline = read('baseline-0.12.1.json') as Record<string, string[]>;
const map = read('map.json') as Record<string, Record<string, Entry>>;

/** Exported names of each entry's declaration file with extension `ext`. */
function exportsOfEntries(ext: '.d.ts' | '.d.cts'): Record<Entry, Set<string>> {
  const files = Object.values(ENTRIES).map((base) => `${ROOT}/${base}${ext}`);
  for (const file of files) {
    if (!existsSync(file))
      throw new Error(`${file} missing: run npm run build`);
  }
  const program = ts.createProgram(files, { noEmit: true, skipLibCheck: true });
  const checker = program.getTypeChecker();
  const result = {} as Record<Entry, Set<string>>;
  for (const [entry, base] of Object.entries(ENTRIES) as [Entry, string][]) {
    const file = program.getSourceFile(`${ROOT}/${base}${ext}`);
    const symbol = file && checker.getSymbolAtLocation(file);
    if (!symbol) throw new Error(`${base}${ext} is not a module`);
    result[entry] = new Set(
      checker.getExportsOfModule(symbol).map((s) => s.getName()),
    );
  }
  return result;
}

/** Entries map.json assigns `name` to, across both old packages. */
function mappedEntries(name: string): Set<Entry> {
  const entries = new Set<Entry>();
  for (const names of Object.values(map)) {
    if (names[name]) entries.add(names[name]);
  }
  for (const entry of ALSO_EXPORTED_BY[name] ?? []) entries.add(entry);
  return entries;
}

describe('export parity with 0.12.1', () => {
  it('has a baseline for both old packages', () => {
    expect(Object.keys(baseline).sort()).toEqual([
      '@konfiqo/storefront-react',
      '@konfiqo/storefront-sdk',
    ]);
    expect(Object.keys(map).sort()).toEqual(Object.keys(baseline).sort());
  });

  it('maps every baseline name, and only baseline names, to a new entry', () => {
    for (const [pkg, names] of Object.entries(baseline)) {
      const missing = names.filter((n) => !(n in map[pkg]));
      expect(missing, `${pkg} names without a map entry`).toEqual([]);
      const extra = Object.keys(map[pkg]).filter((n) => !names.includes(n));
      expect(extra, `${pkg} map entries not in the baseline`).toEqual([]);
      const unknown = Object.entries(map[pkg]).filter(
        ([, entry]) => !(entry in ENTRIES),
      );
      expect(unknown, `${pkg} names mapped to an unknown entry`).toEqual([]);
    }
  });

  for (const ext of ['.d.ts', '.d.cts'] as const) {
    describe(`built ${ext}`, () => {
      const exported = exportsOfEntries(ext);

      it('exports every baseline name from its mapped entry', () => {
        for (const [pkg, names] of Object.entries(map)) {
          const missing = Object.entries(names)
            .filter(([name, entry]) => !exported[entry].has(name))
            .map(([name, entry]) => `${name} (${entry})`);
          expect(missing, `${pkg} names not exported`).toEqual([]);
        }
      });

      it('exports no baseline name from an entry it is not mapped to', () => {
        const strays: string[] = [];
        for (const names of Object.values(baseline)) {
          for (const name of names) {
            const allowed = mappedEntries(name);
            for (const entry of Object.keys(ENTRIES) as Entry[]) {
              if (exported[entry].has(name) && !allowed.has(entry)) {
                strays.push(`${name} (${entry})`);
              }
            }
          }
        }
        expect([...new Set(strays)]).toEqual([]);
      });
    });
  }
});
