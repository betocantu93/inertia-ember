import { router } from '@inertiajs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { observe } from '../src/components/when-visible.gts';
import { usePrefetch, useRemember } from '../src/hooks.ts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('useRemember', () => {
  it('saves changes at any depth', () => {
    let saved: unknown;
    vi.spyOn(router, 'restore').mockImplementation(() => saved);
    const remember = vi.spyOn(router, 'remember').mockImplementation((value) => (saved = value));
    const state = useRemember({ q: '', filters: { tags: ['a'] as string[], open: false } }, 'Ideas');

    state.filters.open = true;
    state.filters.tags.push('b');

    expect(saved).toEqual({ q: '', filters: { tags: ['a', 'b'], open: true } });
    // A plain copy goes to history, never the tracked object itself.
    expect(remember.mock.calls.at(-1)![0]).not.toBe(state);
  });

  it('skips no-op writes and redundant restore calls', () => {
    let saved: unknown;
    const restore = vi.spyOn(router, 'restore').mockImplementation(() => saved);
    const remember = vi.spyOn(router, 'remember').mockImplementation((value) => (saved = value));
    const state = useRemember({ q: 'hello', count: 1 }, 'Ideas');

    expect(restore).toHaveBeenCalledTimes(1);
    expect(remember).toHaveBeenCalledTimes(1);

    state.q = 'hello';
    state.count = 1;

    expect(remember).toHaveBeenCalledTimes(1);
    expect(restore).toHaveBeenCalledTimes(1);

    state.q = 'world';
    expect(remember).toHaveBeenCalledTimes(2);
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it('starts from what history has without rewriting unchanged state', () => {
    vi.spyOn(router, 'restore').mockReturnValue({ q: 'ember', filters: { tags: [], open: true } });
    const remember = vi.spyOn(router, 'remember').mockImplementation(() => {});

    const state = useRemember({ q: '', filters: { tags: [] as string[], open: false } }, 'Ideas');

    expect(state.q).toBe('ember');
    expect(state.filters.open).toBe(true);
    expect(remember).not.toHaveBeenCalled();
  });
});

describe('usePrefetch', () => {
  it('updates lastUpdatedAt when the page is prefetched again', () => {
    vi.stubGlobal('window', { location: { pathname: '/ideas' } });
    const listeners: Record<string, (event: unknown) => void> = {};
    vi.spyOn(router, 'on').mockImplementation((name, callback) => {
      listeners[name] = callback as (event: unknown) => void;
      return () => {};
    });
    const getCached = vi.spyOn(router, 'getCached').mockReturnValue(null);
    vi.spyOn(router, 'getPrefetching').mockReturnValue(null);

    const prefetch = usePrefetch({});
    expect(prefetch.lastUpdatedAt).toBe(null);

    getCached.mockReturnValue({ staleTimestamp: 1234 } as never);
    listeners.prefetched!({ detail: { visit: { url: new URL('http://x/ideas') } } });

    expect(prefetch.isPrefetched).toBe(true);
    expect(prefetch.lastUpdatedAt).toBe(1234);
  });
});

describe('<WhenVisible> observer pool', () => {
  it('shares one IntersectionObserver per rootMargin and disconnects when empty', () => {
    const instances: Array<{
      callback: IntersectionObserverCallback;
      options: IntersectionObserverInit | undefined;
      observe: ReturnType<typeof vi.fn>;
      unobserve: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    }> = [];

    class MockIntersectionObserver {
      callback: IntersectionObserverCallback;
      options: IntersectionObserverInit | undefined;
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();

      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        this.callback = callback;
        this.options = options;
        instances.push(this);
      }
    }

    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);

    type ObserveModifier = new () => {
      install(element: Element, positional: unknown[]): void;
      update(positional: unknown[]): void;
      teardown(): void;
    };

    const el1 = {} as Element;
    const el2 = {} as Element;
    const el3 = {} as Element;
    const cb1 = vi.fn();
    const cb2 = vi.fn();
    const cb3 = vi.fn();

    const m1 = new (observe as unknown as ObserveModifier)();
    const m2 = new (observe as unknown as ObserveModifier)();
    const m3 = new (observe as unknown as ObserveModifier)();

    m1.install(el1, [cb1, 200]);
    m2.install(el2, [cb2, 200]);
    m3.install(el3, [cb3, 0]);

    // el1 and el2 share one observer (`200px`), el3 gets its own (`0px`).
    expect(instances).toHaveLength(2);
    expect(instances[0]!.options?.rootMargin).toBe('200px');
    expect(instances[0]!.observe).toHaveBeenCalledTimes(2);
    expect(instances[1]!.options?.rootMargin).toBe('0px');

    // Only the intersecting target's callback runs.
    instances[0]!.callback(
      [
        { target: el1, isIntersecting: false } as IntersectionObserverEntry,
        { target: el2, isIntersecting: true } as IntersectionObserverEntry,
      ],
      instances[0] as unknown as IntersectionObserver,
    );
    expect(cb1).not.toHaveBeenCalled();
    expect(cb2).toHaveBeenCalledTimes(1);

    // Tearing down one element unobserves it without disconnecting the shared observer; tearing down the last disconnects.
    m1.teardown();
    expect(instances[0]!.unobserve).toHaveBeenCalledWith(el1);
    expect(instances[0]!.disconnect).not.toHaveBeenCalled();

    m2.teardown();
    expect(instances[0]!.disconnect).toHaveBeenCalledTimes(1);

    m3.teardown();
    expect(instances[1]!.disconnect).toHaveBeenCalledTimes(1);
  });
});
