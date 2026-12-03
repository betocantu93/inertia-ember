import { resolveServerHead, router } from '@inertiajs/core';

let headManager = null;
let removeListeners = [];

export function setHeadManager(manager, serverHead) {
  removeListeners.forEach((remove) => remove());
  headManager = manager;

  const sync = (event) => manager.updateServerHead(resolveServerHead(event.detail.page, serverHead));
  removeListeners = [router.on('navigate', sync), router.on('clientVisit', sync)];
}

export function getHeadManager() {
  if (!headManager) {
    throw new Error('[inertia-ember] <Head> needs createInertiaApp() to run first.');
  }

  return headManager;
}
