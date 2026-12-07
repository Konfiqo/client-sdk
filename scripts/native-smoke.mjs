// Manual smoke test of native (app) sign-in against a live store: signs in
// at the identity service with an e-mailed code (asked for on stdin), then
// reads the buyer's commerce account with the DPoP-bound session, prints
// its email and order count, and signs out. Uses the built packages, so run
// `npm run build` first. Every host and key comes from the arguments.
//
//   node scripts/native-smoke.mjs \
//     --issuer https://id.acme.example --client-id <native client id> \
//     --commerce https://shop.acme.example/api \
//     --publishable-key pk_live_... --email buyer@acme.example
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import {
  createSession,
  memoryTokenStore,
  webCryptoDpopSigner,
} from '@konfiqo/client';
import { createStorefrontClient } from '@konfiqo/client/commerce';
import { createIdentityClient } from '@konfiqo/client/identity';

const { values } = parseArgs({
  options: {
    issuer: { type: 'string' },
    'client-id': { type: 'string' },
    commerce: { type: 'string' },
    'publishable-key': { type: 'string' },
    email: { type: 'string' },
  },
  strict: true,
});
const required = [
  'issuer',
  'client-id',
  'commerce',
  'publishable-key',
  'email',
];
const missing = required.filter((k) => !values[k]);
if (missing.length > 0) {
  console.error(`missing: ${missing.map((k) => `--${k}`).join(' ')}`);
  process.exit(2);
}

const session = createSession({
  issuer: values.issuer,
  clientId: values['client-id'],
  tokenStore: memoryTokenStore(),
  dpop: await webCryptoDpopSigner(),
});
const identity = createIdentityClient({
  issuer: values.issuer,
  clientId: values['client-id'],
  session,
});

const flow = await identity.startLogin();
await identity.requestCode(flow, values.email);
const rl = createInterface({ input: process.stdin, output: process.stderr });
const code = (await rl.question(`code sent to ${values.email}: `)).trim();
rl.close();
const { registered } = await identity.verifyCode(flow, code);
console.log(`signed in${registered ? ' (new account)' : ''}`);

try {
  const commerce = createStorefrontClient({
    baseUrl: values.commerce,
    publishableKey: values['publishable-key'],
    session,
  });
  const account = await commerce.account.get();
  console.log(`email: ${account.email ?? '(none)'}`);
  console.log(`orders: ${account.orders.length}`);
} finally {
  await identity.signOut();
  console.log('signed out');
}
