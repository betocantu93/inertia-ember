import { router } from '@inertiajs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { usePrefetch, useRemember } from '../src/hooks.ts';

afterEach(() => vi.restoreAllMocks());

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

  it('starts from what history has', () => {
    vi.spyOn(router, 'restore').mockReturnValue({ q: 'ember', filters: { tags: [], open: true } });
    vi.spyOn(router, 'remember').mockImplementation(() => {});

    const state = useRemember({ q: '', filters: { tags: [] as string[], open: false } }, 'Ideas');

    expect(state.q).toBe('ember');
    expect(state.filters.open).toBe(true);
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
    vi.unstubAllGlobals();
  });
});
