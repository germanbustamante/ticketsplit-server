import { defineConfig } from 'vitest/config';

// Unit tests: no database, no network. `*.e2e-spec.ts` run with vitest.config.e2e.ts.
export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['src/**/*.spec.ts'],
  },
});
