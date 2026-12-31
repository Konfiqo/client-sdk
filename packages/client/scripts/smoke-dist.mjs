// Post-build smoke test: loads every entry of the built package through its
// own `exports` map — ESM `import` and CJS `require` — in plain Node (no
// `window`), exercises the commerce client and an identity sign-in, and
// checks that no entry is marked as client code.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

assert.equal(typeof window, 'undefined');
const HASH = 'c'.repeat(64);
const require = createRequire(import.meta.url);
const pkg = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);

for (const [
  name,
  root,
  commerce,
  identity,
  loyalty,
  notifications,
  wallet,
  content,
  branding,
] of [
  [
    'esm',
    await import('@konfiqo/client'),
    await import('@konfiqo/client/commerce'),
    await import('@konfiqo/client/identity'),
    await import('@konfiqo/client/loyalty'),
    await import('@konfiqo/client/notifications'),
    await import('@konfiqo/client/wallet'),
    await import('@konfiqo/client/content'),
    await import('@konfiqo/client/branding'),
  ],
  [
    'cjs',
    require('@konfiqo/client'),
    require('@konfiqo/client/commerce'),
    require('@konfiqo/client/identity'),
    require('@konfiqo/client/loyalty'),
    require('@konfiqo/client/notifications'),
    require('@konfiqo/client/wallet'),
    require('@konfiqo/client/content'),
    require('@konfiqo/client/branding'),
  ],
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

  // Identity: one class across entries, and an api sign-in in plain Node
  // (WebCrypto DPoP key, proof on the code check, tokens stored).
  assert.equal(
    identity.IdentityError,
    root.IdentityError,
    `${name}: one class`,
  );
  const store = root.memoryTokenStore();
  const seen = [];
  const session = root.createSession({
    issuer: 'https://id.acme.example',
    clientId: 'app',
    tokenStore: store,
    dpop: await root.webCryptoDpopSigner(),
    fetch: async (url, init) => {
      seen.push({ url: String(url), headers: init.headers });
      return String(url).endsWith('/login/api')
        ? new Response(
            JSON.stringify({ id: 'f1', expires_at: 'x', methods: ['code'] }),
          )
        : new Response(
            JSON.stringify({
              registered: false,
              password_set: true,
              access_token: 'at',
              refresh_token: 'rt',
              token_type: 'DPoP',
              expires_in: 900,
            }),
          );
    },
  });
  const ids = identity.createIdentityClient({
    issuer: 'https://id.acme.example',
    clientId: 'app',
    session,
  });
  const flow = await ids.startLogin();
  assert.equal(flow.passwordPolicy, 'off');
  assert.deepEqual(await ids.verifyCode(flow, '123456'), {
    registered: false,
    passwordSet: true,
  });
  assert.match(
    seen[1].headers.dpop,
    /^[\w-]+\.[\w-]+\.[\w-]+$/,
    `${name}: dpop`,
  );
  assert.equal((await store.get()).refreshToken, 'rt', `${name}: tokens`);

  // Loyalty: one error base across entries, a client in plain Node.
  assert.equal(
    typeof loyalty.createLoyaltyClient,
    'function',
    `${name}: loyalty`,
  );
  const lerr = new loyalty.LoyaltyError('not_found', 404, 120103001, 'm');
  assert.ok(lerr instanceof root.KonfiqoError, `${name}: LoyaltyError base`);

  // Wallet: one error base across entries, a client in plain Node.
  assert.equal(typeof wallet.createWalletClient, 'function', `${name}: wallet`);
  const werr = new wallet.WalletError(
    'wallet_not_enabled',
    404,
    wallet.WALLET_NOT_ENABLED,
    'm',
  );
  assert.ok(werr instanceof root.KonfiqoError, `${name}: WalletError base`);

  // Content: one error base across entries, a guest read in plain Node
  // (client id header, the stories envelope unwrapped).
  const cerr = new content.ContentError(
    'content_not_found',
    404,
    content.CONTENT_NOT_FOUND,
    'm',
  );
  assert.ok(cerr instanceof root.KonfiqoError, `${name}: ContentError base`);
  const csent = [];
  const cclient = content.createContentClient({
    clientId: '00000000-0000-4000-8000-000000000000',
    fetch: async (url, init) => {
      csent.push({ url: String(url), headers: init.headers });
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    },
  });
  assert.deepEqual(await cclient.stories(), []);
  assert.equal(
    csent[0].url,
    'https://gateway.konfiqo.com/v1/content/stories',
    `${name}: content url`,
  );
  assert.equal(
    csent[0].headers['x-konfiqo-client'],
    '00000000-0000-4000-8000-000000000000',
    `${name}: content guest header`,
  );

  // Branding: one error base across entries, a read in plain Node.
  const berr = new branding.BrandingError('network_error', 0, 0, 'm');
  assert.ok(berr instanceof root.KonfiqoError, `${name}: BrandingError base`);
  const bclient = branding.createBrandingClient({
    clientId: '00000000-0000-4000-8000-000000000000',
    fetch: async () => new Response('{"name":"A","theme":null}'),
  });
  assert.deepEqual(await bclient.read(), {
    name: 'A',
    logoUrl: null,
    theme: null,
  });

  // Notifications: one error base across entries, a guest registration in
  // plain Node (client id header, secret stored).
  const nerr = new notifications.NotificationsError(
    'device_unknown',
    404,
    notifications.NOTIFICATIONS_DEVICE_UNKNOWN,
    'm',
  );
  assert.ok(
    nerr instanceof root.KonfiqoError,
    `${name}: NotificationsError base`,
  );
  let stored = null;
  const sent = [];
  const nclient = notifications.createNotificationsClient({
    clientId: '00000000-0000-4000-8000-000000000000',
    deviceStore: {
      get: async () => stored,
      set: async (s) => {
        stored = s;
      },
      clear: async () => {
        stored = null;
      },
    },
    fetch: async (url, init) => {
      sent.push(init.headers);
      return new Response(
        JSON.stringify({ deviceId: 'd', deviceSecret: 's' }),
        { status: 201 },
      );
    },
  });
  assert.deepEqual(
    await nclient.register({
      expoPushToken: 'ExponentPushToken[x]',
      platform: 'android',
      appVersion: '1.0.0',
    }),
    { deviceId: 'd' },
  );
  assert.equal(stored, 's', `${name}: device secret stored`);
  assert.equal(
    sent[0]['x-konfiqo-client'],
    '00000000-0000-4000-8000-000000000000',
    `${name}: guest header`,
  );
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
  'identity/index.js',
  'identity/index.cjs',
  'loyalty/index.js',
  'loyalty/index.cjs',
  'notifications/index.js',
  'notifications/index.cjs',
  'wallet/index.js',
  'wallet/index.cjs',
  'content/index.js',
  'content/index.cjs',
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
