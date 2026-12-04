// What each app sends the browser: the JS a first load downloads, raw, gzip and brotli, and which packages it's
// made of (attributed through the hidden source maps). `node bundle-size.mjs` prints JSON.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const here = fileURLToPath(new URL('.', import.meta.url));
const B64 = Object.fromEntries(
  [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((c, i) => [c, i]),
);

function decodeLine(line) {
  const segments = [];
  let i = 0;
  while (i < line.length) {
    const fields = [];
    while (i < line.length && line[i] !== ',') {
      let value = 0,
        shift = 0,
        digit;
      do {
        digit = B64[line[i++]];
        value += (digit & 31) << shift;
        shift += 5;
      } while (digit & 32);
      fields.push(value & 1 ? -(value >>> 1) : value >>> 1);
    }
    segments.push(fields);
    i++;
  }
  return segments;
}

function packageOf(source) {
  const match = source.match(/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)/);
  if (match) return match[1];
  if (source.includes('packages/inertia-ember/')) return 'inertia-ember';
  return '(app)';
}

// Bytes of minified code per package: each mapped segment owns the code up to the next segment on its line.
function attribute(code, map) {
  const lines = code.split('\n');
  const mappings = map.mappings.split(';');
  const bytes = {};
  let sourceIndex = 0;
  lines.forEach((text, lineNumber) => {
    let column = 0;
    let owner = null;
    let generated = 0;
    for (const fields of decodeLine(mappings[lineNumber] ?? '')) {
      column += fields[0];
      const key = owner ?? '(unmapped)';
      bytes[key] = (bytes[key] ?? 0) + (column - generated);
      generated = column;
      if (fields.length >= 4) {
        sourceIndex += fields[1];
        owner = packageOf(map.sources[sourceIndex]);
      } else {
        owner = null;
      }
    }
    const key = owner ?? '(unmapped)';
    bytes[key] = (bytes[key] ?? 0) + (text.length + 1 - generated);
  });
  return bytes;
}

export function bundleSizes(app) {
  const client = join(here, 'dist', app, 'client');
  const manifest = JSON.parse(readFileSync(join(client, '.vite/manifest.json'), 'utf8'));
  const entry = Object.values(manifest).find((chunk) => chunk.isEntry);
  // The entry and what it imports statically: everything a first load downloads (the pages are in it, eagerly).
  const files = new Set([entry.file]);
  const walk = (chunk) =>
    (chunk.imports ?? []).forEach((key) => {
      files.add(manifest[key].file);
      walk(manifest[key]);
    });
  walk(entry);

  let raw = 0,
    gzip = 0,
    brotli = 0;
  const packages = {};
  for (const file of files) {
    const code = readFileSync(join(client, file));
    raw += code.length;
    gzip += gzipSync(code, { level: 9 }).length;
    brotli += brotliCompressSync(code, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
    const mapPath = join(client, `${file}.map`);
    if (existsSync(mapPath)) {
      const map = JSON.parse(readFileSync(mapPath, 'utf8'));
      for (const [name, size] of Object.entries(attribute(code.toString(), map)))
        packages[name] = (packages[name] ?? 0) + size;
    } else {
      packages['(unmapped)'] = (packages['(unmapped)'] ?? 0) + code.length;
    }
  }
  return { files: [...files], raw, gzip, brotli, packages };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(
    JSON.stringify(Object.fromEntries(['react', 'vue', 'ember'].map((app) => [app, bundleSizes(app)])), null, 2),
  );
}
