// Builds the package to dist/: JavaScript through Babel (TypeScript out, decorators compiled, `<template>` turned
// into `precompileTemplate` for the app's own Ember build to finish), declarations from Glint. Relative imports
// of `.ts`/`.gts` files point at the `.js` files built from them.
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { transformAsync } from '@babel/core';
import { Preprocessor } from 'content-tag';

const require = createRequire(import.meta.url);
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(root, 'dist');
const SOURCE = /\.(ts|gts)$/;
const RELATIVE_TS = /^(\.{1,2}\/.*)\.g?ts$/;

const rewriteImports = () => {
  const rewrite = (source) => {
    if (source && RELATIVE_TS.test(source.value)) {
      source.value = source.value.replace(RELATIVE_TS, '$1.js');
    }
  };

  return {
    visitor: {
      ImportDeclaration: (path) => rewrite(path.node.source),
      ExportNamedDeclaration: (path) => rewrite(path.node.source),
      ExportAllDeclaration: (path) => rewrite(path.node.source),
      CallExpression: (path) => {
        if (path.node.callee.type === 'Import' && path.node.arguments[0]?.type === 'StringLiteral') {
          rewrite(path.node.arguments[0]);
        }
      },
    },
  };
};

async function* files(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);

    if (entry.isDirectory()) {
      yield* files(path);
    } else if (SOURCE.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      yield path;
    }
  }
}

async function compile(file) {
  const code = await readFile(file, 'utf8');
  const isTemplate = file.endsWith('.gts');
  const source = isTemplate ? new Preprocessor().process(code, { filename: file }).code : code;

  const result = await transformAsync(source, {
    babelrc: false,
    configFile: false,
    filename: file.replace(/\.gts$/, '.ts'),
    plugins: [
      [
        require.resolve('@babel/plugin-transform-typescript'),
        { allowDeclareFields: true, onlyRemoveTypeImports: true },
      ],
      [require.resolve('decorator-transforms'), { runtime: { import: 'decorator-transforms/runtime' } }],
      [require.resolve('babel-plugin-ember-template-compilation'), { targetFormat: 'hbs' }],
      rewriteImports,
    ],
  });

  const target = join(out, relative(root, file)).replace(SOURCE, '.js');
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, result.code + '\n');
}

async function fixDeclarations(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);

    if (entry.isDirectory()) {
      await fixDeclarations(path);
    } else if (entry.name.endsWith('.d.ts')) {
      const text = await readFile(path, 'utf8');
      await writeFile(path, text.replace(/(from\s+|import\()(['"])(\.{1,2}\/[^'"]*?)\.g?ts\2/g, '$1$2$3.js$2'));
    }
  }
}

await rm(out, { recursive: true, force: true });

for (const dir of ['src', 'vite']) {
  for await (const file of files(join(root, dir))) {
    await compile(file);
  }
}

execFileSync(
  join(root, 'node_modules/.bin/ember-tsc'),
  ['-p', 'tsconfig.json', '--declaration', '--emitDeclarationOnly'],
  {
    cwd: root,
    stdio: 'inherit',
  },
);
await fixDeclarations(out);

console.log(`Built ${relative(process.cwd(), out) || 'dist'}`);
