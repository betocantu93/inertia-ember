import { capabilities, setModifierManager } from '@ember/modifier';
import type { ModifierLike } from '@glint/template';
import {
  type CacheForOption,
  type LinkComponentBaseProps,
  type LinkPrefetchOption,
  type Method,
  type VisitOptions,
  isUrlMethodPair,
  resolveUrlMethodPairComponent,
  router,
  shouldIntercept,
  shouldNavigate,
} from '@inertiajs/core';

import { defineModifier, type NamedArgs } from '../-private/modifier.ts';
import { mergeDataIntoQueryString } from '../-private/url.ts';
import { config } from '../config.ts';

/** `<Link>`'s and `{{inertia}}`'s named arguments, the same as the other adapters' `<Link>` props. */
export type LinkOptions = LinkComponentBaseProps & { reset?: string[] };

export interface InertiaSignature {
  Element: HTMLElement;
  Args: { Named: LinkOptions };
}

type Callback = (value?: unknown, extra?: unknown) => unknown;
type Handler = (event: KeyboardEvent & MouseEvent) => void;

const CALLBACKS: Record<string, string> = {
  onBefore: 'before',
  onBeforeUpdate: 'beforeUpdate',
  onStart: 'start',
  onProgress: 'progress',
  onFinish: 'finish',
  onCancel: 'cancel',
  onSuccess: 'success',
  onError: 'error',
  onHttpException: 'httpException',
  onNetworkError: 'networkError',
  onFlash: 'flash',
  onCancelToken: 'cancel-token',
  onPrefetching: 'prefetching',
  onPrefetched: 'prefetched',
};

function sameArgs(a: NamedArgs, b: NamedArgs): boolean {
  let countA = 0;

  for (const key in a) {
    if (!Object.hasOwn(a, key)) {
      continue;
    }

    if (!Object.hasOwn(b, key) || a[key] !== b[key]) {
      return false;
    }

    countA++;
  }

  let countB = 0;

  for (const key in b) {
    if (Object.hasOwn(b, key)) {
      countB++;
    }
  }

  return countA === countB;
}

/**
 * Turns any element into an Inertia link: `<a href="/users" {{inertia}}>`,
 * `<button {{inertia href="/logout" method="post"}}>`, or `{{inertia href="/" prefetch="mount"}}`.
 * Named arguments match `<Link>`'s, and callbacks such as `onSuccess` also fire as DOM events.
 */
class InertiaModifier {
  element!: HTMLElement;
  inFlightCount = 0;
  hoverTimeout: ReturnType<typeof setTimeout> | undefined;
  prefetchModes: LinkPrefetchOption[] = [];
  cacheFor: CacheForOption | CacheForOption[] = 0;
  cacheTags: string[] = [];
  href = '';
  method: Method = 'get';
  data: VisitOptions['data'] = {};
  #params: { base: VisitOptions; visit: VisitOptions } | undefined;
  listeners: Array<[string, Handler]> = [];
  named: NamedArgs = {};

  install(element: HTMLElement, _positional: unknown[], named: NamedArgs): void {
    this.element = element;
    this.configure(named);

    if (this.prefetchModes.includes('mount')) {
      this.prefetch();
    }
  }

  update(_positional: unknown[], named: NamedArgs): void {
    // Ember updates a modifier when anything its arguments were read from changed, even if the values are the same:
    // a list row given a new object with the same id updates every link in it. Same values, nothing to do.
    if (sameArgs(named, this.named)) {
      return;
    }

    this.configure(named);
  }

  teardown(): void {
    clearTimeout(this.hoverTimeout);
    this.removeListeners();
  }

  configure(named: NamedArgs, setHref = true, listen = true): void {
    this.named = named;
    this.#params = undefined;

    const { cacheFor = 0, prefetch = false, cacheTags = [] } = named;
    const params = named as LinkOptions;
    const element = this.element;

    this.prefetchModes =
      prefetch === true ? ['hover'] : prefetch === false ? [] : ([prefetch].flat() as LinkPrefetchOption[]);
    this.cacheFor =
      cacheFor !== 0
        ? (cacheFor as CacheForOption | CacheForOption[])
        : this.prefetchModes.length === 1 && this.prefetchModes[0] === 'click'
          ? 0
          : (config.get('prefetch.cacheFor') as CacheForOption);
    this.cacheTags = [cacheTags as string | string[]].flat();

    const method = (
      isUrlMethodPair(params.href) ? params.href.method : params.method?.toLowerCase() || 'get'
    ) as Method;
    const rawHref = isUrlMethodPair(params.href) ? params.href.url : params.href || element.getAttribute('href') || '';
    const [href, data] = mergeDataIntoQueryString(
      method,
      rawHref,
      params.data || {},
      params.queryStringArrayFormat || 'brackets',
    );

    this.href = href;
    this.method = method;
    this.data = data as VisitOptions['data'];

    if (setHref && element.tagName === 'A' && element.getAttribute('href') !== href) {
      element.setAttribute('href', href);
    }

    if (listen) {
      this.addListeners();
    }
  }

