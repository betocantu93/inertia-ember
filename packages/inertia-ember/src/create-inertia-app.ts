import { renderComponent } from '@ember/renderer';
import {
  type HeadManagerTitleCallback,
  type HttpClient,
  type HttpClientOptions,
  type InertiaAppSSRResponse,
  type LiveOption,
  type Page,
  type ProgressOptions,
  type ServerHeadOption,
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

import type { Builder, Rendered, renderWith as renderWithFn } from './-private/renderer.ts';
import App, { type DefaultLayout, type InertiaAppSignature, type ResolvedPage } from './components/app.gts';
import { config } from './config.ts';
import { setHeadManager } from './head-manager.ts';
import { page as currentPage } from './page.ts';
import type { renderToString } from './server.ts';

/** An owner for `@service`, such as one `createOwner` builds. */
export type AppOwner = object & { destroy?(): unknown };

export interface HydrationModule {
  builder: Builder;
  renderWith: typeof renderWithFn;
  matches?: (comment: Comment) => boolean;
}

/** A lazy hydration strategy, such as `fastHydration()` from `inertia-ember/experimental`. */
export interface HydrationStrategy {
  matches(comment: Comment): boolean;
  load(): Promise<HydrationModule>;
}

export interface ExperimentalOptions {
  /**
   * Experimental fast hydration builder (`fastHydration()` from `inertia-ember/experimental`).
   * Omit to use Glimmer's standard `rehydrationBuilder` from `@glimmer/runtime`.
   */
  hydration?: HydrationStrategy;
  /**
   * Experimental direct-to-string SSR renderer (`fastSsr()` from `inertia-ember/experimental/server`).
   * Omit to use Glimmer's standard `serializeBuilder` from `@glimmer/node`.
   */
  ssr?: typeof renderToString;
}

export interface CreateInertiaAppOptions {
  /** The root element's id (`app`). */
  id?: string;
  /** Loads a page. `@inertiajs/vite` with `framework` from `inertia-ember/vite` writes it from `./pages`. */
  resolve?: (name: string, page: Page) => ResolvedPage | Promise<ResolvedPage>;
  /** The default layout, or layouts, for pages that set none. */
  layout?: DefaultLayout;
  /** Formats every page title. */
  title?: HeadManagerTitleCallback;
  /** NProgress-style bar options, or `false` to turn it off. */
  progress?: ProgressOptions | false;
  /** Inertia config defaults (form, prefetch, visit options). */
  defaults?: Parameters<typeof config.replace>[0];
  /** The initial page, when it is not in the DOM. */
  page?: Page;
  /**
   * An owner for services and `@service` injections, such as
   * `() => createOwner(import.meta.glob('./services/*.ts', { eager: true }))`. On the server a function is called
   * for every page, so no state leaks from one visitor to the next.
   */
  owner?: AppOwner | (() => AppOwner | Promise<AppOwner>);
  /** Keep the head tags the server sent (`<title>` from Laravel's `head::merge`). */
  serverHead?: ServerHeadOption;
  nonce?: string;
  /** A replacement HTTP client for Inertia's requests, or options for the default one. */
  http?: HttpClient | HttpClientOptions;
  /** Live props transport, such as `echo(instance)` from `inertia-ember/echo`. */
  live?: LiveOption;
  /** Development-only integrations. Defaults to `import.meta.env.DEV`. */
  dev?: boolean;
  /** Opt-in experimental features (tree-shaken out when omitted). */
  experimental?: ExperimentalOptions;
}

/** What `createInertiaApp` resolves to on the server: renders one page, given `renderToString`. */
export type PageRenderer = (page: Page, render: typeof renderToString) => Promise<InertiaAppSSRResponse>;

type AppArgs = InertiaAppSignature['Args'];

function firstLeadingComment(element: HTMLElement): Comment | null {
  for (let node = element.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === Node.COMMENT_NODE) {
      return node as Comment;
    }

    if (node.nodeType !== Node.TEXT_NODE || node.nodeValue?.trim() !== '') {
      return null;
    }
  }

  return null;
}

