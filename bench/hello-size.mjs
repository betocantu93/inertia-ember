// The frameworks alone, without Inertia: a counter button in each, built the same way. `node hello-size.mjs`
// prints JSON.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

import react from '@vitejs/plugin-react';
import vue from '@vitejs/plugin-vue';
import ember from 'inertia-ember/vite';
import { build } from 'vite';

const root = fileURLToPath(new URL('./hello', import.meta.url));
const APPS = [
  ['react', 'react.tsx', () => [react()]],
  ['vue', 'vue.ts', () => [vue()]],
  ['ember', 'ember.ts', () => [ember({ experimental: { polarisBundle: true } })]],
];
const result = {};

for (const [name, entry, plugins] of APPS) {
  const outDir = fileURLToPath(new URL(`./dist/hello/${name}`, import.meta.url));
  await build({
    configFile: false,
    root,
    mode: 'production',
    logLevel: 'silent',
    plugins: plugins(),
    define: { 'process.env.NODE_ENV': '"production"' },
    build: { outDir, emptyOutDir: true, rollupOptions: { input: `${root}/${entry}` } },
  });

  let raw = 0,
    gzip = 0,
    brotli = 0;
  for (const file of readdirSync(`${outDir}/assets`).filter((f) => f.endsWith('.js'))) {
    const code = readFileSync(`${outDir}/assets/${file}`);
    raw += code.length;
    gzip += gzipSync(code, { level: 9 }).length;
    brotli += brotliCompressSync(code, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
  }
  result[name] = { raw, gzip, brotli };
}

console.log(JSON.stringify(result));
