import { trackedObject } from '@ember/reactive/collections';
import type { FlashData, Page, PageProps, SharedPageProps } from '@inertiajs/core';

import { isServerRendering } from './-private/environment.ts';
import type { PagePropsOf } from './types.ts';

const READ_ONLY_ERROR = '[inertia-ember] The page is read-only. Use router.replace() to change it.';

function readOnlyProxy<T extends object>(target: T): T {
  return new Proxy(target, {
    set() {
      throw new Error(READ_ONLY_ERROR);
    },
    deleteProperty() {
      throw new Error(READ_ONLY_ERROR);
    },
    defineProperty() {
      throw new Error(READ_ONLY_ERROR);
    },
    getPrototypeOf() {
      return Object.prototype;
    },
  });
}

function sameStringArray(a: unknown, b: unknown): boolean {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
    return false;
  }

  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }

  return true;
}

// Diff plain snapshots against `store` without reading `store` (which would entangle with any active tracking frame),
// so only keys that were added, removed, or changed by `Object.is` dirty their subscribers.
export function syncTrackedObject(
  store: Record<string, unknown>,
  prev: Record<string, unknown>,
  next: Record<string, unknown>,
): Record<string, unknown> {
  const snapshot: Record<string, unknown> = {};

  for (const key in prev) {
    if (Object.hasOwn(prev, key) && !Object.hasOwn(next, key)) {
      delete store[key];
    }
  }

  for (const key in next) {
    if (!Object.hasOwn(next, key)) {
      continue;
    }

    const value = next[key];
    snapshot[key] = value;

    if (!Object.hasOwn(prev, key) || !Object.is(prev[key], value)) {
      store[key] = value;
    }
  }

  return snapshot;
}

const propsStore = /*#__PURE__*/ trackedObject<Record<string, unknown>>({});
const flashStore = /*#__PURE__*/ trackedObject<Record<string, unknown>>({});
const propsProxy = /*#__PURE__*/ readOnlyProxy(propsStore);
const flashProxy = /*#__PURE__*/ readOnlyProxy(flashStore);

const fields = /*#__PURE__*/ trackedObject<Record<string, unknown>>({
  component: '',
  props: propsProxy,
  url: '',
  version: null,
  flash: flashProxy,
  rescuedProps: [],
});

let prevFields: Record<string, unknown> = {
  component: '',
  url: '',
  version: null,
  rescuedProps: [],
};
let prevProps: Record<string, unknown> = {};
let prevFlash: Record<string, unknown> = {};
// During SSR a page renders once synchronously and never re-renders; hold a plain object to skip trackedObject work.
let ssrPage: Record<string, unknown> | null = null;

export function setFlash(flash: FlashData | Record<string, unknown> | undefined): void {
  if (isServerRendering()) {
    if (ssrPage) {
      ssrPage.flash = flash ?? {};
    }
    return;
  }

  prevFlash = syncTrackedObject(flashStore, prevFlash, (flash ?? {}) as Record<string, unknown>);
}

export function setPage(nextPage: Page): void {
  if (isServerRendering()) {
    ssrPage = {
      ...nextPage,
      props: nextPage.props ?? {},
      flash: nextPage.flash ?? {},
      rescuedProps: nextPage.rescuedProps ?? [],
    };
    return;
  }

  ssrPage = null;
  prevProps = syncTrackedObject(propsStore, prevProps, (nextPage.props ?? {}) as Record<string, unknown>);
  setFlash(nextPage.flash);

  const source = nextPage as unknown as Record<string, unknown>;
  const nextFields: Record<string, unknown> = {};

  for (const key in source) {
    if (key === 'props' || key === 'flash' || !Object.hasOwn(source, key)) {
      continue;
    }

    const value = source[key];
    nextFields[key] =
      key === 'rescuedProps' && sameStringArray(prevFields.rescuedProps, value) ? prevFields.rescuedProps : value;
  }

  if (!Object.hasOwn(nextFields, 'rescuedProps')) {
    nextFields.rescuedProps = sameStringArray(prevFields.rescuedProps, []) ? prevFields.rescuedProps : [];
  }

  prevFields = syncTrackedObject(fields, prevFields, nextFields);
}

const currentTarget = (): Record<string, unknown> => (isServerRendering() && ssrPage ? ssrPage : fields);

/**
 * The current Inertia page. Reads are tracked per key on `page`, `page.props`, and `page.flash`, so partial
 * reloads and flash updates only invalidate templates and getters whose keys actually changed. Its props are
 * typed by `sharedPageProps` in your `InertiaConfig`, its flash by `flashDataType`.
 */
export const page: Page<SharedPageProps> = /*#__PURE__*/ new Proxy({} as Page<SharedPageProps>, {
  get(_target, key) {
    return Reflect.get(currentTarget(), key);
  },
  has(_target, key) {
    return key in currentTarget();
  },
  ownKeys() {
    return Reflect.ownKeys(currentTarget());
  },
  getOwnPropertyDescriptor(_target, key) {
    const target = currentTarget();
    return key in target ? { enumerable: true, configurable: true, value: Reflect.get(target, key) } : undefined;
  },
  set() {
    throw new Error(READ_ONLY_ERROR);
  },
  deleteProperty() {
    throw new Error(READ_ONLY_ERROR);
  },
  defineProperty() {
    throw new Error(READ_ONLY_ERROR);
  },
  getPrototypeOf() {
    return Object.prototype;
  },
});

/** The current page, with props typed as your shared props plus `TPageProps`. */
export function usePage<TPageProps extends object = PageProps>(): Omit<Page<SharedPageProps>, 'props'> & {
  props: PagePropsOf<TPageProps>;
} {
  return page as never;
}

export default page;
