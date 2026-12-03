import createServer from '@inertiajs/core/server';

/** Inertia's SSR server; the build of `ssr.js` starts it for you. */
export default createServer;

export interface RenderedComponent {
  /** The component's markup, without the `<Head>` elements. */
  body: string;
  /** The tags each `<Head>` asked for, as HTML strings. */
  heads: string[][];
}

/** Renders a component to HTML in Node: no browser, and no modifiers run. */
export function renderToString(
  component: object,
  options?: { args?: Record<string, unknown>; owner?: object },
): RenderedComponent;
