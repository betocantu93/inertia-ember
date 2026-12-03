import { renderComponent } from '@ember/renderer';
import { isSerializationFirstNode, rehydrationBuilder } from '@glimmer/runtime';
import {
  buildSSRBody,
  configureLive,
  createHeadManager,
  exposeInterceptors,
  getInitialPageFromDOM,
  http as httpModule,
  resolveServerHead,
  router,
  setupProgress,
} from '@inertiajs/core';

import { renderWith } from './-private/renderer.js';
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
 * @param {object|(() => object|Promise<object>)} [options.owner] An owner for services and injections in your
 *   components, such as `() => createOwner(import.meta.glob('./services/*.js', { eager: true }))`. On the
 *   server a function is called for every page, so no state leaks from one visitor to the next.
 *
 * On the server (no `window`) and without a `page`, it returns `render(page, renderToString)` for
 * `inertia-ember/server`; `@inertiajs/vite` writes that wrapper around your `ssr.js` for you.
 */
// Server-rendered by inertia-ember/server: attach to that markup instead of building it again. Where the browser
// renders something else (such as <WhenMounted>), Glimmer replaces just that part.
function hydrate(element, owner, args) {
  if (!element.hasAttribute('data-server-rendered') || !hasRehydrationMarkers(element)) {
    return null;
  }

  element.removeAttribute('data-server-rendered');

  try {
    return renderWith(rehydrationBuilder, App, {
      into: element,
      owner,
      args,
      document,
      env: { isInteractive: true, hasDOM: true },
    });
  } catch (error) {
    // Rehydration goes through private Ember API; if a release changes it, render from scratch instead.
    console.warn('[inertia-ember] Could not attach to the server-rendered page, rendering it again.', error);
    return null;
  }
}

function render(element, owner, args) {
  element.replaceChildren();
  element.removeAttribute('data-server-rendered');

  return renderComponent(App, { into: element, owner, args });
}

function hasRehydrationMarkers(element) {
  for (let node = element.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === Node.COMMENT_NODE) {
      return isSerializationFirstNode(node);
    }

    if (node.nodeType !== Node.TEXT_NODE || node.nodeValue.trim() !== '') {
      return false;
    }
  }

  return false;
}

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
  if (!resolve) {
    throw new Error(
      '[inertia-ember] createInertiaApp() needs `resolve`. Add `framework` from "inertia-ember/vite" to the `frameworks` option of @inertiajs/vite, or pass `resolve: (name) => import.meta.glob("./pages/**/*.gjs")[`./pages/${name}.gjs`]()`.',
    );
  }

  config.replace(defaults);

  const resolveComponent = (name, page) => Promise.resolve(resolve(name, page));

  if (typeof window === 'undefined') {
    if (page) {
      throw new Error('[inertia-ember] On the server, call the function createInertiaApp() returns with each page.');
    }

    return async (page, renderToString) => {
      const initialComponent = await resolveComponent(page.component, page);
      const pageOwner = typeof owner === 'function' ? await owner() : owner;
      let head = [];
      const headManager = createHeadManager(
        true,
        (value) => (title ? title(value, page) : value),
        (elements) => (head = elements),
        resolveServerHead(page, serverHead),
      );

      let rendered;

      try {
        rendered = renderToString(App, {
          owner: pageOwner,
          args: { initialPage: page, initialComponent, resolveComponent, defaultLayout: layout },
        });
      } finally {
        if (pageOwner !== owner) {
          pageOwner?.destroy?.();
        }
      }

      const { body, heads } = rendered;

      heads.forEach((tags) => headManager.createProvider().update(tags));

      return { head, body: buildSSRBody(id, page, body) };
    };
  }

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

  const initialPage = page || getInitialPageFromDOM(id);

  const [initialComponent, appOwner] = await Promise.all([
    resolveComponent(initialPage.component, initialPage),
    typeof owner === 'function' ? owner() : owner,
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

  const args = { initialPage, initialComponent, resolveComponent, defaultLayout: layout };
  const result = hydrate(element, appOwner, args) ?? render(element, appOwner, args);

  if (progress) {
    setupProgress(progress);
  }

  return result;
}
