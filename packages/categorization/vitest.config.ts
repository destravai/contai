import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { name: 'categorization', environment: 'node', include: ['src/**/*.test.ts'] },
});
