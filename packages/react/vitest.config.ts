import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const source = (path: string) =>
  fileURLToPath(new URL(`../${path}`, import.meta.url));

export default defineConfig({
  resolve: {
    // The client from source, so tests run without a build.
    alias: [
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
        find: /^@konfiqo\/client\/branding$/,
        replacement: source('client/src/branding/index.ts'),
      },
      {
        find: /^@konfiqo\/client\/content$/,
        replacement: source('client/src/content/index.ts'),
      },
    ],
  },
  test: {
    name: 'react',
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    // `Secure` cookies are only stored on an https page.
    environmentOptions: { jsdom: { url: 'https://store.test/' } },
    // Node 25+ defines a global `localStorage` that shadows jsdom's unless
    // webstorage is switched off.
    poolOptions: {
      forks: { execArgv: ['--no-experimental-webstorage'] },
      threads: { execArgv: ['--no-experimental-webstorage'] },
    },
    setupFiles: ['./src/test-setup.ts'],
  },
});
