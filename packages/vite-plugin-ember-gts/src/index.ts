// Vite support for Ember outside ember-cli: compiles `.gjs`/`.gts` and decorators, and resolves the `@ember/*` and
// `@glimmer/*` modules that ship inside ember-source. Works for any Ember 7 app built with Vite, in the browser, in
// server renders and in Vitest.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { type TransformOptions, transformAsync } from '@babel/core';
import { Preprocessor } from 'content-tag';
import type { Plugin } from 'vite';

import { nonTrackingSsrPlugin } from './non-tracking-ssr.ts';
import { polarisBundlePlugin } from './polaris-bundle.ts';
import { condenseWhitespace, stripSsrModifiers } from './template-transforms.ts';

const require = createRequire(import.meta.url);
const TEMPLATE_FILE = /\.(gjs|gts)$/;
const SCRIPT_FILE = /\.(gjs|gts|js|ts|mjs|mts)$/;
const NEEDS_BABEL = /@[a-zA-Z_$][\w$]*|precompileTemplate|<template[\s>]/;
// The ESM build of the decorator runtime; require.resolve would pick the CommonJS one.
const DECORATOR_RUNTIME = fileURLToPath(import.meta.resolve('decorator-transforms/runtime'));
// Always excluded from pre-bundling and bundled into server builds: Node can't load them as they ship.
const EMBER_PACKAGES = ['ember-source', '@glimmer/component'];

/** The file a transform is about to compile, for {@link EmberGtsOptions.extend}. */
export interface CompileContext {
  /** The file's path, without a query string. */
  file: string;
  /** The file's source as Vite handed it over, before `<template>` is turned into JavaScript. */
  code: string;
  /** Whether the file has `<template>` tags (`.gjs` or `.gts`). */
  template: boolean;
  /** Whether this is a server-side transform. */
  ssr: boolean;
  /** Whether Vite is building (`vite build`) rather than serving. */
  build: boolean;
}

/** What a plugin built on this one adds to the compilation of one file. */
export interface CompileExtension {
  /** Glimmer AST plugins, run after this plugin's own template transforms. */
  templateTransforms?: unknown[];
  /** Babel plugins, run after the template compiler. */
  babelPlugins?: unknown[];
  /** Changes the compiled code, for example to append imports. Runs once Babel is done. */
  finish?: (code: string) => string;
}

export interface EmberGtsOptions {
  /**
   * Extra files to compile. Every source file outside `node_modules` is compiled already, and the packages in
   * `packages`; return `true` for any other dependency that ships `.gts` or decorators.
   */
  include?: (id: string) => boolean;
  /**
   * Dependencies that ship `.gts` files, decorators or `precompileTemplate` calls. Their files are compiled, they are
   * left out of Vite's dependency pre-bundling (which would skip the template compiler), and server builds bundle them.
   */
  packages?: string[];
  /**
   * How template whitespace is compiled: `'condense'` (default) strips indentation-only text nodes between lines and
   * collapses multiline whitespace like Vue/JSX while preserving `<pre>`, `<textarea>`, `<script>`, `<style>`, and
   * inline spaces on the same line. Set `'preserve'` to keep Glimmer's default whitespace.
   */
  whitespace?: 'condense' | 'preserve';
  /** Opt-in experimental optimizations. Disabled by default. */
  experimental?: {
    /**
     * Disables Glimmer autotracking and updating-VM bookkeeping during non-interactive (`isInteractive: false`) server
     * renders, and strips element modifiers (which never run on the server) from templates in server builds. Only
     * affects server transforms; client bundles are untouched.
     */
    nonTrackingSsr?: boolean;
    /**
     * Polaris-only bundle optimizer for apps that use `@glimmer/component` + `<template>` (no classic `@ember/component`
     * subclasses or `{{outlet}}`). Strips classic Ember dead code (`@ember/component`, `setup-registry`,
     * `rehydrate-builder`), inlines client `VM._execute()`, and fast-paths `protocolForUrl()` for safe URL prefixes.
     */
    polarisBundle?: boolean;
  };
  /**
   * For plugins built on this one: called for each file about to be compiled, returns template transforms, Babel
   * plugins or a final rewrite to add, or nothing.
   */
  extend?: (context: CompileContext) => CompileExtension | undefined;
}

