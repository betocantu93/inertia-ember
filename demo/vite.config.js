import inertia from '@inertiajs/vite';
import tailwindcss from '@tailwindcss/vite';
import ember, { framework } from 'inertia-ember/vite';
import laravel from 'laravel-vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    laravel({
      input: 'resources/js/app.js',
      refresh: ['resources/views/**'],
      // The Rust server uses HTTP by default.
      detectTls: false,
    }),
    ember(),
    inertia({ frameworks: [framework], ssr: false }),
    tailwindcss(),
  ],
  server: {
    host: 'localhost',
    // The app writes to storage/ and Cargo to target/: neither is a change to the frontend.
    watch: { ignored: ['**/storage/**', '**/target/**'] },
  },
});
