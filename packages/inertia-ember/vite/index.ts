// inertia-ember's Vite plugin: vite-plugin-ember-gts compiles `.gjs`/`.gts` and decorators and resolves the
// `@ember/*` and `@glimmer/*` modules; this adds inertia-ember's own options (inlinePlainLinks, compileSsr, its part of
// polarisBundle) and tells `@inertiajs/vite` how to find Ember pages.
import { createRequire } from 'node:module';
import { dirname } from 'node:path';

import type { Plugin } from 'vite';
import emberGts, { type CompileExtension, type EmberGtsOptions } from 'vite-plugin-ember-gts';

import { createAttachSsrBabelPlugin, createCompileSsrAstPlugin, findSsrModuleImports } from './compile-ssr.ts';
import { createInlinePlainLinksTransform, findInertiaLinkNames } from './inline-plain-links.ts';
import { stripRehydrationBuilderPlugin } from './strip-rehydration-builder.ts';

const require = createRequire(import.meta.url);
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

export interface EmberPluginOptions extends Omit<EmberGtsOptions, 'experimental' | 'extend'> {
  /** Opt-in experimental optimizations. Disabled by default. */
  experimental?: NonNullable<EmberGtsOptions['experimental']> & {
    /**
     * Lowers static plain `<Link @href="...">...</Link>` invocations (imported from `inertia-ember`, with only a
     * string/concat `@href`) directly to `<a href="..." data-inertia-link>...</a>` at build time, eliminating
     * per-link Glimmer component overhead across SSR, hydration, and client visits.
     */
    inlinePlainLinks?: boolean;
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
  const { inlinePlainLinks, compileSsr, ...experimental } = options.experimental ?? {};

  const extend = ({ file, code, template, ssr, build }: Parameters<NonNullable<EmberGtsOptions['extend']>>[0]) => {
    const isOwnImplementation = file.startsWith(`${OWN_SOURCE}src/`) || file.startsWith(`${OWN_SOURCE}dist/`);

    if (!template || isOwnImplementation) {
      return undefined;
    }

    const extension: Required<Pick<CompileExtension, 'templateTransforms' | 'babelPlugins'>> = {
      templateTransforms: [],
      babelPlugins: [],
    };
    let didInlineLink = false;
    let didAttachSsr = false;

    if (inlinePlainLinks) {
      const linkNames = findInertiaLinkNames(code);

      if (linkNames.size > 0) {
        extension.templateTransforms.push(
          createInlinePlainLinksTransform(linkNames, () => {
            didInlineLink = true;
          }),
        );
      }
    }

    if (compileSsr && build && ssr) {
      const compiledFns: Array<string | null> = [];

      extension.templateTransforms.push(createCompileSsrAstPlugin(findSsrModuleImports(code), compiledFns));
      extension.babelPlugins.push(
        createAttachSsrBabelPlugin(compiledFns, () => {
          didAttachSsr = true;
        }),
      );
    }

    return {
      ...extension,
      finish: (output: string) => {
        if (didInlineLink && !ssr) {
          output +=
            "\nimport { ensureDocumentDelegatedClick as __inertiaEnsurePlainLinks } from 'inertia-ember/experimental';\n__inertiaEnsurePlainLinks();\n";
        }

        if (didAttachSsr) {
          output += "\nimport { __ssr as __inertiaSsr } from 'inertia-ember/experimental/server';\n";
        }

        return output;
      },
    };
  };

  return [
    ...(experimental.polarisBundle ? [stripRehydrationBuilderPlugin(OWN_SOURCE)] : []),
    ...emberGts({
      ...options,
      packages: ['inertia-ember', ...(options.packages ?? [])],
      include: (file) => file.startsWith(OWN_SOURCE) || Boolean(options.include?.(file)),
      experimental,
      extend: inlinePlainLinks || compileSsr ? extend : undefined,
    }),
  ];
}
