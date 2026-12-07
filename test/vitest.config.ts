import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Root-level checks over the built packages (`npm run test:parity`). Not part
// of `npm test`, which runs each package's own suite before any build.
export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  test: { name: 'parity', include: ['test/**/*.test.ts'] },
});
