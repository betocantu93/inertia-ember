import { tracked } from '@glimmer/tracking';
import { createLayoutPropsStore } from '@inertiajs/core';

const store = createLayoutPropsStore();

class LayoutPropsState {
  @tracked shared = {};
  @tracked named = {};
}

export const layoutProps = new LayoutPropsState();

function sync() {
  const snapshot = store.get();
  layoutProps.shared = snapshot.shared;
  layoutProps.named = snapshot.named;
}

store.subscribe(sync);

/**
 * Pass props from a page up to its persistent layouts: `setLayoutProps({ title: 'Inbox' })` reaches every
 * layout, `setLayoutProps('sidebar', { collapsed: true })` only the layout named `sidebar`.
 */
export function setLayoutProps(nameOrProps, props) {
  if (typeof nameOrProps === 'string') {
    store.setFor(nameOrProps, props);
  } else {
    store.set(nameOrProps);
  }
}

export function resetLayoutProps() {
  store.reset();
  sync();
}
