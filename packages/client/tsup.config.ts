import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts', 'commerce/index': 'src/commerce/index.ts' },
  format: ['esm', 'cjs'],
  dts: true,
  // Shared code (the transport, `KonfiqoError`) goes into one chunk that
  // both entries import, in CJS too: a second copy of the base class would
  // make `instanceof KonfiqoError` false across `.` and `./commerce`.
  splitting: true,
  clean: true,
  sourcemap: true,
  target: 'es2022',
});
