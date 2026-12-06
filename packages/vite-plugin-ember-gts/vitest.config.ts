import { defineConfig } from 'vitest/config';

import ember from './src/index.ts';

// The plugin compiles its own tests' .gts components, the way it would in an app's Vitest setup.
export default defineConfig({
  plugins: [ember()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,gts}'],
  },
});