  // The options for a visit, built the first time the link is used: a page with a thousand links makes a thousand
  // modifiers, and few of them are ever clicked.
  get params(): { base: VisitOptions; visit: VisitOptions } {
    if (this.#params) {
      return this.#params;
    }

    const {
      cacheFor: _cacheFor,
      prefetch: _prefetch,
      cacheTags: _cacheTags,
      viewTransition = false,
      component,
      instant = false,
      pageProps = null,
      ...rest
    } = this.named;
    const params = rest as LinkOptions & Record<string, Callback | undefined>;
    const { data, method } = this;

    const resolvedComponent = (component ??
      (instant && isUrlMethodPair(params.href) ? resolveUrlMethodPairComponent(params.href) : null)) as string | null;

    const base: VisitOptions = {
      data,
      method,
      replace: params.replace || false,
      preserveScroll: params.preserveScroll || false,
      preserveState: params.preserveState ?? method !== 'get',
      preserveUrl: params.preserveUrl || false,
      only: params.only || [],
      except: params.except || [],
      reset: params.reset || [],
      headers: params.headers || {},
      async: params.async || false,
      component: resolvedComponent,
      pageProps: pageProps as VisitOptions['pageProps'],
    };

    const callback =
      (name: string, detailKey?: string): Callback =>
      (value, extra) => {
        const result = params[name]?.(value, extra);
        const event = this.dispatch(
          CALLBACKS[name] ?? name,
          detailKey ? { [detailKey]: value } : {},
          name === 'onBefore',
        );

        return name === 'onBefore' && (result === false || event === false) ? false : result;
      };

    const visit = {
      ...base,
      viewTransition: viewTransition as VisitOptions['viewTransition'],
      onBefore: callback('onBefore', 'visit'),
      onStart: (visit: unknown) => {
        this.inFlightCount++;
        this.syncLoadingAttribute();
        return callback('onStart', 'visit')(visit);
      },
      onProgress: callback('onProgress', 'progress'),
      onBeforeUpdate: callback('onBeforeUpdate', 'page'),
      onFinish: (visit: unknown) => {
        this.inFlightCount--;
        this.syncLoadingAttribute();
        return callback('onFinish', 'visit')(visit);
      },
      onCancel: callback('onCancel'),
      onSuccess: callback('onSuccess', 'page'),
      onError: callback('onError', 'errors'),
      onHttpException: callback('onHttpException', 'response'),
      onNetworkError: callback('onNetworkError', 'error'),
      onFlash: callback('onFlash', 'flash'),
      onCancelToken: callback('onCancelToken', 'token'),
      onPrefetching: callback('onPrefetching', 'visit'),
      onPrefetched: callback('onPrefetched', 'response'),
    } as VisitOptions;

    return (this.#params = { base, visit });
  }

  dispatch(type: string, detail: object, cancelable = false): boolean {
    return this.element.dispatchEvent(new CustomEvent(type, { detail, cancelable }));
  }

  visit(): void {
    router.visit(this.href, this.params.visit);
  }

  prefetch(): void {
    router.prefetch(
      this.href,
      {
        ...this.params.base,
        onPrefetching: this.params.visit.onPrefetching,
        onPrefetched: this.params.visit.onPrefetched,
      },
      { cacheFor: this.cacheFor as never, cacheTags: this.cacheTags },
    );
  }

  syncLoadingAttribute(): void {
    if (this.inFlightCount > 0) {
      this.element.setAttribute('data-loading', '');
    } else {
      this.element.removeAttribute('data-loading');
    }
  }

  delegated = false;

  addListeners(): void {
    this.removeListeners();

    const isHover = this.prefetchModes.includes('hover');
    const isClickPrefetch = !isHover && this.prefetchModes.includes('click');

    if (!isHover && !isClickPrefetch && ensureDelegatedClick(this.element)) {
      this.delegated = true;
      delegatedLinks.set(this.element, this);
      return;
    }

    const handlers: Record<string, Handler> = isHover
      ? {
          mouseenter: () => {
            this.hoverTimeout = setTimeout(() => this.prefetch(), config.get('prefetch.hoverDelay') as number);
          },
          mouseleave: () => clearTimeout(this.hoverTimeout),
          click: (event) => {
            clearTimeout(this.hoverTimeout);

            if (shouldIntercept(event)) {
              event.preventDefault();
              this.visit();
            }
          },
        }
      : isClickPrefetch
        ? {
            mousedown: (event) => {
              if (shouldIntercept(event)) {
                event.preventDefault();
                this.prefetch();
              }
            },
            keydown: (event) => {
              if (shouldNavigate(event)) {
                event.preventDefault();
                this.prefetch();
              }
            },
            mouseup: (event) => {
              if (shouldIntercept(event)) {
                event.preventDefault();
                this.visit();
              }
            },
            keyup: (event) => {
              if (shouldNavigate(event)) {
                event.preventDefault();
                this.visit();
              }
            },
            click: (event) => {
              if (shouldIntercept(event)) {
                event.preventDefault();
              }
            },
          }
        : {
            click: (event) => {
              if (shouldIntercept(event)) {
                event.preventDefault();
                this.visit();
              }
            },
          };

    this.listeners = Object.entries(handlers);
    this.listeners.forEach(([event, handler]) => this.element.addEventListener(event, handler as EventListener));
  }

  removeListeners(): void {
    if (this.delegated) {
      delegatedLinks.delete(this.element);
      this.delegated = false;
    }

    if (this.listeners.length > 0) {
      this.listeners.forEach(([event, handler]) => this.element.removeEventListener(event, handler as EventListener));
      this.listeners = [];
    }
  }
}

export default /*#__PURE__*/ defineModifier(InertiaModifier) as unknown as ModifierLike<InertiaSignature>;

/**
 * `<Link>`'s own modifier: the same, with the options in one object, the link's arguments. Reading them here, and not
 * as one named argument each, costs a link only what it was given: Glimmer makes a reference per named argument for
 * every link, used or not.
 */
class LinkModifier extends InertiaModifier {
  override install(element: HTMLElement, [options]: unknown[]): void {
    super.install(element, [], { ...(options as NamedArgs) });
  }

