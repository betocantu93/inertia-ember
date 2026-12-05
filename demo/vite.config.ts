import inertia from '@inertiajs/vite';
import tailwindcss from '@tailwindcss/vite';
import ember, { framework } from 'inertia-ember/vite';
import laravel from 'laravel-vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [
    laravel({
      input: 'resources/js/app.ts',
      ssr: 'resources/js/ssr.ts',
      refresh: ['resources/views/**'],
      // The Rust server uses HTTP by default.
      detectTls: false,
    }),
    // Every experimental option on, with fastSsr() in ssr.ts and fastHydration() in app.ts.
    ember({ experimental: { nonTrackingSsr: true, inlinePlainLinks: true, polarisBundle: true, compileSsr: true } }),
    inertia({ frameworks: [framework] }),
    tailwindcss(),
  ],
  server: {
    host: 'localhost',
    // The app writes to storage/ and Cargo to target/: neither is a change to the frontend.
    watch: { ignored: ['**/storage/**', '**/target/**'] },
  },
  // Laravel runs the SSR server from `bootstrap/ssr/app.js`.
  build: isSsrBuild ? { rollupOptions: { output: { entryFileNames: 'app.js' } } } : {},
  // Bundle every dependency into the SSR build, so production runs `node bootstrap/ssr/app.js` without node_modules.
  ...(isSsrBuild ? { ssr: { noExternal: true } } : {}),
}));
