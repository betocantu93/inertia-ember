// Vite support for Ember outside ember-cli: compiles `.gjs`/`.gts` and decorators, resolves the
// `@ember/*` and `@glimmer/*` modules that ship inside ember-source, and tells `@inertiajs/vite`
// how to find Ember pages.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { type TransformOptions, transformAsync } from '@babel/core';
import { Preprocessor } from 'content-tag';
import type { Plugin } from 'vite';

import { createAttachSsrBabelPlugin, createCompileSsrAstPlugin, findSsrModuleImports } from './compile-ssr.ts';
import { createInlinePlainLinksTransform, findInertiaLinkNames } from './inline-plain-links.ts';
import { nonTrackingSsrPlugin } from './non-tracking-ssr.ts';
import { polarisBundlePlugin } from './polaris-bundle.ts';

const require = createRequire(import.meta.url);
const TEMPLATE_FILE = /\.(gjs|gts)$/;
const SCRIPT_FILE = /\.(gjs|gts|js|ts|mjs|mts)$/;
const NEEDS_BABEL = /@[a-zA-Z_$][\w$]*|precompileTemplate|<template[\s>]/;
// The ESM build of the decorator runtime; require.resolve would pick the CommonJS one.
const DECORATOR_RUNTIME = fileURLToPath(import.meta.resolve('decorator-transforms/runtime'));
// This package's own files (its dist/ has `precompileTemplate` calls for the app's template compiler to finish).
const OWN_SOURCE = `${dirname(require.resolve('inertia-ember/package.json')).replaceAll('\\', '/')}/`;

/**
 * Tells `@inertiajs/vite` how Ember pages look, so `createInertiaApp()` without a `resolve`
 * finds `./pages/**\/*.gts` on its own.
 */
export interface FrameworkConfig {
  package: string;
  extensions: string[];
  extractDefault: boolean;
  ssr: (configureCall: string, options: string) => string;
}

export const framework: FrameworkConfig = {
  package: 'inertia-ember',
  extensions: ['.gjs', '.gts'],
  extractDefault: true,
  // Wraps the createInertiaApp() call in ssr.ts: in dev Vite calls the default export per request, and the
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

const PRESERVE_WHITESPACE_TAGS = new Set(['pre', 'textarea', 'script', 'style']);
const HTML_WS_ONLY = /^[ \t\r\n\f]*$/;
const HAS_NEWLINE = /[\r\n]/;
const LEADING_WS = /^[ \t\r\n\f]+/;
const LEADING_NEWLINE_WS = /^[ \t\f]*[\r\n][ \t\r\n\f]*/;
const TRAILING_NEWLINE_WS = /[ \t\r\n\f]*[\r\n][ \t\f]*$/;
const HTML_WS_RUN = /[ \t\r\n\f]+/g;

interface AstLocation {
  start: { line: number; column: number };
}

interface AstNode {
  type: string;
  chars?: string;
  loc?: AstLocation;
}

const isComment = (node: AstNode): boolean =>
  node.type === 'CommentStatement' || node.type === 'MustacheCommentStatement';

const startsLine = (node: AstNode): boolean =>
  Boolean(node.loc && node.loc.start.line > 1 && node.loc.start.column === 0);

function condenseNodes(nodes: AstNode[], isBlock = false): void {
  const originalLength = nodes.length;
  let write = 0;

  for (let i = 0; i < originalLength; i++) {
    const node = nodes[i]!;

    if (node.type === 'TextNode') {
      const chars = node.chars ?? '';

      if (HTML_WS_ONLY.test(chars)) {
        const isBoundary = i === 0 || i === originalLength - 1;

        if (HAS_NEWLINE.test(chars) || startsLine(node) || (isBoundary && (!isBlock || originalLength > 1))) {
          continue;
        }

        node.chars = chars.length > 0 ? ' ' : '';
      }
    }

    nodes[write++] = node;
  }

  nodes.length = write;

  let first = 0;
  while (first < nodes.length && isComment(nodes[first]!)) {
    first++;
  }

  let last = nodes.length - 1;
  while (last >= 0 && isComment(nodes[last]!)) {
    last--;
  }

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;

    if (node.type !== 'TextNode') {
      continue;
    }

    let chars = node.chars ?? '';

    if (i === first) {
      chars = startsLine(node) ? chars.replace(LEADING_WS, '') : chars.replace(LEADING_NEWLINE_WS, '');
    }

    if (i === last) {
      chars = chars.replace(TRAILING_NEWLINE_WS, '');
    }

    node.chars = chars.replace(HTML_WS_RUN, ' ');
  }
}

