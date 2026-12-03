import { tracked } from '@glimmer/tracking';
import { type LayoutProps, type NamedLayoutProps, createLayoutPropsStore } from '@inertiajs/core';

const store = createLayoutPropsStore();

class LayoutPropsState {
  @tracked shared: Record<string, unknown> = {};
  @tracked named: Record<string, Record<string, unknown>> = {};
}

export const layoutProps = new LayoutPropsState();

function sync(): void {
  const snapshot = store.get();
  layoutProps.shared = snapshot.shared;
  layoutProps.named = snapshot.named;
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
