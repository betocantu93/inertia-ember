import { tracked } from '@glimmer/tracking';
import { registerDestructor } from '@ember/destroyable';
import { trackedObject } from '@ember/reactive/collections';
import { type PollOptions, type ReloadOptions, type VisitOptions, propRefreshes, router } from '@inertiajs/core';
import { cloneDeep, isEqual } from 'es-toolkit';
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

/**
 * Local state that survives back and forward navigation: `filters = useRemember({ q: '' }, 'Users/filters')`.
 * It's a tracked object; every change is saved to history.
 */
export function useRemember<T extends object>(initialState: T, key?: string): T {
  if (isServerRendering()) {
    return trackedObject(cloneDeep(initialState));
  }

  const restored = router.restore(key);
  const target = trackedObject(restored !== undefined ? (cloneDeep(restored) as T) : cloneDeep(initialState));
  const save = () => {
    const snapshot = cloneDeep({ ...target });

    if (!isEqual(router.restore(key), snapshot)) {
      router.remember(snapshot, key);
    }
  };

  save();

  return new Proxy(target, {
    set(object, property, value) {
      (object as Record<PropertyKey, unknown>)[property] = value;
      save();
      return true;
    },
    deleteProperty(object, property) {
      delete (object as Record<PropertyKey, unknown>)[property];
      save();
      return true;
    },
  });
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
