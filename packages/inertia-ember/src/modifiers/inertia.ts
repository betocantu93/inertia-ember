import type { ModifierLike } from '@glint/template';
import {
  type CacheForOption,
  type LinkComponentBaseProps,
  type LinkPrefetchOption,
  type Method,
  type VisitOptions,
  isUrlMethodPair,
  mergeDataIntoQueryString,
  resolveUrlMethodPairComponent,
  router,
  shouldIntercept,
  shouldNavigate,
} from '@inertiajs/core';

import { defineModifier, type NamedArgs } from '../-private/modifier.ts';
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
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => key in b && a[key] === b[key]);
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
  baseParams: VisitOptions = {};
  visitParams: VisitOptions = {};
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

  configure(named: NamedArgs): void {
    this.named = named;

    const {
      cacheFor = 0,
      prefetch = false,
      cacheTags = [],
      viewTransition = false,
      component,
      instant = false,
      pageProps = null,
      ...rest
    } = named;
    const params = rest as LinkOptions & Record<string, Callback | undefined>;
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

    if (element.tagName === 'A') {
      element.setAttribute('href', href);
    }

    const resolvedComponent = (component ??
      (instant && isUrlMethodPair(params.href) ? resolveUrlMethodPairComponent(params.href) : null)) as string | null;

    this.baseParams = {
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

    this.visitParams = {
      ...this.baseParams,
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

    this.addListeners();
  }

  dispatch(type: string, detail: object, cancelable = false): boolean {
    return this.element.dispatchEvent(new CustomEvent(type, { detail, cancelable }));
  }

  visit(): void {
    router.visit(this.href, this.visitParams);
  }

  prefetch(): void {
    router.prefetch(
      this.href,
      {
        ...this.baseParams,
        onPrefetching: this.visitParams.onPrefetching,
        onPrefetched: this.visitParams.onPrefetched,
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

  addListeners(): void {
    this.removeListeners();

    const handlers: Record<string, Handler> = this.prefetchModes.includes('hover')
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
      : this.prefetchModes.includes('click')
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
    this.listeners.forEach(([event, handler]) => this.element.removeEventListener(event, handler as EventListener));
    this.listeners = [];
  }
}

export default defineModifier(InertiaModifier) as unknown as ModifierLike<InertiaSignature>;
