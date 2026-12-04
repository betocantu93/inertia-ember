import { trackedObject } from '@ember/reactive/collections';
import { type LayoutProps, type NamedLayoutProps, createLayoutPropsStore } from '@inertiajs/core';

import { syncTrackedObject } from './page.ts';

const store = createLayoutPropsStore();
const sharedStore = /*#__PURE__*/ trackedObject<Record<string, unknown>>({});
const namedStores = new Map<string, Record<string, unknown>>();
let prevShared: Record<string, unknown> = {};
const prevNamed = new Map<string, Record<string, unknown>>();

export const sharedLayoutProps: Record<string, unknown> = sharedStore;

export function namedLayoutProps(name: string): Record<string, unknown> {
  let target = namedStores.get(name);

  if (!target) {
    target = trackedObject<Record<string, unknown>>({});
    namedStores.set(name, target);
  }

  return target;
}

function sync(): void {
  const snapshot = store.get();
  prevShared = syncTrackedObject(sharedStore, prevShared, snapshot.shared);

  for (const [name, target] of namedStores) {
    const next = snapshot.named[name] ?? {};
    const prev = prevNamed.get(name) ?? {};
    prevNamed.set(name, syncTrackedObject(target, prev, next));
  }

  for (const name in snapshot.named) {
    if (Object.hasOwn(snapshot.named, name) && !namedStores.has(name)) {
      const target = namedLayoutProps(name);
      prevNamed.set(name, syncTrackedObject(target, {}, snapshot.named[name]!));
    }
  }
}

store.subscribe(sync);

/**
 * Pass props from a page up to its persistent layouts: `setLayoutProps({ title: 'Inbox' })` reaches every
 * layout, `setLayoutProps('sidebar', { collapsed: true })` only the layout named `sidebar`. Both are typed by
 * `layoutProps` in your `InertiaConfig`.
 */
export function setLayoutProps(props: Partial<LayoutProps>): void;
export function setLayoutProps<K extends keyof NamedLayoutProps>(name: K, props: Partial<NamedLayoutProps[K]>): void;
export function setLayoutProps(nameOrProps: string | Partial<LayoutProps>, props?: Record<string, unknown>): void {
  if (typeof nameOrProps === 'string') {
    store.setFor(nameOrProps as keyof NamedLayoutProps, props as never);
  } else {
    store.set(nameOrProps);
  }
}

export function resetLayoutProps(): void {
  store.reset();
  sync();
}
