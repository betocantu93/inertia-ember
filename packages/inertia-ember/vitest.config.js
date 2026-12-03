import { defineConfig } from 'vitest/config';

import ember from './vite/index.js';

// The adapter's own Vite plugin compiles the .gjs components and decorators for the tests.
export default defineConfig({
  plugins: [ember()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{js,gjs}'],
  },
});
