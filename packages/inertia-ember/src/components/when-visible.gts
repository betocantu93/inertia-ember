import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { hash } from '@ember/helper';
import type { ModifierLike } from '@glint/template';
import { type ReloadOptions, router } from '@inertiajs/core';
import { get } from 'es-toolkit/compat';

import { element } from '../-private/element.ts';
import { defineModifier } from '../-private/modifier.ts';
import { page } from '../page.ts';

class Observe {
  observer: IntersectionObserver | undefined;

  install(element: Element, positional: unknown[]): void {
    const [callback, buffer] = positional as [() => void, number | undefined];
    this.observer = new IntersectionObserver((entries) => entries[0]?.isIntersecting && callback(), {
      rootMargin: `${buffer ?? 0}px`,
    });
    this.observer.observe(element);
  }

  update(): void {}

  teardown(): void {
    this.observer?.disconnect();
  }
}

const observe = defineModifier(Observe) as unknown as ModifierLike<{
  Element: Element;
  Args: { Positional: [callback: () => void, buffer: number | undefined] };
}>;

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
export interface WhenVisibleSignature {
  Element: HTMLElement;
  Args: {
    /** The tag of the empty element it watches, placed before the content (`div`); `...attributes` go on it. */
    as?: string;
    data?: string | string[];
    params?: ReloadOptions;
    buffer?: number;
    always?: boolean;
  };
  Blocks: { default: [state: { fetching: boolean }]; fallback: [] };
}

export default class WhenVisible extends Component<WhenVisibleSignature> {
  @tracked fetching = false;
  @tracked fetched = false;

  get keys(): string[] {
    const data = this.args.data;
    return data ? [data].flat() : [];
  }

  get loaded(): boolean {
    if (this.fetched && !this.args.always) {
      return true;
    }

    return this.keys.length > 0 && this.keys.every((key) => get(page.props, key) !== undefined);
  }

  get watching(): boolean {
    return this.args.always || !this.loaded;
  }

  load = (): void => {
    if (this.fetching || (!this.args.always && this.loaded)) {
      return;
    }

    const params: ReloadOptions = { preserveErrors: true, ...(this.args.params ?? {}) };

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
        <Tag data-inertia-when-visible {{observe this.load @buffer}} ...attributes />
      {{/let}}
    {{/if}}

    {{#if this.loaded}}
      {{yield (hash fetching=this.fetching)}}
    {{else}}
      {{yield to='fallback'}}
    {{/if}}
  </template>
}