function condenseWhitespace() {
  let preserveDepth = 0;

  return {
    name: 'inertia-ember:condense-whitespace',
    visitor: {
      Template(node: { body: AstNode[] }) {
        condenseNodes(node.body);
      },
      Block(node: { body: AstNode[] }) {
        if (preserveDepth === 0) {
          condenseNodes(node.body, true);
        }
      },
      ElementNode: {
        enter(node: { tag: string; children: AstNode[] }) {
          if (PRESERVE_WHITESPACE_TAGS.has(node.tag.toLowerCase())) {
            preserveDepth++;
          } else if (preserveDepth === 0) {
            condenseNodes(node.children);
          }
        },
        exit(node: { tag: string }) {
          if (PRESERVE_WHITESPACE_TAGS.has(node.tag.toLowerCase())) {
            preserveDepth--;
          }
        },
      },
    },
  };
}

function stripSsrModifiers() {
  return {
    name: 'inertia-ember:strip-ssr-modifiers',
    visitor: {
      ElementNode(node: { modifiers?: unknown[] }) {
        if (node.modifiers && node.modifiers.length > 0) {
          node.modifiers.length = 0;
        }
      },
    },
  };
}

export interface EmberPluginOptions {
  /**
   * Extra files to run through Babel. By default every source file outside node_modules is checked, plus this
   * package itself.
   */
  include?: (id: string) => boolean;
  /**
   * How template whitespace is compiled: `'condense'` (default) strips indentation-only text nodes between lines and
   * collapses multiline whitespace like Vue/JSX while preserving `<pre>`, `<textarea>`, `<script>`, `<style>`, and
   * inline spaces on the same line. Set `'preserve'` to keep Glimmer's default whitespace.
   */
  whitespace?: 'condense' | 'preserve';
  /** Opt-in experimental optimizations. Disabled by default. */
  experimental?: {
    /**
     * Disables Glimmer autotracking and updating-VM bookkeeping during non-interactive (`isInteractive: false`) SSR
     * renders, and strips element modifiers (which never run on the server) from SSR templates. Only affects SSR
     * environments; client bundles are untouched.
     */
    nonTrackingSsr?: boolean;
    /**
     * Lowers static plain `<Link @href="...">...</Link>` invocations (imported from `inertia-ember`, with only a
     * string/concat `@href`) directly to `<a href="..." data-inertia-link>...</a>` at build time, eliminating
     * per-link Glimmer component overhead across SSR, hydration, and client visits.
     */
    inlinePlainLinks?: boolean;
    /**
     * Polaris-only bundle optimizer for apps that use `@glimmer/component` + `<template>` (no classic `@ember/component`
     * subclasses or `{{outlet}}`). Strips classic Ember dead code (`@ember/component`, `setup-registry`,
     * `rehydrate-builder`), inlines client `VM._execute()`, and fast-paths `protocolForUrl()` for safe URL prefixes.
     */
    polarisBundle?: boolean;
    /**
     * Compiles eligible `<template>` components during production SSR builds directly to JS string-builder functions
     * emitting exact `fastSsr()` (`<!--%+i:0%-->`) hydration markup, falling back transparently to Glimmer VM for
     * unsupported constructs. Pair with `fastSsr()` from `inertia-ember/experimental/server`. Only affects SSR builds;
     * client bundles are untouched.
     */
    compileSsr?: boolean;
  };
}

