import { defineConfig } from 'vitest/config';

// End-to-end: the real app against a real PostgreSQL started by Testcontainers (Docker needed).
export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});
