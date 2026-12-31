import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'commerce/index': 'src/commerce/index.ts',
    'identity/index': 'src/identity/index.ts',
    'loyalty/index': 'src/loyalty/index.ts',
    'notifications/index': 'src/notifications/index.ts',
    'wallet/index': 'src/wallet/index.ts',
    'content/index': 'src/content/index.ts',
    'branding/index': 'src/branding/index.ts',
  },
  format: ['esm', 'cjs'],
  dts: true,
  // Shared code (the transport, `KonfiqoError`) goes into one chunk that
  // every entry imports, in CJS too: a second copy of the base class would
  // make `instanceof KonfiqoError` false across entries.
  splitting: true,
  clean: true,
  sourcemap: true,
  target: 'es2022',
});