  override update([options]: unknown[]): void {
    super.update([], { ...(options as NamedArgs) });
  }
}

export const linkModifier = /*#__PURE__*/ defineModifier(LinkModifier) as unknown as ModifierLike<{
  Element: HTMLElement;
  Args: { Positional: [options: LinkOptions] };
}>;

export interface AnchorLinkSource {
  readonly args: LinkOptions;
}

export interface FastLinkState {
  element: HTMLElement | null;
  source: AnchorLinkSource;
  modifier: InertiaModifier | undefined;
  delegated: boolean;
}

interface AnchorLinkArgs {
  positional: readonly [source: AnchorLinkSource, prefetch?: LinkOptions['prefetch']];
  named: NamedArgs;
}

class AnchorPrefetchModifier extends InertiaModifier {
  source: AnchorLinkSource;

  constructor(source: AnchorLinkSource) {
    super();
    this.source = source;
  }

  override install(element: HTMLElement, _positional: unknown[], named: NamedArgs): void {
    this.element = element;
    this.configure(named, false, true);

    if (this.prefetchModes.includes('mount')) {
      this.prefetch();
    }
  }

  override update(_positional: unknown[], named: NamedArgs): void {
    if (sameArgs(named, this.named)) {
      return;
    }

    this.configure(named, false, true);
  }

  syncSource(): void {
    const named = { ...(this.source.args as NamedArgs) };

    if (!sameArgs(named, this.named)) {
      this.configure(named, false, false);
    }
  }

  override visit(): void {
    this.syncSource();
    super.visit();
  }

