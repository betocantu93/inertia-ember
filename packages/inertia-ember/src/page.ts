import { tracked } from '@glimmer/tracking';
import type { Page, PageProps, SharedPageProps } from '@inertiajs/core';

import type { PagePropsOf } from './types.ts';

class PageState {
  @tracked current = {
    component: '',
    props: {},
    url: '',
    version: null,
    flash: {},
    rescuedProps: [],
  } as unknown as Page<SharedPageProps>;
}

const state = new PageState();

export function setPage(page: Page): void {
  state.current = page as Page<SharedPageProps>;
}

/**
 * The current Inertia page. Every read is tracked, so templates and getters that use it update when
 * Inertia swaps the page or a partial reload changes its props. Its props are typed by `sharedPageProps`
 * in your `InertiaConfig`, its flash by `flashDataType`.
 */
export const page: Page<SharedPageProps> = new Proxy({} as Page<SharedPageProps>, {
  get(_target, key) {
    return state.current[key as keyof Page];
  },
  has(_target, key) {
    return key in state.current;
  },
  ownKeys() {
    return Reflect.ownKeys(state.current);
  },
  getOwnPropertyDescriptor(_target, key) {
    return key in state.current
      ? { enumerable: true, configurable: true, value: state.current[key as keyof Page] }
      : undefined;
  },
  set() {
    throw new Error('[inertia-ember] The page is read-only. Use router.replace() to change it.');
  },
});

/** The current page, with props typed as your shared props plus `TPageProps`. */
export function usePage<TPageProps extends object = PageProps>(): Omit<Page<SharedPageProps>, 'props'> & {
  props: PagePropsOf<TPageProps>;
} {
  return page as never;
}

export default page;
