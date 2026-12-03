import {
  isUrlMethodPair,
  mergeDataIntoQueryString,
  resolveUrlMethodPairComponent,
  router,
  shouldIntercept,
  shouldNavigate,
} from '@inertiajs/core';

import { defineModifier } from '../-private/modifier.js';
import { config } from '../config.js';

const CALLBACKS = {
  onBefore: 'before',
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

/**
 * Turns any element into an Inertia link: `<a href="/users" {{inertia}}>`,
 * `<button {{inertia href="/logout" method="post"}}>`, or `{{inertia href="/" prefetch="mount"}}`.
 * Named arguments match `<Link>`'s, and callbacks such as `onSuccess` also fire as DOM events.
 */
class InertiaModifier {
  element = null;
  inFlightCount = 0;
  hoverTimeout = null;
  prefetchModes = [];
  cacheFor = 0;
  cacheTags = [];
  href = '';
  baseParams = {};
  visitParams = {};
  listeners = [];

  install(element, _positional, named) {
    this.element = element;
    this.configure(named);

    if (this.prefetchModes.includes('mount')) {
      this.prefetch();
    }
  }

  update(_positional, named) {
    this.configure(named);
  }

  teardown() {
    clearTimeout(this.hoverTimeout);
    this.removeListeners();
  }

  configure({
    cacheFor = 0,
    prefetch = false,
    cacheTags = [],
    viewTransition = false,
    component,
    instant = false,
    pageProps = null,
    ...params
  }) {
    const element = this.element;

    this.prefetchModes = prefetch === true ? ['hover'] : prefetch === false ? [] : [prefetch].flat();
    this.cacheFor =
      cacheFor !== 0
        ? cacheFor
        : this.prefetchModes.length === 1 && this.prefetchModes[0] === 'click'
          ? 0
          : config.get('prefetch.cacheFor');
    this.cacheTags = [cacheTags].flat();

    const method = isUrlMethodPair(params.href) ? params.href.method : params.method?.toLowerCase() || 'get';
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

    const resolvedComponent =
      component ?? (instant && isUrlMethodPair(params.href) ? resolveUrlMethodPairComponent(params.href) : null);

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
      pageProps,
    };

    const callback = (name, detailKey) => (value, extra) => {
      const result = params[name]?.(value, extra);
      const event = this.dispatch(CALLBACKS[name], detailKey ? { [detailKey]: value } : {}, name === 'onBefore');

      return name === 'onBefore' && (result === false || event === false) ? false : result;
    };

    this.visitParams = {
      ...this.baseParams,
      viewTransition,
      onBefore: callback('onBefore', 'visit'),
      onStart: (visit) => {
        this.inFlightCount++;
        this.syncLoadingAttribute();
        return callback('onStart', 'visit')(visit);
      },
      onProgress: callback('onProgress', 'progress'),
      onFinish: (visit) => {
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
    };

    this.addListeners();
  }

  dispatch(type, detail, cancelable = false) {
    return this.element.dispatchEvent(new CustomEvent(type, { detail, cancelable }));
  }

  visit() {
    router.visit(this.href, this.visitParams);
  }

  prefetch() {
    router.prefetch(
      this.href,
      {
        ...this.baseParams,
        onPrefetching: this.visitParams.onPrefetching,
        onPrefetched: this.visitParams.onPrefetched,
      },
      { cacheFor: this.cacheFor, cacheTags: this.cacheTags },
    );
  }

  syncLoadingAttribute() {
    if (this.inFlightCount > 0) {
      this.element.setAttribute('data-loading', '');
    } else {
      this.element.removeAttribute('data-loading');
    }
  }

  addListeners() {
    this.removeListeners();

    const handlers = this.prefetchModes.includes('hover')
      ? {
          mouseenter: () => {
            this.hoverTimeout = setTimeout(() => this.prefetch(), config.get('prefetch.hoverDelay'));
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
    this.listeners.forEach(([event, handler]) => this.element.addEventListener(event, handler));
  }

  removeListeners() {
    this.listeners.forEach(([event, handler]) => this.element.removeEventListener(event, handler));
    this.listeners = [];
  }
}

export default defineModifier(InertiaModifier);