  override prefetch(): void {
    this.syncSource();
    super.prefetch();
  }
}

type DelegatedEntry = FastLinkState | InertiaModifier;

const delegatedLinks = new WeakMap<Element, DelegatedEntry>();
const delegatedDocuments = new WeakSet<object>();

function handleDelegatedClick(event: Event): void {
  let node = event.target as Node | null;

  if (node && node.nodeType !== undefined && node.nodeType !== 1) {
    node = node.parentElement;
  }

  while (node) {
    const el = node as HTMLElement;
    const entry = delegatedLinks.get(el);
    const isPlainLink = !entry && typeof el.hasAttribute === 'function' && el.hasAttribute('data-inertia-link');

    if (entry || isPlainLink) {
      const clickEvent = event as MouseEvent;
      const interceptEvent = {
        currentTarget: node,
        target: event.target,
        defaultPrevented: event.defaultPrevented,
        altKey: clickEvent.altKey,
        ctrlKey: clickEvent.ctrlKey,
        metaKey: clickEvent.metaKey,
        shiftKey: clickEvent.shiftKey,
        ...('button' in event ? { button: clickEvent.button } : {}),
      };

      if (shouldIntercept(interceptEvent as unknown as MouseEvent)) {
        event.preventDefault();

        if (isPlainLink) {
          const modifier = new InertiaModifier();
          modifier.element = el;
          modifier.configure({}, false, false);
          delegatedLinks.set(el, modifier);
          modifier.visit();
        } else if (entry instanceof InertiaModifier) {
          if (typeof el.hasAttribute === 'function' && el.hasAttribute('data-inertia-link')) {
            const currentHref = el.getAttribute('href') || '';
            if (entry.href !== currentHref) {
              entry.configure({}, false, false);
            }
          }
          entry.visit();
        } else if (entry) {
          const named = { ...(entry.source.args as NamedArgs) };
          let modifier = entry.modifier;

          if (!modifier) {
            modifier = entry.modifier = new InertiaModifier();
            modifier.element = el;
            modifier.configure(named, false, false);
          } else if (!sameArgs(named, modifier.named)) {
            modifier.configure(named, false, false);
          }

          modifier.visit();
        }
      }

      return;
    }

    node = el.parentElement ?? null;
  }
}

export function ensureDocumentDelegatedClick(
  doc: Document | null = typeof document !== 'undefined' ? document : null,
): boolean {
  if (!doc) {
    return false;
  }

  if (!delegatedDocuments.has(doc)) {
    delegatedDocuments.add(doc);
    doc.addEventListener('click', handleDelegatedClick);
  }

  return true;
}

function ensureDelegatedClick(element: Element): boolean {
  return ensureDocumentDelegatedClick(element.ownerDocument ?? (typeof document !== 'undefined' ? document : null));
}

/**
 * Fast-path modifier for `<Link>` anchors (`<a>`): disables auto-tracking so list re-renders trigger zero
 * `updateModifier` calls, and delegates non-prefetch clicks through a single `document` listener.
 */
export const anchorLinkManager = {
  capabilities: /*#__PURE__*/ capabilities('3.22', { disableAutoTracking: true }),

  createModifier(_definition: unknown, args: AnchorLinkArgs): FastLinkState {
    return {
      element: null,
      source: args.positional[0],
      modifier: undefined,
      delegated: false,
    };
  },

  installModifier(state: FastLinkState, element: HTMLElement, args: AnchorLinkArgs): void {
    state.element = element;
    state.source = args.positional[0];
    const prefetch = args.positional[1];

    if (!prefetch) {
      state.delegated = true;
      delegatedLinks.set(element, state);
      ensureDelegatedClick(element);
      return;
    }

    const modifier = new AnchorPrefetchModifier(state.source);
    state.modifier = modifier;
    modifier.install(element, [], { ...(state.source.args as NamedArgs) });
  },

  updateModifier(state: FastLinkState, args: AnchorLinkArgs): void {
    state.source = args.positional[0];
    const prefetch = args.positional[1];
    const element = state.element;

    if (!element) {
      return;
    }

    if (!prefetch) {
      if (!state.delegated) {
        state.modifier?.teardown();
        state.modifier = undefined;
        state.delegated = true;
        delegatedLinks.set(element, state);
        ensureDelegatedClick(element);
      }
      return;
    }

    if (state.delegated) {
      delegatedLinks.delete(element);
      state.delegated = false;
      state.modifier = undefined;
    }

    if (!state.modifier) {
      const modifier = new AnchorPrefetchModifier(state.source);
      state.modifier = modifier;
      modifier.install(element, [], { ...(state.source.args as NamedArgs) });
    } else {
      if (state.modifier instanceof AnchorPrefetchModifier) {
        state.modifier.source = state.source;
      }
      state.modifier.update([], { ...(state.source.args as NamedArgs) });
    }
  },

  destroyModifier(state: FastLinkState): void {
    if (state.delegated && state.element) {
      delegatedLinks.delete(state.element);
      state.delegated = false;
    }

    state.modifier?.teardown();
  },
};

class AnchorLinkModifier {}

export const anchorLinkModifier = /*#__PURE__*/ setModifierManager(
  () => anchorLinkManager as never,
  AnchorLinkModifier,
) as unknown as ModifierLike<{
  Element: HTMLAnchorElement;
  Args: { Positional: [source: AnchorLinkSource, prefetch?: LinkOptions['prefetch']] };
}>;
