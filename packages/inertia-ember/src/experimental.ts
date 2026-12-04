import type { HydrationStrategy } from './create-inertia-app.ts';

export type { HydrationStrategy };

/**
 * Experimental fast hydration builder, paired with `fastSsr()` from `inertia-ember/experimental/server`.
 *
 * Hydrates both compact `fastSsr()` markup (`<!--%+i:0%-->`) and standard Glimmer `serializeBuilder` markup
 * (`<!--%+b:0%-->`) without materializing Blink `Attr` DOM nodes or removing thousands of per-block comments.
 * Lazy-loaded only when server-rendered markup is present in the DOM; unused when not imported (tree-shakeable).
 *
 *   import { createInertiaApp } from 'inertia-ember';
 *   import { fastHydration } from 'inertia-ember/experimental';
 *
 *   createInertiaApp({
 *     experimental: {
 *       hydration: fastHydration(),
 *     },
 *   });
 */
export function fastHydration(): HydrationStrategy {
  return {
    matches: (comment) => comment.nodeValue === '%+i:0%' || comment.nodeValue === '%+b:0%',
    load: async () => {
      const [{ hydrateBuilder }, { renderWith }] = await Promise.all([
        import('./-private/hydrate-builder.ts'),
        import('./-private/renderer.ts'),
      ]);

      return { builder: hydrateBuilder, renderWith };
    },
  };
}
