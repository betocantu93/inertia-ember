import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { element, hash } from '@ember/helper';
import { getScrollableParent, useInfiniteScroll } from '@inertiajs/core';

import { defineModifier } from '../-private/modifier.js';
import { page } from '../page.js';

class Ref {
  install(element, [callback]) {
    this.teardownCallback = callback(element);
  }

  update() {}

  teardown() {
    this.teardownCallback?.();
  }
}

const ref = defineModifier(Ref);

class Triggers {
  install(_element, [instance, enabled]) {
    this.update([instance, enabled]);
  }

  // Runs again when auto-loading turns on or off.
  update([instance, enabled]) {
    if (!instance) {
      return;
    }

    if (enabled) {
      instance.elementManager.enableTriggers();
    } else {
      instance.elementManager.disableTriggers();
    }
  }
}

const triggers = defineModifier(Triggers);

function resolveElement(value, fallback) {
  if (!value) {
    return fallback;
  }

  if (typeof value === 'string') {
    return document.querySelector(value);
  }

  if (typeof value === 'function') {
    return value() || null;
  }

  return fallback;
}

/**
 * Loads the next (or previous) page of a paginated prop as the user scrolls. The server wraps the
 * paginator with `inertia::scroll(...)`; the page renders the merged list.
 *
 *   <InfiniteScroll @data="posts" @buffer={{400}}>
 *     <:default>{{#each @props.posts.data as |post|}}…{{/each}}</:default>
 *     <:loading>Loading…</:loading>
 *   </InfiniteScroll>
 *
 * Arguments: `@data`, `@buffer`, `@manual`, `@manualAfter`, `@preserveUrl`, `@reverse`,
 * `@autoScroll`, `@onlyNext`, `@onlyPrevious`, `@params`, and `@itemsElement`, `@startElement`,
 * `@endElement` (a selector or a function) to use elements of your own. The `<:previous>` and `<:next>`
 * blocks replace the default triggers and get `loading`, `fetch`, `hasMore`, `manualMode` and `autoMode`.
 */
export default class InfiniteScroll extends Component {
  @tracked loadingPrevious = false;
  @tracked loadingNext = false;
  @tracked requestCount = 0;
  @tracked hasPreviousPage;
  @tracked hasNextPage;
  @tracked instance = null;

  itemsElement = null;
  startElement = null;
  endElement = null;

  constructor(owner, args) {
    super(owner, args);

    const scrollProp = page.scrollProps?.[args.data];
    this.hasPreviousPage = Boolean(scrollProp?.previousPage);
    this.hasNextPage = Boolean(scrollProp?.nextPage);
  }

  get manualMode() {
    const { manual = false, manualAfter = 0 } = this.args;
    return manual || (manualAfter > 0 && this.requestCount >= manualAfter);
  }

  get autoLoad() {
    return !this.manualMode;
  }

  get previous() {
    const autoMode = this.autoLoad && !this.args.onlyNext;

    return {
      loading: this.loadingPrevious,
      fetch: this.fetchPrevious,
      autoMode,
      manualMode: !autoMode,
      hasMore: this.hasPreviousPage,
      loadingPrevious: this.loadingPrevious,
      loadingNext: this.loadingNext,
      hasPrevious: this.hasPreviousPage,
      hasNext: this.hasNextPage,
    };
  }

  get next() {
    const autoMode = this.autoLoad && !this.args.onlyPrevious;

    return {
      loading: this.loadingNext,
      fetch: this.fetchNext,
      autoMode,
      manualMode: !autoMode,
      hasMore: this.hasNextPage,
      loadingPrevious: this.loadingPrevious,
      loadingNext: this.loadingNext,
      hasPrevious: this.hasPreviousPage,
      hasNext: this.hasNextPage,
    };
  }

  get reverse() {
    return this.args.reverse ?? false;
  }

  get showStartTop() {
    return !this.args.startElement && !this.reverse;
  }

  get showEndTop() {
    return !this.args.endElement && this.reverse;
  }

  get showStartBottom() {
    return !this.args.startElement && this.reverse;
  }

  get showEndBottom() {
    return !this.args.endElement && !this.reverse;
  }

