import { tracked } from '@glimmer/tracking';

class PageState {
  @tracked current = {
    component: '',
    props: {},
    url: '',
    version: null,
    flash: {},
  };
}

const state = new PageState();

export function setPage(page) {
  state.current = page;
}

/**
 * The current Inertia page. Every read is tracked, so templates and getters that use it update when
 * Inertia swaps the page or a partial reload changes its props.
 */
export const page = new Proxy(
  {},
  {
    get(_target, key) {
      return state.current[key];
    },
    has(_target, key) {
      return key in state.current;
    },
    ownKeys() {
      return Reflect.ownKeys(state.current);
    },
    getOwnPropertyDescriptor(_target, key) {
      return key in state.current ? { enumerable: true, configurable: true, value: state.current[key] } : undefined;
    },
    set() {
      throw new Error('[inertia-ember] The page is read-only. Use router.replace() to change it.');
    },
  },
);

export function usePage() {
  return page;
}

export default page;
