import { tracked } from '@glimmer/tracking';
import { registerDestructor } from '@ember/destroyable';
import { trackedArray, trackedObject } from '@ember/reactive/collections';
import { type PollOptions, type ReloadOptions, type VisitOptions, propRefreshes, router } from '@inertiajs/core';
import { cloneDeep, isEqual, isPlainObject } from 'es-toolkit';
import { get } from 'es-toolkit/compat';

import { isServerRendering } from './-private/environment.ts';
import { page } from './page.ts';

// Ember has no hooks: each of these takes the component (or any destroyable) that owns it, and cleans
// up when that owner is destroyed.

export interface Poll {
  readonly polling: boolean;
  start(): void;
  stop(): void;
}

export interface Prefetch {
  readonly isPrefetched: boolean;
  readonly isPrefetching: boolean;
  readonly lastUpdatedAt: number | null;
  flush(): void;
}

export interface Prop<T = unknown> {
  readonly value: T | undefined;
  readonly loading: boolean;
  readonly loaded: boolean;
}

class PollState {
  @tracked polling = false;
}

/**
 * Reload the page every `interval` ms while `owner` lives: `poll = usePoll(this, 5000, { only: ['stats'] })`.
 * Pass `{ autoStart: false }` and call `poll.start()` / `poll.stop()` yourself.
 */
export function usePoll(
  owner: object,
  interval: number,
  requestOptions: ReloadOptions | (() => ReloadOptions) = {},
  options: PollOptions = {},
): Poll {
  if (isServerRendering()) {
    return { polling: false, start() {}, stop() {} };
  }

  const autoStart = options.autoStart ?? true;
  const { start, stop, destroy } = router.poll(interval, requestOptions, {
    ...options,
    autoStart: false,
  });
  const state = new PollState();

  const api = {
    get polling() {
      return state.polling;
    },
    start() {
      start();
      state.polling = true;
    },
    stop() {
      stop();
      state.polling = false;
    },
  };

  registerDestructor(owner, () => destroy());

  if (autoStart) {
    api.start();
  }

  return api;
}

class PrefetchState {
  @tracked isPrefetched = false;
  @tracked isPrefetching = false;
  @tracked lastUpdatedAt: number | null = null;
}

/** Whether the current page came from the prefetch cache, and `flush()` to drop it. */
export function usePrefetch(owner: object, options: VisitOptions = {}): Prefetch {
  const state = new PrefetchState();

  if (isServerRendering()) {
    return { isPrefetched: false, isPrefetching: false, lastUpdatedAt: null, flush() {} };
  }

  const path = () => window.location.pathname;
  const cached = router.getCached(path(), options);

  state.isPrefetched = cached !== null;
  state.isPrefetching = router.getPrefetching(path(), options) !== null;
  state.lastUpdatedAt = cached?.staleTimestamp ?? null;

  const removePrefetching = router.on('prefetching', ({ detail }) => {
    if (detail.visit.url.pathname === path()) {
      state.isPrefetching = true;
    }
  });

  const removePrefetched = router.on('prefetched', ({ detail }) => {
    if (detail.visit.url.pathname === path()) {
      state.isPrefetched = true;
      state.isPrefetching = false;
      state.lastUpdatedAt = router.getCached(path(), options)?.staleTimestamp ?? Date.now();
    }
  });

  registerDestructor(owner, () => {
    removePrefetching();
    removePrefetched();
  });

  return {
    get isPrefetched() {
      return state.isPrefetched;
    },
    get isPrefetching() {
      return state.isPrefetching;
    },
    get lastUpdatedAt() {
      return state.lastUpdatedAt;
    },
    flush() {
      router.flush(path(), options);
    },
  };
}

// Plain objects and arrays, all the way down, become tracked ones, so a nested change re-renders too.
function deepTracked<T>(value: T): T {
  if (Array.isArray(value)) {
    return trackedArray(value.map(deepTracked)) as T;
  }

  if (isPlainObject(value)) {
    return trackedObject(
      Object.fromEntries(Object.entries(value as object).map(([key, item]) => [key, deepTracked(item)])),
    ) as T;
  }

  return value;
}

// Calls `onChange` after any write, at any depth: `state.filters.tags.push('x')` included.
function watch<T extends object>(target: T, onChange: () => void, proxies = new WeakMap<object, object>()): T {
  const cached = proxies.get(target);

  if (cached) {
    return cached as T;
  }

  const proxy = new Proxy(target, {
    get(object, property) {
      const value = Reflect.get(object, property) as unknown;
      return value !== null && typeof value === 'object' ? watch(value, onChange, proxies) : value;
    },
    set(object, property, value) {
      const previous = Reflect.get(object, property);

      if (Object.is(previous, value)) {
        return true;
      }

      Reflect.set(object, property, deepTracked(value));
      onChange();
      return true;
    },
    deleteProperty(object, property) {
      if (!(property in object)) {
        return true;
      }

      Reflect.deleteProperty(object, property);
      onChange();
      return true;
    },
  });

  proxies.set(target, proxy);
  return proxy;
}

/**
 * Local state that survives back and forward navigation: `filters = useRemember({ q: '' }, 'Users/filters')`.
 * It's tracked all the way down, and every change, at any depth, is saved to history.
 */
export function useRemember<T extends object>(initialState: T, key?: string): T {
  if (isServerRendering()) {
    return deepTracked(cloneDeep(initialState));
  }

  const restored = router.restore(key);
  const initialSnapshot = cloneDeep(restored !== undefined ? (restored as T) : initialState);
  const target = deepTracked(initialSnapshot);
  let lastSaved: unknown = restored;

  const save = () => {
    const snapshot = cloneDeep(target);

    if (!isEqual(lastSaved, snapshot)) {
      lastSaved = snapshot;
      router.remember(snapshot, key);
    }
  };

  if (restored === undefined) {
    save();
  }

  return watch(target, save);
}

class PropState {
  @tracked loading = false;
}

/**
 * One prop with its loading state, for live props and partial reloads:
 * `order = useProp(this, 'order')`, then `order.value`, `order.loading`, `order.loaded`.
 */
export function useProp<T = unknown>(owner: object, name: string): Prop<T> {
  const state = new PropState();
  const sync = () => (state.loading = propRefreshes.isRefreshing(name));

  sync();
  registerDestructor(owner, propRefreshes.onChange(sync));

  return {
    get value() {
      return get(page.props, name) as T | undefined;
    },
    get loading() {
      return state.loading;
    },
    get loaded() {
      return get(page.props, name) !== undefined;
    },
  };
}
