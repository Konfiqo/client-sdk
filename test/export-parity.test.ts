// Export parity with the last releases of the old packages. Every name
// (value or type) that @konfiqo/storefront-sdk or @konfiqo/storefront-react
// 0.12.1 exported must still be importable, from the entry map.json assigns
// it to, and from no other entry, unless it is an intentional removal
// (REMOVED, REMOVED_MEMBERS) listed in the CHANGELOG. Reads the built declarations, so run it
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
  '@konfiqo/client-react': 'packages/react/dist/index',
  '@konfiqo/web': 'packages/web/dist/index',
  '@konfiqo/web/react': 'packages/web/dist/react/index',
  // New in 0.18.0: no 0.12.1 baseline, so no map.json names; listed so the
  // stray-name check covers it.
  '@konfiqo/react-native': 'packages/react-native/dist/index',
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

/**
 * Baseline names removed on purpose, with the release that removed them.
 * They have no map.json entry and must be exported by no entry.
 */
const REMOVED: Readonly<Record<string, string>> = {
  // 0.14.0: commerce email-code sign-in replaced by the identity service.
  AccountSession: '0.14.0',
  RequestCodeOptions: '0.14.0',
};

/**
 * Members of `StorefrontClient` removed on purpose (path from the type,
 * release). Checked absent from the built declarations.
 */
const REMOVED_MEMBERS: readonly (readonly [string[], string])[] = [
  [['account', 'requestCode'], '0.14.0'],
  [['account', 'signIn'], '0.14.0'],
  [['account', 'signOut'], '0.14.0'],
];

const read = (path: string): unknown =>
  JSON.parse(readFileSync(`${ROOT}/test/parity/${path}`, 'utf8'));
const baseline = read('baseline-0.12.1.json') as Record<string, string[]>;
const map = read('map.json') as Record<string, Record<string, Entry>>;

/** The program and checker over every entry's declaration file. */
function programOf(ext: '.d.ts' | '.d.cts') {
  const files = Object.values(ENTRIES).map((base) => `${ROOT}/${base}${ext}`);
  for (const file of files) {
    if (!existsSync(file))
      throw new Error(`${file} missing: run npm run build`);
  }
  const program = ts.createProgram(files, { noEmit: true, skipLibCheck: true });
  return { program, checker: program.getTypeChecker() };
}

/** Exported names of each entry's declaration file with extension `ext`. */
function exportsOfEntries(ext: '.d.ts' | '.d.cts'): Record<Entry, Set<string>> {
  const { program, checker } = programOf(ext);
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
      const missing = names.filter((n) => !(n in map[pkg]) && !(n in REMOVED));
      expect(missing, `${pkg} names without a map entry`).toEqual([]);
      const extra = Object.keys(map[pkg]).filter(
        (n) => !names.includes(n) || n in REMOVED,
      );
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

      it('exports no intentionally removed name from any entry', () => {
        const removed = Object.keys(REMOVED);
        const all = Object.values(baseline).flat();
        expect(removed.filter((n) => !all.includes(n))).toEqual([]);
        const strays = (Object.keys(ENTRIES) as Entry[]).flatMap((entry) =>
          removed
            .filter((n) => exported[entry].has(n))
            .map((n) => `${n} (${entry})`),
        );
        expect(strays).toEqual([]);
      });

      it('has none of the intentionally removed StorefrontClient members', () => {
        const { program, checker } = programOf(ext);
        const file = program.getSourceFile(
          `${ROOT}/${ENTRIES['@konfiqo/client/commerce']}${ext}`,
        );
        const mod = file && checker.getSymbolAtLocation(file);
        const client = mod
          ? checker
              .getExportsOfModule(mod)
              .find((s) => s.getName() === 'StorefrontClient')
          : undefined;
        if (!client) throw new Error('StorefrontClient not exported');
        const resolved =
          client.flags & ts.SymbolFlags.Alias
            ? checker.getAliasedSymbol(client)
            : client;
        const present: string[] = [];
        for (const [path] of REMOVED_MEMBERS) {
          let type: ts.Type | undefined =
            checker.getDeclaredTypeOfSymbol(resolved);
          for (const [i, part] of path.entries()) {
            const prop: ts.Symbol | undefined = type?.getProperty(part);
            if (!prop) break;
            if (i === path.length - 1) present.push(path.join('.'));
            type = checker.getTypeOfSymbol(prop);
          }
        }
        expect(present).toEqual([]);
        // The parent of each removed member still exists (a typo would
        // pass the check above).
        const account = checker
          .getDeclaredTypeOfSymbol(resolved)
          .getProperty('account');
        expect(account, 'StorefrontClient.account').toBeDefined();
        expect(
          checker.getTypeOfSymbol(account!).getProperty('get'),
          'account.get',
        ).toBeDefined();
      });

      it('exports no baseline name from an entry it is not mapped to', () => {
        const strays: string[] = [];
        for (const names of Object.values(baseline)) {
          for (const name of names) {
            if (name in REMOVED) continue;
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
