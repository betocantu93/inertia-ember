import Component from '@glimmer/component';
import type Owner from '@ember/owner';
import { tracked } from '@glimmer/tracking';
import { hash } from '@ember/helper';
import {
  getScrollableParent,
  type InfiniteScrollActionSlotProps,
  type InfiniteScrollComponentBaseProps,
  type InfiniteScrollSlotProps,
  type ReloadOptions,
  type UseInfiniteScrollProps,
  useInfiniteScroll,
} from '@inertiajs/core';
import type { ModifierLike } from '@glint/template';

import { element } from '../-private/element.ts';
import { defineModifier } from '../-private/modifier.ts';
import { page } from '../page.ts';

type ElementOption = string | (() => HTMLElement | null | undefined);
type Register = (element: HTMLElement) => (() => void) | void;

class Ref {
  teardownCallback: (() => void) | void = undefined;

  install(element: HTMLElement, positional: unknown[]): void {
    const [callback] = positional as [Register];
    this.teardownCallback = callback(element);
  }

  update(): void {}

  teardown(): void {
    this.teardownCallback?.();
  }
}

const ref = defineModifier(Ref) as unknown as ModifierLike<{
  Element: HTMLElement;
  Args: { Positional: [callback: Register] };
}>;

class Triggers {
  install(_element: Element, positional: unknown[]): void {
    this.update(positional);
  }

  // Runs again when auto-loading turns on or off.
  update(positional: unknown[]): void {
    const [instance, enabled] = positional as [UseInfiniteScrollProps | null, boolean];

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

const triggers = defineModifier(Triggers) as unknown as ModifierLike<{
  Element: Element;
  Args: { Positional: [instance: UseInfiniteScrollProps | null, enabled: boolean] };
}>;

function resolveElement(value: ElementOption | undefined, fallback: HTMLElement | null): HTMLElement | null {
  if (!value) {
    return fallback;
  }

  if (typeof value === 'string') {
    return document.querySelector<HTMLElement>(value);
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
export interface InfiniteScrollSignature {
  Element: HTMLElement;
  Args: InfiniteScrollComponentBaseProps & {
    params?: ReloadOptions;
    itemsElement?: ElementOption;
    startElement?: ElementOption;
    endElement?: ElementOption;
  };
  Blocks: {
    default: [state: InfiniteScrollSlotProps];
    previous: [state: InfiniteScrollActionSlotProps];
    next: [state: InfiniteScrollActionSlotProps];
    loading: [state: InfiniteScrollActionSlotProps];
  };
}

export default class InfiniteScroll extends Component<InfiniteScrollSignature> {
  @tracked loadingPrevious = false;
  @tracked loadingNext = false;
  @tracked requestCount = 0;
  @tracked hasPreviousPage: boolean;
  @tracked hasNextPage: boolean;
  @tracked instance: UseInfiniteScrollProps | null = null;

  itemsElement: HTMLElement | null = null;
  startElement: HTMLElement | null = null;
  endElement: HTMLElement | null = null;

  constructor(owner: Owner, args: InfiniteScrollSignature['Args']) {
    super(owner, args);

    const scrollProp = page.scrollProps?.[args.data];
    this.hasPreviousPage = Boolean(scrollProp?.previousPage);
    this.hasNextPage = Boolean(scrollProp?.nextPage);
  }

  get manualMode(): boolean {
    const { manual = false, manualAfter = 0 } = this.args;
    return manual || (manualAfter > 0 && this.requestCount >= manualAfter);
  }

  get autoLoad(): boolean {
    return !this.manualMode;
  }

  get previous(): InfiniteScrollActionSlotProps {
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

  get next(): InfiniteScrollActionSlotProps {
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

  get reverse(): boolean {
    return this.args.reverse ?? false;
  }

  get showStartTop(): boolean {
    return !this.args.startElement && !this.reverse;
  }

  get showEndTop(): boolean {
    return !this.args.endElement && this.reverse;
  }

  get showStartBottom(): boolean {
    return !this.args.startElement && this.reverse;
  }

  get showEndBottom(): boolean {
    return !this.args.endElement && !this.reverse;
  }

  fetchPrevious = (options?: ReloadOptions): void => this.instance?.dataManager.fetchPrevious(options);

  fetchNext = (options?: ReloadOptions): void => this.instance?.dataManager.fetchNext(options);

  registerStart = (element: HTMLElement): void => {
    this.startElement = element;
  };

  registerEnd = (element: HTMLElement): void => {
    this.endElement = element;
  };

  registerItems = (element: HTMLElement): (() => void) => {
    this.itemsElement = element;
    // The start and end elements install in the same render; set up once they all exist.
    queueMicrotask(() => this.setup());

    return () => this.instance?.flush();
  };

  sync(): void {
    if (!this.instance) {
      return;
    }

    const { dataManager } = this.instance;
    this.requestCount = dataManager.getRequestCount();
    this.hasPreviousPage = dataManager.hasPrevious();
    this.hasNextPage = dataManager.hasNext();
  }

  setup(): void {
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
      getStartElement: () => start as HTMLElement,
      getEndElement: () => end as HTMLElement,
      getItemsElement: () => items as HTMLElement,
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
