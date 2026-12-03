import type { ErrorBag, Errors, SharedPageProps } from '@inertiajs/core';

/**
 * The props a page gets as `@props`: yours, the shared props from your `InertiaConfig`, and `errors`. Unlike
 * `Page['props']` there's no catch-all key, so a prop the page doesn't have is a type error.
 */
export type PagePropsOf<TProps extends object = Record<string, unknown>> = SharedPageProps &
  TProps & {
    errors: Errors & ErrorBag;
  };

/**
 * A page component's signature, so Glint checks `@props` in its template:
 *
 *   interface Props { idea: Idea; comments: Comment[] }
 *
 *   export default class Show extends Component<PageSignature<Props>> { … }
 *   // or, template-only:
 *   export default <template>…</template> satisfies TOC<PageSignature<Props>>;
 */
export interface PageSignature<TProps extends object = Record<string, unknown>> {
  Args: { props: PagePropsOf<TProps> };
}

/**
 * A persistent layout's signature: the page's props, the layout's `name` (for `setLayoutProps(name, …)`) and
 * the page to render in `{{yield}}`.
 */
export interface LayoutSignature<TProps extends object = Record<string, unknown>> {
  Args: { props: PagePropsOf<TProps>; name?: string | undefined };
  Blocks: { default: [] };
}
