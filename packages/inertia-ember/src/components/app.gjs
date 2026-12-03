import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { getComponentTemplate } from '@ember/component';
import { isPropsObject, isPropsObjectOrCallback, normalizeLayouts, router } from '@inertiajs/core';

import { isServerRendering } from '../-private/environment.js';
import { layoutProps, resetLayoutProps } from '../layout-props.js';
import { setPage } from '../page.js';

export function isComponent(value) {
  if (!value || (typeof value !== 'function' && typeof value !== 'object')) {
    return false;
  }

  try {
    return Boolean(getComponentTemplate(value));
  } catch {
    return false;
  }
}

/**
 * A page module may be the module namespace (`{ default, layout }`) or the component itself, depending on
 * how `resolve` loads it. Layouts come from `export const layout = …` or a static `layout` on the class.
 */
export function normalizePage(resolved) {
  if (resolved && typeof resolved === 'object' && 'default' in resolved && !isComponent(resolved)) {
    return { component: resolved.default, layout: resolved.layout ?? resolved.default?.layout };
  }

  return { component: resolved, layout: resolved?.layout };
}

function isLayoutCallback(value) {
  return typeof value === 'function' && !isComponent(value);
}

function resolveLayouts(layoutValue, defaultLayout, page) {
  const fallback = () => defaultLayout?.(page.component, page);

  if (isLayoutCallback(layoutValue)) {
    const result = layoutValue(page.props);

    if (isPropsObjectOrCallback(result, isComponent)) {
      return { layouts: normalizeLayouts(fallback(), isComponent), extraProps: result };
    }

    return { layouts: normalizeLayouts(result, isComponent), extraProps: null };
  }

  if (layoutValue && isPropsObject(layoutValue, isComponent)) {
    return { layouts: normalizeLayouts(fallback(), isComponent), extraProps: layoutValue };
  }

  return { layouts: normalizeLayouts(layoutValue ?? fallback(), isComponent), extraProps: null };
}

const Render = <template>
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

export default class InertiaApp extends Component {
  @tracked page;
  @tracked resolved;
  @tracked key = 0;

  constructor(owner, args) {
    super(owner, args);

    this.page = { ...args.initialPage, flash: args.initialPage.flash ?? {} };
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

  get tree() {
    const { component, layout } = this.resolved;
    const { page, key } = this;

    if (!component) {
      return null;
    }

    const leaf = { component, props: page.props, keys: [{ id: key }] };
    const { layouts, extraProps } = resolveLayouts(layout, this.args.defaultLayout, page);
    const { shared, named } = layoutProps;

    return layouts.reduceRight(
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
