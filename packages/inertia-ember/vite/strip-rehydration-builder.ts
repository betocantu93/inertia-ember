// The inertia-ember part of `experimental.polarisBundle`: vite-plugin-ember-gts drops Glimmer's rehydration builder
// from Ember itself, and this drops it from inertia-ember's `create-inertia-app`, whose default hydration falls back to
// it. inertia-ember's own `hydrateBuilder` reads both kinds of server markup.
import type { Plugin } from 'vite';

/**
 * Rewrites `create-inertia-app`'s default hydration fallback to use `hydrateBuilder` (which handles both `%+b:0%`
 * and `%+i:0%`), allowing bundlers to tree-shake Glimmer's `rehydrationBuilder` out of client bundles.
 */
export function transformStripRehydrationBuilder(code: string, isTs: boolean): string | null {
  if (!code.includes('rehydrationBuilder') || !code.includes('defaultHydration')) {
    return null;
  }

  const importPattern =
    /import\s*\{\s*isSerializationFirstNode\s*,\s*rehydrationBuilder\s*\}\s*from\s*['"]@glimmer\/runtime['"];/;
  const strategyPattern =
    /const defaultHydration(?::\s*HydrationStrategy)?\s*=\s*\{\s*matches:\s*(?:\(comment\)|comment)\s*=>\s*comment\.nodeValue === ['"]%\+b:0%['"],\s*load:\s*\(\)\s*=>\s*\(\{\s*matches:\s*(?:\(comment\)|comment)\s*=>\s*isSerializationFirstNode\(comment(?:\s+as\s+never)?\),\s*builder:\s*rehydrationBuilder,\s*renderWith,?\s*\}\),?\s*\};/;

  if (!importPattern.test(code) || !strategyPattern.test(code)) {
    return null;
  }

  const ext = isTs ? 'ts' : 'js';
  return code
    .replace(
      importPattern,
      `import { hydrateBuilder as __polarisHydrateBuilder } from './-private/hydrate-builder.${ext}';`,
    )
    .replace(
      strategyPattern,
      `const defaultHydration = {\n` +
        `  matches: (comment) => comment.nodeValue === '%+b:0%' || comment.nodeValue === '%+i:0%',\n` +
        `  load: () => ({\n` +
        `    builder: __polarisHydrateBuilder,\n` +
        `    renderWith,\n` +
        `  }),\n` +
        `};`,
    );
}

/** Rewrites `create-inertia-app` in client builds when `experimental.polarisBundle` is on. */
export function stripRehydrationBuilderPlugin(ownSource: string): Plugin {
  return {
    name: 'inertia-ember:strip-rehydration-builder',

    transform(code, id, options) {
      const file = (id.split('?')[0] ?? id).replaceAll('\\', '/');

      if (
        options?.ssr ||
        !file.startsWith(ownSource) ||
        !(file.endsWith('/create-inertia-app.js') || file.endsWith('/create-inertia-app.ts'))
      ) {
        return null;
      }

      const next = transformStripRehydrationBuilder(code, file.endsWith('.ts'));
      return next === null ? null : { code: next, map: null };
    },
  };
}
