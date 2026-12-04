import { capabilities, setComponentManager } from '@ember/component';
import { type SafeString, trustHTML } from '@ember/template';
import { isUrlMethodPair, type Method } from '@inertiajs/core';

import type { ComponentLike, HelperLike } from '@glint/template';
import type { Context, TemplateContext } from '@glint/template/-private/integration';

import { element } from '../-private/element.ts';
import { isServerRendering } from '../-private/environment.ts';
import { mergeDataIntoQueryString } from '../-private/url.ts';
import {
  anchorLinkModifier,
  ensureDocumentDelegatedClick,
  type LinkOptions,
  linkModifier,
} from '../modifiers/inertia.ts';

// The element can be an `<a>`, a `<button>` or any other tag; typed as an anchor so Glint accepts `href` and `type`.
const linkElement = element as unknown as HelperLike<{
  Args: { Positional: [tagName: string] };
  Return: ComponentLike<{ Element: HTMLAnchorElement; Blocks: { default: [] } }>;
}>;

// Relative paths from root (excluding protocol-relative `//`), http(s) URLs, and query/hash-only references:
// provably safe schemes, so wrapping with `trustHTML` avoids Glimmer's `SafeDynamicAttribute` running `new URL()`
// (which throws a `TypeError` on every relative path) while leaving `javascript:`, `data:`, etc. to Glimmer's sanitizer.
const SAFE_HREF = /^(?:\/(?!\/)|https?:\/\/|[?#])/i;
const EMPTY_DATA = {};

export interface LinkSignature {
  Element: HTMLAnchorElement | HTMLButtonElement | HTMLSpanElement;
  Args: LinkOptions & {
    /** The tag for a GET link (`a`); `button` or any other tag works too. Links with another method are always a `<button>`. */
    as?: string;
  };
  Blocks: { default: [] };
}

class LinkComponent {
  declare [Context]: TemplateContext<this, LinkSignature['Args'], LinkSignature['Blocks'], LinkSignature['Element']>;

  readonly args: Readonly<LinkSignature['Args']>;
  readonly #onlyHref: boolean;
  readonly #isServer: boolean;

  constructor(args: Readonly<LinkSignature['Args']>) {
    this.args = args;
    const server = isServerRendering();
    this.#isServer = server;

    // Glimmer's named-args set is fixed for the lifetime of a component invocation: check once whether the caller
    // passed only `@href` so plain links avoid reading unused args and skip attaching a per-link modifier.
    if (server) {
      // On the server only `@as`, `@method`, and `@data` affect the rendered HTML; `in` avoids Proxy `ownKeys` and
      // `getOwnPropertyDescriptor` allocations completely.
      this.#onlyHref = !('as' in args || 'method' in args || 'data' in args);
    } else {
      // `Reflect.ownKeys` skips the per-key `getOwnPropertyDescriptor` allocation that `for..in` triggers on
      // Glimmer's `NamedArgsProxy`.
      const keys = Reflect.ownKeys(args);
      this.#onlyHref = keys.length === 0 || (keys.length === 1 && keys[0] === 'href');
    }
  }

  get method(): Method {
    const href = this.args.href;

    if (typeof href === 'string' || href === undefined) {
      if (this.#onlyHref) {
        return 'get';
      }

      const method = this.args.method;
      return method === undefined || method === 'get' ? 'get' : (method.toLowerCase() as Method);
    }

    return (isUrlMethodPair(href) ? href.method : (this.args.method ?? 'get')).toLowerCase() as Method;
  }

  get url(): string {
    const href = this.args.href;

    if (typeof href === 'string') {
      return href;
    }

    return href !== undefined && isUrlMethodPair(href) ? href.url : '';
  }

  get tag(): string {
    if (this.method !== 'get') {
      return 'button';
    }

    const as = this.args.as;
    return as === undefined || as === 'a' ? 'a' : as.toLowerCase();
  }

  get isPlainBrowserAnchor(): boolean {
    if (!this.#onlyHref || this.#isServer) {
      return false;
    }

    const href = this.args.href;

    if (typeof href === 'string' || href === undefined) {
      ensureDocumentDelegatedClick();
      return true;
    }

    return false;
  }

  get isAnchor(): boolean {
    if (this.#onlyHref) {
      const href = this.args.href;
      return (
        typeof href === 'string' || href === undefined || (isUrlMethodPair(href) && href.method.toLowerCase() === 'get')
      );
    }

    const as = this.args.as;

    if (as !== undefined && as !== 'a' && as.toLowerCase() !== 'a') {
      return false;
    }

    return this.method === 'get';
  }

  get isButton(): boolean {
    return this.tag === 'button';
  }

  /** Any other tag acts as a link for keyboards and screen readers too. */
  get isOther(): boolean {
    return !this.isAnchor && !this.isButton;
  }

  #hrefMethod: Method | undefined;
  #hrefUrl: string | undefined;
  #hrefData: unknown;
  #hrefFormat: LinkOptions['queryStringArrayFormat'];
  #href: string | SafeString = '';

  /** The URL with a GET link's `@data` in its query string, so the server-rendered `href` has it too. */
  get href(): string | SafeString {
    if (this.#onlyHref) {
      const raw = this.args.href;
      const url = typeof raw === 'string' ? raw : raw !== undefined && isUrlMethodPair(raw) ? raw.url : '';

      if (url !== this.#hrefUrl) {
        this.#hrefUrl = url;
        this.#href = url === '' || SAFE_HREF.test(url) ? trustHTML(url) : url;
      }

      return this.#href;
    }

    const method = this.method;
    const url = this.url;
    const data = this.args.data;
    const format = this.args.queryStringArrayFormat;

    // Kept while its inputs stay the same: in a list, a row that re-renders for another reason (a new object with
    // the same id) would otherwise parse its URL again and allocate a new SafeString.
    if (
      method !== this.#hrefMethod ||
      url !== this.#hrefUrl ||
      data !== this.#hrefData ||
      format !== this.#hrefFormat
    ) {
      const href =
        data === undefined ? url : mergeDataIntoQueryString(method, url, data ?? EMPTY_DATA, format ?? 'brackets')[0];
      this.#hrefMethod = method;
      this.#hrefUrl = url;
      this.#hrefData = data;
      this.#hrefFormat = format;
      this.#href = href === '' || SAFE_HREF.test(href) ? trustHTML(href) : href;
    }

    return this.#href;
  }

  <template>
    {{~! Plain GET links with only @href skip per-link modifiers in the browser and delegate via `data-inertia-link`;
        on the server (where modifiers do not run) they emit a clean <a> without extra attributes. The "~" keep this
        template's line breaks out of the page: two text nodes per link otherwise. ~}}
    {{~#if this.isPlainBrowserAnchor~}}
      <a href={{this.href}} data-inertia-link ...attributes>{{yield}}</a>
    {{~else if this.isAnchor~}}
      <a href={{this.href}} {{anchorLinkModifier this @prefetch}} ...attributes>{{yield}}</a>
    {{~else~}}
      {{~#let (linkElement this.tag) as |Tag|~}}
        <Tag
          type={{if this.isButton 'button'}}
          role={{if this.isOther 'link'}}
          tabindex={{if this.isOther '0'}}
          {{linkModifier this.args}}
          ...attributes
        >{{yield}}</Tag>
      {{~/let~}}
    {{~/if~}}
  </template>
}

const linkComponentManager = {
  capabilities: /*#__PURE__*/ capabilities('3.13', {
    destructor: false,
    updateHook: false,
    asyncLifecycleCallbacks: false,
  }),

  createComponent(
    ComponentClass: typeof LinkComponent,
    args: { named: Readonly<LinkSignature['Args']> },
  ): LinkComponent {
    return new ComponentClass(args.named);
  },

  getContext(instance: LinkComponent): LinkComponent {
    return instance;
  },
};

/**
 * `<Link @href="/users">Users</Link>` visits a page without a full reload. Every Inertia link option is an
 * argument: `@method`, `@data`, `@replace`, `@preserveScroll`, `@preserveState`, `@only`, `@except`,
 * `@reset` (merge props to replace instead of append), `@prefetch` (true, "hover", "click", "mount" or a list), `@cacheFor`, `@viewTransition`, and the visit
 * callbacks such as `@onSuccess`. A link with a method other than GET renders a `<button>`.
 */
const Link = /*#__PURE__*/ setComponentManager(
  () => linkComponentManager as never,
  LinkComponent,
) as unknown as ComponentLike<LinkSignature>;

export default Link;