// Default hydration uses Glimmer's standard `rehydrationBuilder` from `@glimmer/runtime`, lazily loaded only when
// server-rendered markup is present so client-only apps do not download hydration code at all.
const defaultHydration: HydrationStrategy = {
  matches: (comment) => comment.nodeValue === '%+b:0%',
  load: async () => {
    const [{ isSerializationFirstNode, rehydrationBuilder }, { renderWith }] = await Promise.all([
      import('@glimmer/runtime'),
      import('./-private/renderer.ts'),
    ]);

    return {
      matches: (comment) => isSerializationFirstNode(comment as never),
      builder: rehydrationBuilder,
      renderWith,
    };
  },
};

// Server-rendered by inertia-ember/server: attach to that markup instead of building it again. Where the browser
// renders something else (such as <WhenMounted>), the builder replaces just that part.
function hydrate(
  element: HTMLElement,
  comment: Comment | null,
  hydration: HydrationModule | null,
  owner: AppOwner | undefined,
  args: AppArgs,
): Rendered | null {
  if (!comment || !hydration || (hydration.matches && !hydration.matches(comment))) {
    return null;
  }

  element.removeAttribute('data-server-rendered');

  try {
    return hydration.renderWith(hydration.builder, App, {
      into: element,
      owner,
      args: args as unknown as Record<string, unknown>,
      document,
      env: { isInteractive: true, hasDOM: true },
    });
  } catch (error) {
    // Rehydration goes through private Ember API; if a release changes it, render from scratch instead.
    console.warn('[inertia-ember] Could not attach to the server-rendered page, rendering it again.', error);
    return null;
  }
}

function render(element: HTMLElement, owner: AppOwner | undefined, args: AppArgs): Rendered {
  element.replaceChildren();
  element.removeAttribute('data-server-rendered');

  return renderComponent(App, { into: element, owner: owner as never, args });
}

/**
 * Boot an Inertia app with Ember components as pages. In the browser it renders (or hydrates) the app.
 *
 * On the server (no `window`) and without a `page`, it returns `render(page, renderToString)` for
 * `inertia-ember/server`; `@inertiajs/vite` writes that wrapper around your `ssr.ts` for you.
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
  experimental,
  dev = Boolean((import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV),
}: CreateInertiaAppOptions = {}): Promise<Rendered | PageRenderer> {
  if (!resolve) {
    throw new Error(
      '[inertia-ember] createInertiaApp() needs `resolve`. Add `framework` from "inertia-ember/vite" to the `frameworks` option of @inertiajs/vite, or pass `resolve: (name) => import.meta.glob("./pages/**/*.gts")[`./pages/${name}.gts`]()`.',
    );
  }

  config.replace(defaults);

  const resolveComponent = (name: string, page?: Page) => Promise.resolve(resolve(name, page as Page));

  if (typeof window === 'undefined') {
    if (page) {
      throw new Error('[inertia-ember] On the server, call the function createInertiaApp() returns with each page.');
    }

    const customSsr = experimental?.ssr;

    return async (page, renderToString) => {
      const initialComponent = await resolveComponent(page.component, page);
      const pageOwner = typeof owner === 'function' ? await owner() : owner;
      let head: string[] = [];
      const headManager = createHeadManager(
        true,
        (value) => (title ? title(value, page) : value),
        (elements) => (head = elements),
        resolveServerHead(page, serverHead),
      );

      const renderHtml = customSsr ?? renderToString;
      let rendered: ReturnType<typeof renderToString>;

      try {
        rendered = renderHtml(App, {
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

  const initialPage = page || getInitialPageFromDOM<Page>(id);

  if (!initialPage) {
    throw new Error(`[inertia-ember] No page data for the element with id "${id}".`);
  }

  const element = document.getElementById(id);

  if (!element) {
    throw new Error(`[inertia-ember] No element with id "${id}" to render the app into.`);
  }

  const strategy = experimental?.hydration ?? defaultHydration;
  const leading = element.hasAttribute('data-server-rendered') ? firstLeadingComment(element) : null;
  const comment = leading && strategy.matches(leading) ? leading : null;

  const [initialComponent, appOwner, hydration] = await Promise.all([
    resolveComponent(initialPage.component, initialPage),
    typeof owner === 'function' ? owner() : owner,
    comment ? strategy.load().catch(() => null) : null,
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

  const args: AppArgs = { initialPage, initialComponent, resolveComponent, defaultLayout: layout };
  const result = hydrate(element, comment, hydration, appOwner, args) ?? render(element, appOwner, args);

  if (progress) {
    setupProgress(progress);
  }

  return result;
}
