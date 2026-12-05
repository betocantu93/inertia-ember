import { hydrateBuilder } from './-private/hydrate-builder.ts';
import { renderWith } from './-private/renderer.ts';
import type { HydrationStrategy } from './create-inertia-app.ts';
export { ensureDocumentDelegatedClick } from './modifiers/inertia.ts';

export type { HydrationStrategy };

/**
 * Experimental fast hydration builder, paired with `fastSsr()` from `inertia-ember/experimental/server`.
 *
 * Hydrates both compact `fastSsr()` markup (`<!--%+i:0%-->`) and standard Glimmer `serializeBuilder` markup
 * (`<!--%+b:0%-->`) without materializing Blink `Attr` DOM nodes or removing thousands of per-block comments.
 * Statically bundled when imported so SSR apps avoid an extra network round-trip before hydrating; completely
 * tree-shaken out when not imported.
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
    load: () => ({ builder: hydrateBuilder, renderWith }),
  };
}
