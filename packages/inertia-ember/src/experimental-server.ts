// Experimental direct-to-string server-side renderer: streams HTML straight into a string buffer (no simple-dom
// tree, no per-block comment markers) for faster SSR and smaller HTML. Pair with `fastHydration()` from
// `inertia-ember/experimental` in `app.ts`.
import { registerDestructor } from '@ember/destroyable';
import { run } from '@ember/runloop';

import { __ssr, tryRenderCompiled } from './-private/compiled-ssr.ts';
import { setServerRendering } from './-private/environment.ts';
import { createRenderer, type ReusableRenderer } from './-private/renderer.ts';
import { ssrBuilder, type SsrTarget } from './-private/ssr-builder.ts';
import type { RenderedComponent, RenderToStringOptions } from './server.ts';

export { __ssr };
export type { RenderedComponent, RenderToStringOptions };

if (typeof globalThis.Element === 'undefined') {
  (globalThis as { Element?: unknown }).Element = class Element {};
}

// `Renderer` constructs a `DOMTreeConstruction` once during setup which only calls `document.createElement('div')`.
// Actual SSR output bypasses DOM construction completely via `ssrBuilder`.
const SERVER_DOCUMENT = { createElement: () => ({}) } as unknown as Document;
const SHARED_OWNER = {};

const renderers = new WeakMap<object, ReusableRenderer>();

function rendererFor(owner: object): ReusableRenderer {
  let renderer = renderers.get(owner);

  if (!renderer) {
    renderer = createRenderer(ssrBuilder, {
      owner,
      document: SERVER_DOCUMENT,
      env: { isInteractive: false, hasDOM: false },
    });

    renderers.set(owner, renderer);

    if (owner !== SHARED_OWNER) {
      registerDestructor(owner, () => {
        renderers.delete(owner);
        renderer!.destroy();
      });
    }
  }

  return renderer;
}

/**
 * Renders a component directly to HTML using the experimental streaming SSR builder (`<!--%+i:0%-->...<!--%-i:0%-->`).
 * Pair with `fastHydration()` from `inertia-ember/experimental` in the browser.
 */
export function renderToString(
  component: object,
  { args = {}, owner = SHARED_OWNER }: RenderToStringOptions = {},
): RenderedComponent {
  const compiled = tryRenderCompiled(component, args, owner);

  if (compiled !== null) {
    return compiled;
  }

  const renderer = rendererFor(owner);
  const target: SsrTarget = { html: '', heads: [] };

  return run(() => {
    setServerRendering(true);

    let result;

    try {
      result = renderer.render(component, { into: target as unknown as Element, args });
    } finally {
      setServerRendering(false);
    }

    try {
      return { body: target.html, heads: target.heads };
    } finally {
      result.destroy();
    }
  });
}

/**
 * Opts `createInertiaApp()` on the server into the experimental direct-to-string SSR renderer (works automatically
 * with `@inertiajs/vite` as well as manual `createServer` setups):
 *
 *   import { createInertiaApp } from 'inertia-ember';
 *   import { fastSsr } from 'inertia-ember/experimental/server';
 *
 *   createInertiaApp({
 *     experimental: {
 *       ssr: fastSsr(),
 *     },
 *   });
 */
export function fastSsr(): typeof renderToString {
  return renderToString;
}
