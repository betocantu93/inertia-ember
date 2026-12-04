import { Renderer } from '@ember/-internals/glimmer';
import { destroy } from '@ember/destroyable';
import type { clientBuilder } from '@glimmer/runtime';

export type Builder = typeof clientBuilder;

export interface RenderOptions {
  owner?: object | undefined;
  into: Element;
  args?: Record<string, unknown>;
  document: Document;
  env: { isInteractive: boolean; hasDOM: boolean };
  appendOperations?: unknown;
}

export interface Rendered {
  destroy(): void;
}

type RendererArgs = ConstructorParameters<typeof Renderer>;

export interface RenderIntoOptions {
  into: Element;
  args?: Record<string, unknown> | undefined;
}

/** A renderer that can render several roots, one after another, each destroyed on its own. */
export interface ReusableRenderer {
  render(component: object, options: RenderIntoOptions): Rendered;
  destroy(): void;
}

/**
 * Makes a renderer that builds the DOM with a given Glimmer builder. Ember's public `renderComponent` always builds the
 * DOM from scratch; its `Renderer` takes a builder, the same hook FastBoot and `_renderMode` use, so the server
 * can serialize with rehydration markers and the browser can attach to that markup instead of replacing it.
 *
 * Making one compiles the templates it renders anew and sets aside Glimmer's program heap, so the server keeps one
 * for as long as its owner lives instead of making one per render.
 *
 * `@ember/-internals/glimmer` is private Ember API: the tests in tests/hydration.test.gts guard it.
 */
export function createRenderer(
  builder: Builder,
  { owner = {}, document, env, appendOperations }: Omit<RenderOptions, 'into' | 'args'>,
): ReusableRenderer {
  const renderer = new Renderer(
    owner as RendererArgs[0],
    document as unknown as RendererArgs[1],
    env,
    (() => undefined) as unknown as RendererArgs[3],
    {},
    builder,
  );

  if (appendOperations) {
    (renderer.state.env as unknown as { appendOperations: unknown }).appendOperations = appendOperations;
  }

  return {
    render(component, { into, args }) {
      const root = renderer.render(component, { into: into as never, args });

      return { destroy: () => destroy(root) };
    },
    destroy() {
      renderer.destroy();
    },
  };
}

/** Renders a component with a given Glimmer DOM builder, with a renderer of its own. */
export function renderWith(builder: Builder, component: object, { into, args, ...options }: RenderOptions): Rendered {
  const renderer = createRenderer(builder, options);
  const root = renderer.render(component, { into, args });

  return {
    destroy() {
      root.destroy();
      renderer.destroy();
    },
  };
}
