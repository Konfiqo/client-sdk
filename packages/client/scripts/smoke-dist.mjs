// Post-build smoke test: loads every entry of the built package through its
// own `exports` map — ESM `import` and CJS `require` — in plain Node (no
// `window`), exercises the commerce client, and checks that no entry is
// marked as client code.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

assert.equal(typeof window, 'undefined');
const HASH = 'c'.repeat(64);
const require = createRequire(import.meta.url);
const pkg = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);

for (const [name, root, commerce] of [
  [
    'esm',
    await import('@konfiqo/client'),
    await import('@konfiqo/client/commerce'),
  ],
  ['cjs', require('@konfiqo/client'), require('@konfiqo/client/commerce')],
]) {
  assert.equal(root.SDK_VERSION, pkg.version, `${name}: SDK_VERSION`);
  assert.equal(typeof root.createTransport, 'function', `${name}: transport`);
  assert.equal(typeof root.KonfiqoError, 'function', `${name}: KonfiqoError`);
  assert.equal(commerce.DEFAULT_TIMEOUT_MS, root.DEFAULT_TIMEOUT_MS);
  for (const fn of [
    'createStorefrontClient',
    'formatMoney',
    'loadCartId',
    'isStorefrontError',
    'pixelsForHost',
    'cookiesForHost',
    'onDefaultDomain',
  ]) {
    assert.equal(typeof commerce[fn], 'function', `${name}: ${fn}`);
  }
  const client = commerce.createStorefrontClient({
    baseUrl: 'https://api.test',
    publishableKey: 'pk_live_x',
    trustedStorefrontKey: 'sk',
    buyerIp: '1.2.3.4',
    fetch: async (url) =>
      String(url).endsWith('/agreements')
        ? new Response(
            JSON.stringify({
              orderNumber: 'S-1',
              documents: [],
              agreementsHash: HASH,
            }),
            { status: 200 },
          )
        : new Response(
            JSON.stringify({
              statusCode: 409,
              error: 'out_of_stock',
              message: 'm',
              variantIds: ['v'],
            }),
            {
              status: 409,
            },
          ),
  });
  // The agreements call, then checkout with its hash (the contract).
  const agreements = await client.carts.agreements('c1');
  assert.equal(agreements.agreementsHash, HASH, `${name}: agreements`);
  // Checkout without the hash is refused before any request.
  await assert.rejects(client.carts.checkout('c1'), (e) => {
    assert.ok(e instanceof commerce.StorefrontError, `${name}: no-hash error`);
    assert.equal(e.code, 'invalid_request');
    return true;
  });
  await assert.rejects(
    client.carts.checkout('c1', { agreementsHash: agreements.agreementsHash }),
    (e) => {
      assert.ok(
        e instanceof commerce.StorefrontError,
        `${name}: StorefrontError`,
      );
      // One base class across both entries (a shared chunk, not a copy).
      assert.ok(e instanceof root.KonfiqoError, `${name}: KonfiqoError`);
      assert.deepEqual(e.details, { variantIds: ['v'] });
      return true;
    },
  );
  assert.equal(commerce.formatMoney(14990, 'TRY', 'tr-TR'), '₺149,90');
}

// Server-safe: no entry or chunk starts with a 'use client' directive (or
// carries one anywhere), so React Server Components can import any entry.
const dist = new URL('../dist/', import.meta.url);
const files = readdirSync(dist, { recursive: true }).filter((f) =>
  /\.c?js$/.test(f),
);
for (const entry of [
  'index.js',
  'index.cjs',
  'commerce/index.js',
  'commerce/index.cjs',
]) {
  assert.ok(files.includes(entry), `missing dist/${entry}`);
}
for (const file of files) {
  const code = readFileSync(new URL(file, dist), 'utf8');
  const first = code.split('\n', 1)[0];
  assert.doesNotMatch(first, /['"]use client['"]/, `${file}: first line`);
  assert.doesNotMatch(
    code,
    /['"]use client['"]/,
    `${file}: the client must not be marked as client code`,
  );
}
console.log(`client dist smoke: esm + cjs ok (${files.length} files checked)`);
