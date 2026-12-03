import { Renderer } from '@ember/-internals/glimmer';
import { destroy } from '@ember/destroyable';

/**
 * Renders a component with a given Glimmer DOM builder. Ember's public `renderComponent` always builds the
 * DOM from scratch; its `Renderer` takes a builder, the same hook FastBoot and `_renderMode` use, so the server
 * can serialize with rehydration markers and the browser can attach to that markup instead of replacing it.
 *
 * `@ember/-internals/glimmer` is private Ember API: the tests in tests/hydration.test.gjs guard it.
 */
export function renderWith(builder, component, { owner = {}, into, args, document, env }) {
  const renderer = new Renderer(owner, document, env, () => undefined, {}, builder);
  const root = renderer.render(component, { into, args });

  return {
    destroy() {
      destroy(root);
      renderer.destroy();
    },
  };
}