/** Compiles Ember (`.gjs`/`.gts`, decorators, templates) in Vite, for the browser and for SSR. */
export default function ember(options: EmberPluginOptions = {}): Plugin[] {
  let emberRoot: string | undefined;
  let development = true;
  let isBuild = false;
  let babelOptions: (
    typescript: boolean,
    ssr: boolean,
    extraTransforms?: unknown[],
    extraBabelPlugins?: unknown[],
  ) => TransformOptions = () => ({});
  const baseTransforms = options.whitespace === 'preserve' ? [] : [condenseWhitespace];

  const shouldTransform = (id: string): boolean => {
    const file = id.split('?')[0] ?? id;

    if (!SCRIPT_FILE.test(file)) {
      return false;
    }

    if (TEMPLATE_FILE.test(file) || file.startsWith(OWN_SOURCE)) {
      return true;
    }

    return !file.includes('/node_modules/') || Boolean(options.include?.(file));
  };

  return [
    ...(options.experimental?.nonTrackingSsr ? [nonTrackingSsrPlugin(() => emberRoot)] : []),
    ...(options.experimental?.polarisBundle ? [polarisBundlePlugin(() => emberRoot, OWN_SOURCE)] : []),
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
            // Node can't load these as they ship: .gts files, and @ember/* paths that only resolve below.
            noExternal: ['inertia-ember', 'ember-source', '@glimmer/component', /^@ember\//, /^@glimmer\//],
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

        const root = dirname(projectRequire.resolve('ember-source/package.json'));
        const compilerPath = join(root, 'dist/dev/packages/ember-template-compiler/index.js');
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
      name: 'inertia-ember:compile',
      enforce: 'pre',

      async transform(code, id, transformOptions) {
        if (!shouldTransform(id)) {
          return null;
        }

        const file = id.split('?')[0] ?? id;
        let source = code;
        let map: string | object | undefined;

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

        const ssr = Boolean(transformOptions?.ssr);
        const extraTransforms: unknown[] = [];
        const extraBabelPlugins: unknown[] = [];
        let didInlineLink = false;
        let didAttachSsr = false;

        const isOwnImplementation = file.startsWith(`${OWN_SOURCE}src/`) || file.startsWith(`${OWN_SOURCE}dist/`);

        if (options.experimental?.inlinePlainLinks && TEMPLATE_FILE.test(file) && !isOwnImplementation) {
          const linkNames = findInertiaLinkNames(code);

          if (linkNames.size > 0) {
            extraTransforms.push(
              createInlinePlainLinksTransform(linkNames, () => {
                didInlineLink = true;
              }),
            );
          }
        }

        if (options.experimental?.compileSsr && isBuild && ssr && TEMPLATE_FILE.test(file) && !isOwnImplementation) {
          const compiledFns: Array<string | null> = [];
          const imports = findSsrModuleImports(code);

          extraTransforms.push(createCompileSsrAstPlugin(imports, compiledFns));
          extraBabelPlugins.push(
            createAttachSsrBabelPlugin(compiledFns, () => {
              didAttachSsr = true;
            }),
          );
        }

        const result = await transformAsync(source, {
          ...babelOptions(/\.(gts|ts|mts)$/.test(file), ssr, extraTransforms, extraBabelPlugins),
          filename: file.replace(/\.gjs$/, '.js').replace(/\.gts$/, '.ts'),
          inputSourceMap: map ? (typeof map === 'string' ? JSON.parse(map) : map) : undefined,
        });

        if (!result?.code) {
          return null;
        }

        let output = result.code;

        if (didInlineLink && !ssr) {
          output +=
            "\nimport { ensureDocumentDelegatedClick as __inertiaEnsurePlainLinks } from 'inertia-ember/experimental';\n__inertiaEnsurePlainLinks();\n";
        }

        if (didAttachSsr) {
          output += "\nimport { __ssr as __inertiaSsr } from 'inertia-ember/experimental/server';\n";
        }

        return { code: output, map: result.map ?? null };
      },
    },
  ];
}
