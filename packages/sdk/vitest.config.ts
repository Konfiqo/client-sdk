import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@konfiqo/client/commerce': fileURLToPath(
        new URL('../client/src/commerce/index.ts', import.meta.url),
      ),
    },
  },
  test: { name: 'sdk', include: ['src/**/*.test.ts'] },
});
