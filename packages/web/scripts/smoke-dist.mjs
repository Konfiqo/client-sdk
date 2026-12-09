// Post-build smoke test: loads both entries of the built package through its
// own `exports` map — ESM `import` and CJS `require` — in plain Node (no
// `window`), checks that only the `/react` entry is marked as client code,
// and that the client, `@konfiqo/client-react` and the root stay imports (never
// inlined), so consumers share one `StorefrontError`, one provider context
// and one Turnstile loader.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

assert.equal(typeof window, 'undefined');
const require = createRequire(import.meta.url);

for (const [name, root, react] of [
  ['esm', await import('@konfiqo/web'), await import('@konfiqo/web/react')],
  ['cjs', require('@konfiqo/web'), require('@konfiqo/web/react')],
]) {
  for (const fn of [
    'mountPayment',
    'loadTurnstile',
    'renderTurnstile',
    'createBrowserIdentity',
  ]) {
    assert.equal(typeof root[fn], 'function', `${name}: ${fn}`);
  }
  assert.match(root.TURNSTILE_SCRIPT_URL, /^https:\/\//, `${name}: url`);
  for (const fn of [
    'PaymentForm',
    'Content',
    'renderContent',
    'ConsentProvider',
    'useConsent',
    'configureAnalytics',
    'track',
    'AnalyticsTracker',
    'configurePixels',
    'firePixel',
    'onSecretPage',
    'AdPixelsLoader',
    'browserSessionAdapter',
  ]) {
    assert.equal(typeof react[fn], 'function', `${name}: ${fn}`);
  }
  // A forwardRef component: an object, not a function.
  assert.equal(typeof react.CheckoutChallenge, 'object', `${name}: challenge`);
  assert.equal(typeof react.SignInChallenge, 'object', `${name}: sign-in`);
  assert.ok(Array.isArray(react.OPTIONAL_CATEGORIES), `${name}: categories`);
  // Needs no location on the server.
  assert.equal(react.onSecretPage(), false, `${name}: onSecretPage`);
}
assert.equal(typeof window, 'undefined', 'an import defined window');

const dist = new URL('../dist/', import.meta.url);
const files = readdirSync(dist, { recursive: true }).map(String);
const code = files.filter((f) => /\.c?js$/.test(f));
const reactEntries = ['react/index.js', 'react/index.cjs'];
for (const entry of ['index.js', 'index.cjs', ...reactEntries]) {
  assert.ok(code.includes(entry), `missing dist/${entry}`);
}
const directive = /^(['"]use strict['"];\s*)?['"]use client['"];/;
for (const file of code) {
  const src = readFileSync(new URL(file, dist), 'utf8');
  if (reactEntries.includes(file)) {
    assert.match(
      src,
      directive,
      `${file}: 'use client' must be in the directive prologue`,
    );
  } else {
    // The root entry and shared chunks stay importable from server code.
    assert.doesNotMatch(src, /['"]use client['"]/, `${file}: 'use client'`);
  }
  // Inlined copies would split the error class or the provider context.
  assert.doesNotMatch(src, /class StorefrontError\b/, `${file}: client`);
  assert.doesNotMatch(
    src,
    /must be used inside <StorefrontProvider>/,
    `${file}: @konfiqo/client-react`,
  );
  if (reactEntries.includes(file)) {
    // ... or the Turnstile loader's state.
    assert.match(src, /['"]@konfiqo\/web['"]/, `${file}: imports the root`);
    assert.doesNotMatch(src, /challenges\.cloudflare/, `${file}: root copy`);
  }
}

const allowed = new Set([
  'react',
  '@konfiqo/client',
  '@konfiqo/client/commerce',
  '@konfiqo/client-react',
  '@konfiqo/web',
]);
for (const file of files.filter((f) => /\.d\.c?ts$/.test(f))) {
  const dts = readFileSync(new URL(file, dist), 'utf8');
  for (const [, s] of dts.matchAll(/from ['"]([^'"]+)['"]/g)) {
    assert.ok(allowed.has(s), `${file}: imports ${s}`);
  }
  assert.ok(!/(client|react)\/src/.test(dts), `${file}: references sources`);
}
console.log(`web dist smoke: esm + cjs ok (${code.length} files checked)`);
