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
}

export interface Rendered {
  destroy(): void;
}

type RendererArgs = ConstructorParameters<typeof Renderer>;

/**
 * Renders a component with a given Glimmer DOM builder. Ember's public `renderComponent` always builds the
 * DOM from scratch; its `Renderer` takes a builder, the same hook FastBoot and `_renderMode` use, so the server
 * can serialize with rehydration markers and the browser can attach to that markup instead of replacing it.
 *
 * `@ember/-internals/glimmer` is private Ember API: the tests in tests/hydration.test.gts guard it.
 */
export function renderWith(
  builder: Builder,
  component: object,
  { owner = {}, into, args, document, env }: RenderOptions,
): Rendered {
  const renderer = new Renderer(
    owner as RendererArgs[0],
    document as unknown as RendererArgs[1],
    env,
    (() => undefined) as unknown as RendererArgs[3],
    {},
    builder,
  );
  const root = renderer.render(component, { into: into as never, args });

  return {
    destroy() {
      destroy(root);
      renderer.destroy();
    },
  };
}
