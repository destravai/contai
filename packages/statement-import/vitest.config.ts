import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { name: 'statement-import', environment: 'node', include: ['src/**/*.test.ts'] },
});
