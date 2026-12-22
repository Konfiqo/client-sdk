import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts', 'content/index': 'src/content/index.ts' },
  format: ['esm', 'cjs'],
  // The entries share no code; without splitting the root stays one file,
  // with no chunk for the ESM `require` shim `./content` needs.
  splitting: false,
  // The client stays an import (never inlined) in both the code and the
  // `.d.ts`, so consumers get its published types, not its sources.
  dts: { resolve: false },
  clean: true,
  sourcemap: true,
  target: 'es2022',
  external: [
    '@konfiqo/client',
    '@konfiqo/client/commerce',
    '@konfiqo/client/loyalty',
    '@konfiqo/client/notifications',
    '@konfiqo/client/wallet',
    '@konfiqo/client/content',
    '@konfiqo/client/identity',
    '@konfiqo/client-react',
    'expo-crypto',
    'expo-secure-store',
    'expo-image',
    'react',
    'react/jsx-runtime',
    'react-native',
    /^@noble\//,
  ],
});
