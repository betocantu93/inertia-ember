// Server-side rendering: Ember renders the page directly to an HTML string (no browser, no simple-dom tree,
// no modifiers) with compact hydration markers so the browser attaches to this markup instead of re-rendering it.
import { registerDestructor } from '@ember/destroyable';
import { run } from '@ember/runloop';
import createServer from '@inertiajs/core/server';

import { setServerRendering } from './-private/environment.ts';
import { createRenderer, type ReusableRenderer } from './-private/renderer.ts';
import { ssrBuilder, type SsrTarget } from './-private/ssr-builder.ts';

export interface RenderedComponent {
  /** The component's markup, with compact hydration markers. */
  body: string;
  /** The tags each `<Head>` asked for, as HTML strings. */
  heads: string[][];
}

export interface RenderToStringOptions {
  args?: Record<string, unknown>;
  owner?: object | undefined;
}

export default createServer;

// Ember checks `into instanceof Element` in `renderComponent`, a global that Node doesn't have.
if (typeof globalThis.Element === 'undefined') {
  (globalThis as { Element?: unknown }).Element = class Element {};
}

// `Renderer` constructs a `DOMTreeConstruction` once during setup which only calls `document.createElement('div')`.
// Actual SSR output bypasses DOM construction completely via `ssrBuilder`.
const SERVER_DOCUMENT = { createElement: () => ({}) } as unknown as Document;

// Pages rendered without an owner share this one, and with it a renderer.
const SHARED_OWNER = {};

// One renderer per owner, kept for the next render: making one compiles every template it renders again and sets
// aside a 4 MB program heap, which made each render several times slower. An owner made for one request takes its
// renderer with it when it's destroyed; the shared one keeps its renderer for as long as the process runs.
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
 * Renders a component to HTML: `{ body, heads }`, where `heads` lists the tags each `<Head>` asked for. The body
 * keeps the hidden `<inertia-head>` elements, so it matches what the browser renders when it rehydrates.
 * `createInertiaApp` calls this on the server; you rarely need it yourself.
 */
export function renderToString(
  component: object,
  { args = {}, owner = SHARED_OWNER }: RenderToStringOptions = {},
): RenderedComponent {
  const renderer = rendererFor(owner);
  const target: SsrTarget = { html: '', heads: [] };

  // In a run loop, so that destroying the render at the end happens before this returns. Outside one, Ember
  // schedules it for a later turn of the event loop, and renders that come back to back pile up until then.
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
