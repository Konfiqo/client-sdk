import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const source = (path: string) =>
  fileURLToPath(new URL(`../${path}`, import.meta.url));
const mocks = fileURLToPath(new URL('./src/test-mocks.ts', import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      // The client from source, so tests run without a build.
      {
        find: /^@konfiqo\/client$/,
        replacement: source('client/src/index.ts'),
      },
      {
        find: /^@konfiqo\/client\/commerce$/,
        replacement: source('client/src/commerce/index.ts'),
      },
      {
        find: /^@konfiqo\/client\/loyalty$/,
        replacement: source('client/src/loyalty/index.ts'),
      },
      {
        find: /^@konfiqo\/client\/notifications$/,
        replacement: source('client/src/notifications/index.ts'),
      },
      {
        find: /^@konfiqo\/client\/wallet$/,
        replacement: source('client/src/wallet/index.ts'),
      },
      {
        find: /^@konfiqo\/client\/content$/,
        replacement: source('client/src/content/index.ts'),
      },
      {
        find: /^@konfiqo\/client\/identity$/,
        replacement: source('client/src/identity/index.ts'),
      },
      {
        find: /^@konfiqo\/client-react$/,
        replacement: source('react/src/index.ts'),
      },
      // The Expo modules need a native runtime; tests use in-memory mocks.
      { find: /^expo-crypto$/, replacement: mocks },
      { find: /^expo-secure-store$/, replacement: mocks },
    ],
  },
  test: {
    name: 'react-native',
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
