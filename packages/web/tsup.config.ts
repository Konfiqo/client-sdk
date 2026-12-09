import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts', 'react/index': 'src/react/index.ts' },
  format: ['esm', 'cjs'],
  // The client, `@konfiqo/client-react` and this package's own root stay imports
  // (never inlined) in both the code and the `.d.ts`: consumers then share
  // one `StorefrontError` class, one provider context and one Turnstile
  // loader with this package. `/react` keeps its source "use client"
  // directive; the root has none.
  dts: { resolve: false },
  clean: true,
  sourcemap: true,
  target: 'es2022',
  external: [
    'react',
    'react-dom',
    'react/jsx-runtime',
    '@konfiqo/client',
    '@konfiqo/client/commerce',
    '@konfiqo/client-react',
    '@konfiqo/web',
    '@markdoc/markdoc',
  ],
});
