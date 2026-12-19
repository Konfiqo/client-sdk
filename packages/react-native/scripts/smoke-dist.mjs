// Post-build smoke test, static: the built package imports expo modules,
// which need React Native, so it is never executed here. Checks that the
// `exports` map targets exist, that the five exports are present in the ESM,
// CJS and declaration builds, that the declarations name other Konfiqo
// packages by package name only (never by a path into their sources), and
// that the code does not import `@konfiqo/client-react` (types only). For
// `./content`: its exports, that the root does not import React, and that
// the CommonJS build Metro gets keeps the optional `expo-image` require a
// plain `require` inside `try`.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const read = (path) => readFileSync(new URL(path, root), 'utf8');

const NAMES = [
  'nativeDpopSigner',
  'jwkThumbprint',
  'secureTokenStore',
  'createNativeSession',
  'nativeSessionAdapter',
];

const entry = pkg.exports['.'];
const targets = {
  esm: entry.import.default,
  esmTypes: entry.import.types,
  cjs: entry.require.default,
  cjsTypes: entry.require.types,
};
for (const [what, target] of Object.entries(targets)) {
  assert.ok(existsSync(new URL(target, root)), `${what}: ${target} is missing`);
}
for (const target of [pkg.main, pkg.module, pkg.types]) {
  assert.ok(existsSync(new URL(target, root)), `${target} is missing`);
}

/** Names exported by `export { a, b as c }` clauses of a built file. */
function exportClauses(code) {
  const names = new Set();
  for (const [, body] of code.matchAll(/export\s*(?:type\s*)?\{([^}]*)\}/g)) {
    for (const part of body.split(',')) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop()
        .trim();
      if (name) names.add(name);
    }
  }
  return names;
}

const esm = read(targets.esm);
const cjs = read(targets.cjs);
const exportedEsm = exportClauses(esm);
// CJS (tsup): the `0 && (module.exports = { a, b })` annotation lists them.
const cjsBlock = /0 && \(module\.exports = \{([^}]*)\}\)/.exec(cjs);
assert.ok(cjsBlock, 'cjs: no module.exports annotation');
const exportedCjs = new Set(cjsBlock[1].split(',').map((n) => n.trim()));
for (const name of NAMES) {
  assert.ok(exportedEsm.has(name), `esm: ${name} is not exported`);
  assert.ok(exportedCjs.has(name), `cjs: ${name} is not exported`);
  for (const types of [targets.esmTypes, targets.cjsTypes]) {
    assert.ok(exportClauses(read(types)).has(name), `${types}: ${name}`);
  }
}

// Declarations reference other packages by name, never by relative path.
for (const types of [targets.esmTypes, targets.cjsTypes]) {
  const dts = read(types);
  assert.doesNotMatch(
    dts,
    /from\s+['"]\.\.?\/\.\.\//,
    `${types}: relative path out of the package`,
  );
  assert.doesNotMatch(
    dts,
    /['"][^'"]*(?:client|react)\/src\//,
    `${types}: path into another package's sources`,
  );
  assert.match(dts, /['"]@konfiqo\/client['"]/, `${types}: @konfiqo/client`);
}

// The code never needs @konfiqo/client-react (types only).
for (const [what, code] of [
  ['esm', esm],
  ['cjs', cjs],
]) {
  assert.doesNotMatch(
    code,
    /@konfiqo\/client-react/,
    `${what}: imports @konfiqo/client-react`,
  );
}

// ./content: Metro takes the `react-native` condition (the CommonJS build).
const content = pkg.exports['./content'];
assert.equal(
  Object.keys(content)[0],
  'react-native',
  './content: react-native condition first',
);
const contentTargets = {
  native: content['react-native'].default,
  nativeTypes: content['react-native'].types,
  esm: content.import.default,
  esmTypes: content.import.types,
  cjs: content.require.default,
  cjsTypes: content.require.types,
};
for (const [what, target] of Object.entries(contentTargets)) {
  assert.ok(
    existsSync(new URL(target, root)),
    `./content ${what}: ${target} is missing`,
  );
}
assert.equal(contentTargets.native, contentTargets.cjs);
const contentEsm = read(contentTargets.esm);
const contentCjs = read(contentTargets.cjs);
const contentCjsBlock = /0 && \(module\.exports = \{([^}]*)\}\)/.exec(
  contentCjs,
);
assert.ok(contentCjsBlock, './content cjs: no module.exports annotation');
const contentCjsNames = new Set(
  contentCjsBlock[1].split(',').map((n) => n.trim()),
);
for (const name of ['ContentBody', 'Spans', 'defaultBlockComponents']) {
  assert.ok(exportClauses(contentEsm).has(name), `./content esm: ${name}`);
  assert.ok(contentCjsNames.has(name), `./content cjs: ${name}`);
  for (const types of [contentTargets.esmTypes, contentTargets.cjsTypes]) {
    assert.ok(exportClauses(read(types)).has(name), `${types}: ${name}`);
  }
}
assert.match(
  contentCjs,
  /try \{\s*\w+ = require\("expo-image"\);/,
  './content cjs: expo-image is not a plain require inside try',
);
for (const types of [contentTargets.esmTypes, contentTargets.cjsTypes]) {
  const dts = read(types);
  assert.match(dts, /['"]@konfiqo\/client\/content['"]/, `${types}: client`);
  assert.doesNotMatch(
    dts,
    /from\s+['"](?:\.\.?\/|react-native['"])/,
    `${types}: relative or react-native type import`,
  );
}
// The root entry (sessions) needs neither React nor React Native.
for (const [what, code] of [
  ['esm', esm],
  ['cjs', cjs],
]) {
  assert.doesNotMatch(code, /['"]react(?:-native|\/jsx-runtime)?['"]/, what);
}

console.log('react-native dist smoke: exports, declarations and imports ok');
