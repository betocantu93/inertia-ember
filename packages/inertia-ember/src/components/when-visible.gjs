import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { element, hash } from '@ember/helper';
import { router } from '@inertiajs/core';
import { get } from 'es-toolkit/compat';

import { defineModifier } from '../-private/modifier.js';
import { page } from '../page.js';

class Observe {
  install(element, [callback, buffer]) {
    this.observer = new IntersectionObserver((entries) => entries[0]?.isIntersecting && callback(), {
      rootMargin: `${buffer ?? 0}px`,
    });
    this.observer.observe(element);
  }

  update() {}

  teardown() {
    this.observer?.disconnect();
  }
}

const observe = defineModifier(Observe);

/**
 * Loads the props named in `@data` once this spot scrolls into view, with `@buffer` pixels of
 * look-ahead. Pair it with `inertia::optional` on the server. `@always` reloads every time it comes back
 * into view; `@params` adds reload options. The default block gets `fetching`.
 *
 *   <WhenVisible @data="comments" @buffer={{300}}>
 *     <:default>{{#each @props.comments as |c|}}…{{/each}}</:default>
 *     <:fallback>Loading comments…</:fallback>
 *   </WhenVisible>
 */
export default class WhenVisible extends Component {
  @tracked fetching = false;
  @tracked fetched = false;

  get keys() {
    const data = this.args.data;
    return data ? [data].flat() : [];
  }

  get loaded() {
    if (this.fetched && !this.args.always) {
      return true;
    }

    return this.keys.length > 0 && this.keys.every((key) => get(page.props, key) !== undefined);
  }

  get watching() {
    return this.args.always || !this.loaded;
  }

  load = () => {
    if (this.fetching || (!this.args.always && this.loaded)) {
      return;
    }

    const params = { preserveErrors: true, ...(this.args.params ?? {}) };

    if (this.keys.length > 0) {
      params.only = this.keys;
    }

    this.fetching = true;

    router.reload({
      ...params,
      onStart: (event) => {
        this.fetching = true;
        params.onStart?.(event);
      },
      onFinish: (event) => {
        this.fetched = true;
        this.fetching = false;
        params.onFinish?.(event);
      },
    });
  };

  <template>
    {{#if this.watching}}
      {{#let (element (if @as @as 'div')) as |Tag|}}
        <Tag data-inertia-when-visible {{observe this.load @buffer}} />
      {{/let}}
    {{/if}}

    {{#if this.loaded}}
      {{yield (hash fetching=this.fetching)}}
    {{else}}
      {{yield to='fallback'}}
    {{/if}}
  </template>
}
