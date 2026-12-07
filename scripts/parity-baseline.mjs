// One-off: records every name (values and types) exported by the last
// releases of the old packages, @konfiqo/storefront-sdk and
// @konfiqo/storefront-react 0.12.1, into test/parity/baseline-0.12.1.json.
// Needs network (npm pack). The parity test reads the checked-in output and
// never runs this script.
//
//   node scripts/parity-baseline.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const PACKAGES = ['@konfiqo/storefront-sdk', '@konfiqo/storefront-react'];
const VERSION = '0.12.1';
const out = fileURLToPath(
  new URL(`../test/parity/baseline-${VERSION}.json`, import.meta.url),
);

/** Names exported by a .d.ts file, resolved through the compiler. */
function exportsOf(dts) {
  const program = ts.createProgram([dts], {
    noEmit: true,
    skipLibCheck: true,
  });
  const checker = program.getTypeChecker();
  const symbol = checker.getSymbolAtLocation(program.getSourceFile(dts));
  if (!symbol) throw new Error(`${dts} is not a module`);
  return checker
    .getExportsOfModule(symbol)
    .map((s) => s.getName())
    .sort();
}

const tmp = mkdtempSync(join(tmpdir(), 'parity-baseline-'));
try {
  const baseline = {};
  for (const name of PACKAGES) {
    const dir = join(tmp, name.replace('/', '__'));
    mkdirSync(dir);
    const [tarball] = JSON.parse(
      execFileSync(
        'npm',
        ['pack', `${name}@${VERSION}`, '--json', '--pack-destination', dir],
        { encoding: 'utf8' },
      ),
    );
    execFileSync('tar', ['-xzf', join(dir, tarball.filename), '-C', dir]);
    baseline[name] = exportsOf(join(dir, 'package', 'dist', 'index.d.ts'));
  }
  writeFileSync(out, JSON.stringify(baseline, null, 2) + '\n');
  for (const [name, names] of Object.entries(baseline)) {
    console.log(`${name}@${VERSION}: ${names.length} names`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