  fetchPrevious = (options) => this.instance?.dataManager.fetchPrevious(options);

  fetchNext = (options) => this.instance?.dataManager.fetchNext(options);

  registerStart = (element) => {
    this.startElement = element;
  };

  registerEnd = (element) => {
    this.endElement = element;
  };

  registerItems = (element) => {
    this.itemsElement = element;
    // The start and end elements install in the same render; set up once they all exist.
    queueMicrotask(() => this.setup());

    return () => this.instance?.flush();
  };

  sync() {
    const { dataManager } = this.instance;
    this.requestCount = dataManager.getRequestCount();
    this.hasPreviousPage = dataManager.hasPrevious();
    this.hasNextPage = dataManager.hasNext();
  }

  setup() {
    const args = this.args;
    const items = resolveElement(args.itemsElement, this.itemsElement);
    const start = resolveElement(args.startElement, this.startElement);
    const end = resolveElement(args.endElement, this.endElement);

    const instance = useInfiniteScroll({
      getPropName: () => this.args.data,
      inReverseMode: () => this.reverse,
      shouldFetchNext: () => !this.args.onlyPrevious,
      shouldFetchPrevious: () => !this.args.onlyNext,
      shouldPreserveUrl: () => this.args.preserveUrl ?? false,
      getReloadOptions: () => this.args.params ?? {},

      getTriggerMargin: () => this.args.buffer ?? 0,
      getStartElement: () => start,
      getEndElement: () => end,
      getItemsElement: () => items,
      getScrollableParent: () => (items ? getScrollableParent(items) : null),

      onBeforePreviousRequest: () => (this.loadingPrevious = true),
      onBeforeNextRequest: () => (this.loadingNext = true),
      onCompletePreviousRequest: ({ completed }) => {
        this.loadingPrevious = false;

        if (completed) {
          this.sync();
        }
      },
      onCompleteNextRequest: ({ completed }) => {
        this.loadingNext = false;

        if (completed) {
          this.sync();
        }
      },
      onDataReset: () => this.sync(),
    });

    this.instance = instance;
    this.sync();

    instance.elementManager.setupObservers();
    instance.elementManager.processServerLoadedElements(instance.dataManager.getLastLoadedPage());

    if (args.autoScroll ?? this.reverse) {
      const parent = items ? getScrollableParent(items) : null;

      if (parent) {
        parent.scrollTo({ top: parent.scrollHeight, behavior: 'instant' });
      } else {
        window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' });
      }
    }
  }

  <template>
    {{#if this.showStartTop}}
      <div {{ref this.registerStart}}>
        {{#if (has-block 'previous')}}
          {{yield this.previous to='previous'}}
        {{else if this.loadingPrevious}}
          {{yield this.previous to='loading'}}
        {{/if}}
      </div>
    {{/if}}

    {{#if this.showEndTop}}
      <div {{ref this.registerEnd}}>
        {{#if (has-block 'next')}}
          {{yield this.next to='next'}}
        {{else if this.loadingNext}}
          {{yield this.next to='loading'}}
        {{/if}}
      </div>
    {{/if}}

    {{#let (element (if @as @as 'div')) as |Tag|}}
      <Tag {{ref this.registerItems}} {{triggers this.instance this.autoLoad}} ...attributes>
        {{yield
          (hash
            loading=(if this.loadingPrevious true this.loadingNext)
            loadingPrevious=this.loadingPrevious
            loadingNext=this.loadingNext
          )
        }}
      </Tag>
    {{/let}}

    {{#if this.showStartBottom}}
      <div {{ref this.registerStart}}>
        {{#if (has-block 'previous')}}
          {{yield this.previous to='previous'}}
        {{else if this.loadingPrevious}}
          {{yield this.previous to='loading'}}
        {{/if}}
      </div>
    {{/if}}

    {{#if this.showEndBottom}}
      <div {{ref this.registerEnd}}>
        {{#if (has-block 'next')}}
          {{yield this.next to='next'}}
        {{else if this.loadingNext}}
          {{yield this.next to='loading'}}
        {{/if}}
      </div>
    {{/if}}
  </template>
}
