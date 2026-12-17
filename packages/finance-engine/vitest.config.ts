import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { name: 'finance-engine', environment: 'node', include: ['src/**/*.test.ts'] },
});
