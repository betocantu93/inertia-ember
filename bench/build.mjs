// Builds each app twice with Vite in production mode: the browser bundle (dist/<app>/client, with a manifest) and
// the SSR bundle (dist/<app>/ssr/ssr.js, every dependency bundled in, as the demo's SSR build does).
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import vue from '@vitejs/plugin-vue';
import ember from 'inertia-ember/vite';
import { build } from 'vite';

const here = fileURLToPath(new URL('.', import.meta.url));

export const APPS = {
  react: { plugins: () => [react()], client: 'app.tsx', ssr: 'ssr.tsx' },
  vue: { plugins: () => [vue()], client: 'app.ts', ssr: 'ssr.ts' },
  ember: {
    plugins: () => [
      ember({
        experimental: {
          nonTrackingSsr: true,
          inlinePlainLinks: true,
          polarisBundle: true,
          compileSsr: true,
        },
      }),
    ],
    client: 'app.ts',
    ssr: 'ssr.ts',
  },
};

const only = process.argv.slice(2);

for (const [name, app] of Object.entries(APPS)) {
  if (only.length && !only.includes(name)) continue;

  for (const ssr of [false, true]) {
    await build({
      configFile: false,
      root: `${here}apps/${name}`,
      mode: 'production',
      logLevel: 'warn',
      plugins: app.plugins(),
      define: { 'process.env.NODE_ENV': '"production"' },
      build: {
        outDir: `${here}dist/${name}/${ssr ? 'ssr' : 'client'}`,
        emptyOutDir: true,
        manifest: !ssr,
        // For bundle-size.mjs only: "hidden" leaves the bundle itself unchanged (no sourceMappingURL comment).
        sourcemap: ssr ? false : 'hidden',
        ssr: ssr ? app.ssr : undefined,
        rollupOptions: ssr ? { output: { entryFileNames: 'ssr.js' } } : { input: `${here}apps/${name}/${app.client}` },
      },
      ssr: { noExternal: true },
    });
  }

  console.log(`built ${name}`);
}
