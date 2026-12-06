import { defineConfig } from 'vitest/config';

// Tests de bout en bout : tournent contre les bases de dev (docker compose up -d).
export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
  },
});
