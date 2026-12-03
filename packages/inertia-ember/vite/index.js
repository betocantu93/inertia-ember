// Vite support for Ember outside ember-cli: compiles `.gjs`/`.gts` and decorators, resolves the
// `@ember/*` and `@glimmer/*` modules that ship inside ember-source, and tells `@inertiajs/vite`
// how to find Ember pages.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { transformAsync } from '@babel/core';
import { Preprocessor } from 'content-tag';

const require = createRequire(import.meta.url);
const TEMPLATE_FILE = /\.(gjs|gts)$/;
const SCRIPT_FILE = /\.(gjs|gts|js|ts|mjs|mts)$/;
const NEEDS_BABEL = /@[a-zA-Z_$][\w$]*|precompileTemplate|<template[\s>]/;
// The ESM build of the decorator runtime; require.resolve would pick the CommonJS one.
const DECORATOR_RUNTIME = fileURLToPath(import.meta.resolve('decorator-transforms/runtime'));
const OWN_SOURCE = dirname(dirname(require.resolve('inertia-ember/package.json'))).replaceAll('\\', '/');

/**
 * Tells `@inertiajs/vite` how Ember pages look, so `createInertiaApp()` without a `resolve`
 * finds `./pages/**\/*.gjs` on its own.
 */
export const framework = {
  package: 'inertia-ember',
  extensions: ['.gjs', '.gts'],
  extractDefault: true,
  // Wraps the createInertiaApp() call in ssr.js: in dev Vite calls the default export per request, and the
  // production build also starts Inertia's SSR server.
  ssr: (configureCall, options) => `
import createServer, { renderToString } from 'inertia-ember/server'

const renderPromise = ${configureCall}

// Logged here so it never goes unhandled, and reported again per render by the SSR server
renderPromise.catch((error) => console.error(error))

const renderPage = async (page) => {
  const render = await renderPromise

  return render(page, renderToString)
}

if (import.meta.env.PROD) {
  createServer(renderPage${options})
}

export default renderPage
`,
};

/**
 * @param {object} [options]
 * @param {(id: string) => boolean} [options.include] Extra files to run through Babel. By default every
 *   source file outside node_modules is checked, plus this package itself.
 * @returns {import('vite').Plugin[]}
 */
export default function ember(options = {}) {
  let emberRoot;
  let development = true;
  let babelOptions;

  const shouldTransform = (id) => {
    const file = id.split('?')[0];

    if (!SCRIPT_FILE.test(file)) {
      return false;
    }

    if (TEMPLATE_FILE.test(file) || file.startsWith(OWN_SOURCE)) {
      return true;
    }

    return !file.includes('/node_modules/') || Boolean(options.include?.(file));
  };

  return [
    {
      name: 'inertia-ember:resolve',
      enforce: 'pre',

      config() {
        return {
          resolve: {
            extensions: ['.mjs', '.js', '.mts', '.ts', '.gjs', '.gts', '.json'],
          },
          optimizeDeps: {
            // Pre-bundling would skip the template compiler below.
            exclude: ['inertia-ember', 'ember-source', '@glimmer/component'],
          },
          ssr: {
            // Node can't load these as they ship: .gjs files, and @ember/* paths that only resolve below.
            noExternal: ['inertia-ember', 'ember-source', '@glimmer/component', /^@ember\//, /^@glimmer\//],
          },
        };
      },

      async configResolved(config) {
        development = config.command === 'serve' || config.mode !== 'production';

        const projectRequire = createRequire(join(config.root, 'package.json'));
        emberRoot = dirname(projectRequire.resolve('ember-source/package.json'));

        const compilerPath = join(emberRoot, 'dist/dev/packages/ember-template-compiler/index.js');
        const compiler = await import(pathToFileURL(compilerPath).href);

        babelOptions = (typescript) => ({
          babelrc: false,
          configFile: false,
          sourceMaps: true,
          plugins: [
            ...(typescript
              ? [
                  [
                    require.resolve('@babel/plugin-transform-typescript'),
                    { allowDeclareFields: true, onlyRemoveTypeImports: true },
                  ],
                ]
              : []),
            [require.resolve('decorator-transforms'), { runtime: { import: DECORATOR_RUNTIME } }],
            [require.resolve('babel-plugin-ember-template-compilation'), { compiler, targetFormat: 'wire' }],
          ],
        });
      },

      resolveId(source) {
        if (!emberRoot || !/^(@ember|@glimmer)\/|^ember$/.test(source)) {
          return null;
        }

        // `@glimmer/component` is its own package; everything else ships inside ember-source.
        if (source === '@glimmer/component' || source.startsWith('@glimmer/component/')) {
          return null;
        }

        const base = join(emberRoot, 'dist', development ? 'dev' : 'prod', 'packages', source);

        for (const candidate of [`${base}.js`, join(base, 'index.js')]) {
          if (existsSync(candidate)) {
            return candidate;
          }
        }

        return null;
      },
    },
    {
      name: 'inertia-ember:compile',
      enforce: 'pre',

      async transform(code, id) {
        if (!shouldTransform(id)) {
          return null;
        }

        const file = id.split('?')[0];
        let source = code;
        let map;

        if (TEMPLATE_FILE.test(file)) {
          const result = new Preprocessor().process(code, {
            filename: file,
            inline_source_map: false,
          });
          source = result.code;
          map = result.map;
        } else if (!NEEDS_BABEL.test(code)) {
          return null;
        }

        const result = await transformAsync(source, {
          ...babelOptions(/\.(gts|ts|mts)$/.test(file)),
          filename: file.replace(/\.gjs$/, '.js').replace(/\.gts$/, '.ts'),
          inputSourceMap: map ? (typeof map === 'string' ? JSON.parse(map) : map) : undefined,
        });

        return result ? { code: result.code, map: result.map } : null;
      },
    },
  ];
}
