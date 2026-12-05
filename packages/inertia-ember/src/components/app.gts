import Component from '@glimmer/component';
import type { TOC } from '@ember/component/template-only';
import type Owner from '@ember/owner';
import { cached, tracked } from '@glimmer/tracking';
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
import { namedLayoutProps, resetLayoutProps, sharedLayoutProps } from '../layout-props.ts';
import { page as currentPage, setFlash, setPage } from '../page.ts';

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

// Layers layout-specific props over `currentPage.props` without spreading it, so layouts only track the keys they
// actually read instead of re-evaluating on every partial reload, flash update, or unrelated layout prop change.
function layoutNodeProps(
  base: Record<string, unknown>,
  definitionProps: Record<string, unknown> | undefined,
  extraProps: Record<string, unknown> | null,
  name: string | undefined,
): Record<string, unknown> {
  const named = name ? namedLayoutProps(name) : undefined;
  const hasOwnIn = (obj: Record<string, unknown> | null | undefined, key: PropertyKey): boolean =>
    Boolean(obj && Object.hasOwn(obj, key));
  const hasTrackedKey = (obj: Record<string, unknown>, key: PropertyKey): boolean =>
    key in obj && Object.hasOwn(obj, key);

  return new Proxy({} as Record<string, unknown>, {
    get(_target, key) {
      if (named && hasTrackedKey(named, key)) {
        return Reflect.get(named, key);
      }

      if (hasTrackedKey(sharedLayoutProps, key)) {
        return Reflect.get(sharedLayoutProps, key);
      }

      if (hasOwnIn(extraProps, key)) {
        return extraProps![key as string];
      }

      if (hasOwnIn(definitionProps, key)) {
        return definitionProps![key as string];
      }

      return Reflect.get(base, key);
    },
    has(_target, key) {
      return (
        Boolean(named && hasTrackedKey(named, key)) ||
        hasTrackedKey(sharedLayoutProps, key) ||
        hasOwnIn(extraProps, key) ||
        hasOwnIn(definitionProps, key) ||
        key in base
      );
    },
    ownKeys() {
      const keys = new Set<string | symbol>(Reflect.ownKeys(base));

      if (definitionProps) {
        for (const key of Reflect.ownKeys(definitionProps)) {
          keys.add(key);
        }
      }

      if (extraProps) {
        for (const key of Reflect.ownKeys(extraProps)) {
          keys.add(key);
        }
      }

      for (const key of Reflect.ownKeys(sharedLayoutProps)) {
        keys.add(key);
      }

      if (named) {
        for (const key of Reflect.ownKeys(named)) {
          keys.add(key);
        }
      }

      return [...keys];
    },
    getOwnPropertyDescriptor(_target, key) {
      if (named && hasTrackedKey(named, key)) {
        return { enumerable: true, configurable: true, value: Reflect.get(named, key) };
      }

      if (hasTrackedKey(sharedLayoutProps, key)) {
        return { enumerable: true, configurable: true, value: Reflect.get(sharedLayoutProps, key) };
      }

      if (hasOwnIn(extraProps, key)) {
        return { enumerable: true, configurable: true, value: extraProps![key as string] };
      }

      if (hasOwnIn(definitionProps, key)) {
        return { enumerable: true, configurable: true, value: definitionProps![key as string] };
      }

      return hasTrackedKey(base, key)
        ? { enumerable: true, configurable: true, value: Reflect.get(base, key) }
        : undefined;
    },
  });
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
  @tracked resolved: Normalized;
  @tracked key = 0;

  constructor(owner: Owner, args: InertiaAppSignature['Args']) {
    super(owner, args);

    setPage({ ...args.initialPage, flash: args.initialPage.flash ?? ({} as FlashData) });
    this.resolved = normalizePage(args.initialComponent);

    // On the server there is no history to manage: render the one page and stop.
    if (isServerRendering()) {
      return;
    }

    router.init({
      initialPage: args.initialPage,
      resolveComponent: args.resolveComponent,
      swapComponent: async ({ component, page: nextPage, preserveState }) => {
        if (!preserveState) {
          resetLayoutProps();
        }

        setPage(nextPage);

        const nextResolved = normalizePage(component);
        if (nextResolved.component !== this.resolved.component || nextResolved.layout !== this.resolved.layout) {
          this.resolved = nextResolved;
        }

        if (!preserveState) {
          this.key++;
        }
      },
      onFlash: (flash) => {
        setFlash(flash);
      },
    });
  }

  @cached
  get tree(): Node | null {
    const { component, layout } = this.resolved;
    const { key } = this;

    if (!component) {
      return null;
    }

    const leaf: Node = { component, props: currentPage.props, keys: [{ id: key }] };
    const { layouts, extraProps } = resolveLayouts(layout, this.args.defaultLayout, currentPage);

    return layouts.reduceRight<Node>(
      (child, definition) => ({
        component: definition.component,
        name: definition.name,
        props: layoutNodeProps(currentPage.props, definition.props, extraProps, definition.name),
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

export interface ServerAppNode {
  component: object;
  props: Record<string, unknown>;
  name?: string | undefined;
  child?: ServerAppNode;
}

/**
 * Resolves the Inertia page + layout tree on the server identically to `InertiaApp`, used by the experimental
 * compiled SSR runner to bypass Glimmer VM setup when all components in the tree have compiled SSR renderers.
 */
export function resolveServerAppTree(args: InertiaAppSignature['Args']): ServerAppNode | null {
  setPage({ ...args.initialPage, flash: args.initialPage.flash ?? ({} as FlashData) });
  const { component, layout } = normalizePage(args.initialComponent);

  if (!component) {
    return null;
  }

  const leaf: ServerAppNode = { component: component as unknown as object, props: currentPage.props };
  const { layouts, extraProps } = resolveLayouts(layout, args.defaultLayout, currentPage);

  return layouts.reduceRight<ServerAppNode>(
    (child, definition) => ({
      component: definition.component as unknown as object,
      name: definition.name,
      props: layoutNodeProps(currentPage.props, definition.props, extraProps, definition.name),
      child,
    }),
    leaf,
  );
}