/** Compiles Ember (`.gjs`/`.gts`, decorators, templates) in Vite, for the browser and for server renders. */
export default function ember(options: EmberGtsOptions = {}): Plugin[] {
  let emberRoot: string | undefined;
  let development = true;
  let isBuild = false;
  let packageRoots: string[] = [];
  let babelOptions: (
    typescript: boolean,
    ssr: boolean,
    extraTransforms?: unknown[],
    extraBabelPlugins?: unknown[],
  ) => TransformOptions = () => ({});
  const baseTransforms = options.whitespace === 'preserve' ? [] : [condenseWhitespace];
  const packages = options.packages ?? [];

  const shouldTransform = (id: string): boolean => {
    const file = id.split('?')[0] ?? id;

    if (!SCRIPT_FILE.test(file)) {
      return false;
    }

    if (TEMPLATE_FILE.test(file) || packageRoots.some((root) => file.startsWith(root))) {
      return true;
    }

    return !file.includes('/node_modules/') || Boolean(options.include?.(file));
  };

  return [
    ...(options.experimental?.nonTrackingSsr ? [nonTrackingSsrPlugin(() => emberRoot)] : []),
    ...(options.experimental?.polarisBundle ? [polarisBundlePlugin(() => emberRoot)] : []),
    {
      name: 'ember-gts:resolve',
      enforce: 'pre',

      config() {
        return {
          resolve: {
            extensions: ['.mjs', '.js', '.mts', '.ts', '.gjs', '.gts', '.json'],
          },
          optimizeDeps: {
            // Pre-bundling would skip the template compiler below.
            exclude: [...packages, ...EMBER_PACKAGES],
          },
          ssr: {
            // Node can't load these as they ship: .gts files, and @ember/* paths that only resolve below.
            noExternal: [...packages, ...EMBER_PACKAGES, /^@ember\//, /^@glimmer\//],
          },
        };
      },

      async configResolved(config) {
        development = config.command === 'serve' || config.mode !== 'production';
        isBuild = config.command === 'build';
        const stripModifiersOnSsr = Boolean(options.experimental?.nonTrackingSsr && isBuild);
        const resolvedSsrTransforms = stripModifiersOnSsr ? [...baseTransforms, stripSsrModifiers] : baseTransforms;

        const projectRequire = createRequire(join(config.root, 'package.json'));
        emberRoot = dirname(projectRequire.resolve('ember-source/package.json'));
        packageRoots = packages.flatMap((name) => {
          try {
            return [`${dirname(projectRequire.resolve(`${name}/package.json`)).replaceAll('\\', '/')}/`];
          } catch {
            return [];
          }
        });

        const compilerPath = join(emberRoot, 'dist/dev/packages/ember-template-compiler/index.js');
        const compiler = await import(pathToFileURL(compilerPath).href);

        babelOptions = (typescript, ssr, extraTransforms = [], extraBabelPlugins = []) => ({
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
            [
              require.resolve('babel-plugin-ember-template-compilation'),
              {
                compiler,
                targetFormat: 'wire',
                transforms: [...(ssr ? resolvedSsrTransforms : baseTransforms), ...extraTransforms],
              },
            ],
            ...(extraBabelPlugins as NonNullable<TransformOptions['plugins']>),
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
      name: 'ember-gts:compile',
      enforce: 'pre',

      async transform(code, id, transformOptions) {
        if (!shouldTransform(id)) {
          return null;
        }

        const file = id.split('?')[0] ?? id;
        const template = TEMPLATE_FILE.test(file);
        let source = code;
        let map: string | object | undefined;

        if (template) {
          const result = new Preprocessor().process(code, {
            filename: file,
            inline_source_map: false,
          });
          source = result.code;
          map = result.map;
        } else if (!NEEDS_BABEL.test(code)) {
          return null;
        }

        const ssr = Boolean(transformOptions?.ssr);
        const extension = options.extend?.({ file, code, template, ssr, build: isBuild });

        const result = await transformAsync(source, {
          ...babelOptions(
            /\.(gts|ts|mts)$/.test(file),
            ssr,
            extension?.templateTransforms ?? [],
            extension?.babelPlugins ?? [],
          ),
          filename: file.replace(/\.gjs$/, '.js').replace(/\.gts$/, '.ts'),
          inputSourceMap: map ? (typeof map === 'string' ? JSON.parse(map) : map) : undefined,
        });

        if (!result?.code) {
          return null;
        }

        const output = extension?.finish ? extension.finish(result.code) : result.code;

        return { code: output, map: result.map ?? null };
      },
    },
  ];
}

export { condenseWhitespace, stripSsrModifiers };
