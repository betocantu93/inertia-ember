import Component from '@glimmer/component';
import type { TOC } from '@ember/component/template-only';
import type Owner from '@ember/owner';
import { tracked } from '@glimmer/tracking';
import { getComponentTemplate } from '@ember/component';
import {
  type FlashData,
  isPropsObject,
  isPropsObjectOrCallback,
  type LayoutDefinition,
  normalizeLayouts,
  type Page,
  type PageResolver,
  router,
} from '@inertiajs/core';
import type { ComponentLike } from '@glint/template';

import { isServerRendering } from '../-private/environment.ts';
import { layoutProps, resetLayoutProps } from '../layout-props.ts';
import { setPage } from '../page.ts';

/** A page or layout component: it gets the page's props as `@props`. */
export type PageComponent = ComponentLike<{
  Args: { props: Record<string, unknown>; name?: string };
  Blocks: { default: [] };
}>;

/** What `resolve` and `layout` may return for a page: the component, or its module. */
export type ResolvedPage = PageComponent | { default: PageComponent; layout?: unknown } | object;

/** `createInertiaApp`'s `layout` option: the layout, or layouts, for a page that names none. */
export type DefaultLayout = (name: string, page: Page) => unknown;

interface Normalized {
  component: PageComponent | undefined;
  layout: unknown;
}

// A layout wraps its `child`; the page itself is the leaf, keyed so a new visit can remount it.
interface Node {
  component: PageComponent;
  props: Record<string, unknown>;
  name?: string | undefined;
  child?: Node;
  keys?: Array<{ id: number }>;
}

export interface InertiaAppSignature {
  Args: {
    initialPage: Page;
    initialComponent: unknown;
    resolveComponent: PageResolver;
    defaultLayout?: DefaultLayout | undefined;
  };
}

export function isComponent(value: unknown): value is PageComponent {
  if (!value || (typeof value !== 'function' && typeof value !== 'object')) {
    return false;
  }

  try {
    return Boolean(getComponentTemplate(value as object));
  } catch {
    return false;
  }
}

/**
 * A page module may be the module namespace (`{ default, layout }`) or the component itself, depending on
 * how `resolve` loads it. Layouts come from `export const layout = …` or a static `layout` on the class.
 */
export function normalizePage(resolved: unknown): Normalized {
  type Module = { default?: PageComponent & { layout?: unknown }; layout?: unknown };

  if (resolved && typeof resolved === 'object' && 'default' in resolved && !isComponent(resolved)) {
    const module = resolved as Module;
    return { component: module.default, layout: module.layout ?? module.default?.layout };
  }

  const component = resolved as (PageComponent & { layout?: unknown }) | undefined;
  return { component, layout: component?.layout };
}

function isLayoutCallback(value: unknown): value is (props: Page['props']) => unknown {
  return typeof value === 'function' && !isComponent(value);
}

function resolveLayouts(
  layoutValue: unknown,
  defaultLayout: DefaultLayout | undefined,
  page: Page,
): { layouts: LayoutDefinition<PageComponent>[]; extraProps: Record<string, unknown> | null } {
  const fallback = () => defaultLayout?.(page.component, page);

  if (isLayoutCallback(layoutValue)) {
    const result = layoutValue(page.props);

    if (isPropsObjectOrCallback(result, isComponent)) {
      return { layouts: normalizeLayouts(fallback(), isComponent), extraProps: result as Record<string, unknown> };
    }

    return { layouts: normalizeLayouts(result, isComponent), extraProps: null };
  }

  if (layoutValue && isPropsObject(layoutValue, isComponent)) {
    return {
      layouts: normalizeLayouts(fallback(), isComponent),
      extraProps: layoutValue as Record<string, unknown>,
    };
  }

  return { layouts: normalizeLayouts(layoutValue ?? fallback(), isComponent), extraProps: null };
}

const Render: TOC<{ Args: { node: Node } }> = <template>
  {{#if @node.child}}
    <@node.component @props={{@node.props}} @name={{@node.name}}>
      <Render @node={{@node.child}} />
    </@node.component>
  {{else}}
    {{#each @node.keys key='id'}}
      <@node.component @props={{@node.props}} />
    {{/each}}
  {{/if}}
</template>;

export default class InertiaApp extends Component<InertiaAppSignature> {
  @tracked page: Page;
  @tracked resolved: Normalized;
  @tracked key = 0;

  constructor(owner: Owner, args: InertiaAppSignature['Args']) {
    super(owner, args);

    this.page = { ...args.initialPage, flash: args.initialPage.flash ?? ({} as FlashData) };
    this.resolved = normalizePage(args.initialComponent);
    setPage(this.page);

    // On the server there is no history to manage: render the one page and stop.
    if (isServerRendering()) {
      return;
    }

    router.init({
      initialPage: args.initialPage,
      resolveComponent: args.resolveComponent,
      swapComponent: async ({ component, page, preserveState }) => {
        if (!preserveState) {
          resetLayoutProps();
        }

        setPage(page);
        this.resolved = normalizePage(component);
        this.page = page;
        this.key = preserveState ? this.key : this.key + 1;
      },
      onFlash: (flash) => {
        this.page = { ...this.page, flash };
        setPage(this.page);
      },
    });
  }

  get tree(): Node | null {
    const { component, layout } = this.resolved;
    const { page, key } = this;

    if (!component) {
      return null;
    }

    const leaf: Node = { component, props: page.props, keys: [{ id: key }] };
    const { layouts, extraProps } = resolveLayouts(layout, this.args.defaultLayout, page);
    const { shared, named } = layoutProps;

    return layouts.reduceRight<Node>(
      (child, definition) => ({
        component: definition.component,
        name: definition.name,
        props: {
          ...page.props,
          ...definition.props,
          ...extraProps,
          ...shared,
          ...(definition.name ? named[definition.name] : {}),
        },
        child,
      }),
      leaf,
    );
  }

  <template>
    {{#if this.tree}}
      <Render @node={{this.tree}} />
    {{/if}}
  </template>
}
