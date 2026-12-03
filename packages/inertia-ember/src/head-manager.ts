import { type HeadManager, type ServerHeadOption, resolveServerHead, router } from '@inertiajs/core';

let headManager: HeadManager | null = null;
let removeListeners: Array<() => void> = [];

export function setHeadManager(manager: HeadManager, serverHead?: ServerHeadOption): void {
  removeListeners.forEach((remove) => remove());
  headManager = manager;

  const sync = (event: CustomEvent<{ page: Parameters<typeof resolveServerHead>[0] }>) =>
    manager.updateServerHead(resolveServerHead(event.detail.page, serverHead));
  removeListeners = [router.on('navigate', sync), router.on('clientVisit', sync)];
}

export function getHeadManager(): HeadManager {
  if (!headManager) {
    throw new Error('[inertia-ember] <Head> needs createInertiaApp() to run first.');
  }

  return headManager;
}
