import { defineConfig } from 'vitest/config';

import ember from './vite/index.ts';

// The adapter's own Vite plugin compiles the .gts components and decorators for the tests.
export default defineConfig({
  plugins: [ember()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,gts}'],
  },
});
