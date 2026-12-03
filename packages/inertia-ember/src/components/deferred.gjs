import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { registerDestructor } from '@ember/destroyable';
import { hash } from '@ember/helper';
import { isSameUrlWithoutQueryOrHash, partialReloadRequestsSomeProps, router } from '@inertiajs/core';
import { get } from 'es-toolkit/compat';

import { page } from '../page.js';

import { isServerRendering } from '../-private/environment.js';

/**
 * Shows `<:fallback>` until the deferred props named in `@data` arrive, then the default block.
 * `<:rescue>` shows when a prop the server marked `.rescue()` failed. Both blocks get `reloading`.
 *
 *   <Deferred @data="posts">
 *     <:default>{{#each @props.posts as |post|}}…{{/each}}</:default>
 *     <:fallback>Loading posts…</:fallback>
 *   </Deferred>
 */
export default class Deferred extends Component {
  @tracked reloading = false;
  activeReloads = new Set();

  constructor(owner, args) {
    super(owner, args);

    if (isServerRendering()) {
      return;
    }

    const removeStart = router.on('start', ({ detail: { visit } }) => {
      if (
        visit.preserveState === true &&
        isSameUrlWithoutQueryOrHash(visit.url, window.location) &&
        partialReloadRequestsSomeProps(visit, this.keys)
      ) {
        this.activeReloads.add(visit);
        this.reloading = true;
      }
    });

    const removeFinish = router.on('finish', ({ detail: { visit } }) => {
      if (this.activeReloads.delete(visit)) {
        this.reloading = this.activeReloads.size > 0;
      }
    });

    registerDestructor(this, () => {
      removeStart();
      removeFinish();
      this.activeReloads.clear();
    });
  }

  get keys() {
    const data = this.args.data;
    return Array.isArray(data) ? data : [data];
  }

  get loaded() {
    return this.keys.every((key) => get(page.props, key) !== undefined);
  }

  get failed() {
    const rescued = new Set(page.rescuedProps ?? []);
    return this.keys.some((key) => rescued.has(key));
  }

  get showContent() {
    return this.loaded && !this.failed;
  }

  <template>
    {{#if this.showContent}}
      {{yield (hash reloading=this.reloading)}}
    {{else if this.failed}}
      {{#if (has-block 'rescue')}}
        {{yield (hash reloading=this.reloading) to='rescue'}}
      {{else}}
        {{yield to='fallback'}}
      {{/if}}
    {{else}}
      {{yield to='fallback'}}
    {{/if}}
  </template>
}
