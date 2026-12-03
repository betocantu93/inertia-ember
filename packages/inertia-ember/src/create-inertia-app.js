import { renderComponent } from '@ember/renderer';
import {
  configureLive,
  createHeadManager,
  exposeInterceptors,
  getInitialPageFromDOM,
  http as httpModule,
  resolveServerHead,
  router,
  setupProgress,
} from '@inertiajs/core';

import App from './components/app.gjs';
import { config } from './config.js';
import { setHeadManager } from './head-manager.js';
import { page as currentPage } from './page.js';

/**
 * Boot an Inertia app with Ember components as pages.
 *
 * @param {object} options
 * @param {string} [options.id] The root element's id (`app`).
 * @param {(name: string, page: object) => unknown} [options.resolve] Loads a page. `@inertiajs/vite` with
 *   `framework` from `inertia-ember/vite` writes it for you from `./pages/**\/*.gjs`.
 * @param {(name: string, page: object) => unknown} [options.layout] The default layout for pages that set none.
 * @param {(title: string, page: object) => string} [options.title] Formats every page title.
 * @param {object|false} [options.progress] NProgress-style bar options, or `false` to turn it off.
 * @param {object} [options.defaults] Inertia config defaults (form, prefetch, visit options).
 * @param {object} [options.page] The initial page, when it is not in the DOM.
 * @param {object} [options.owner] An owner for services and injections in your components.
 */
export default async function createInertiaApp({
  id = 'app',
  resolve,
  page,
  layout,
  title,
  progress = {},
  defaults = {},
  nonce,
  http,
  live,
  serverHead,
  owner,
  dev = Boolean(import.meta.env?.DEV),
} = {}) {
  if (typeof window === 'undefined') {
    throw new Error('[inertia-ember] Server-side rendering is not supported yet.');
  }

  if (!resolve) {
    throw new Error(
      '[inertia-ember] createInertiaApp() needs `resolve`. Add `framework` from "inertia-ember/vite" to the `frameworks` option of @inertiajs/vite, or pass `resolve: (name) => import.meta.glob("./pages/**/*.gjs")[`./pages/${name}.gjs`]()`.',
    );
  }

  config.replace(defaults);

  if (nonce) {
    config.set('nonce', nonce);
  }

  if (http) {
    httpModule.setClient(http);
  }

  if (live) {
    configureLive(live);
  }

  if (dev) {
    exposeInterceptors();
  }

  const resolveComponent = (name, page) => Promise.resolve(resolve(name, page));
  const initialPage = page || getInitialPageFromDOM(id);

  const [initialComponent] = await Promise.all([
    resolveComponent(initialPage.component, initialPage),
    router.decryptHistory().catch(() => {}),
  ]);

  setHeadManager(
    createHeadManager(
      false,
      (value) => (title ? title(value, currentPage) : value),
      () => {},
      resolveServerHead(initialPage, serverHead),
    ),
    serverHead,
  );

  const element = document.getElementById(id);

  if (!element) {
    throw new Error(`[inertia-ember] No element with id "${id}" to render the app into.`);
  }

  // The server may render the page's data in the root element. Nothing in it is markup Ember owns.
  element.replaceChildren();

  const result = renderComponent(App, {
    into: element,
    owner,
    args: {
      initialPage,
      initialComponent,
      resolveComponent,
      defaultLayout: layout,
    },
  });

  if (progress) {
    setupProgress(progress);
  }

  return result;
}
