import { capabilities, setComponentManager } from '@ember/component';
import { type SafeString, trustHTML } from '@ember/template';
import { isUrlMethodPair, type Method } from '@inertiajs/core';

import type { ComponentLike, HelperLike } from '@glint/template';
import type { Context, TemplateContext } from '@glint/template/-private/integration';

import { element } from '../-private/element.ts';
import { mergeDataIntoQueryString } from '../-private/url.ts';
import { anchorLinkModifier, type LinkOptions, linkModifier } from '../modifiers/inertia.ts';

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

  constructor(args: Readonly<LinkSignature['Args']>) {
    this.args = args;
  }

  get method(): Method {
    const href = this.args.href;

    if (typeof href === 'string' || href === undefined) {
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

  get isAnchor(): boolean {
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
      const [href] = mergeDataIntoQueryString(method, url, data ?? EMPTY_DATA, format ?? 'brackets');
      this.#hrefMethod = method;
      this.#hrefUrl = url;
      this.#hrefData = data;
      this.#hrefFormat = format;
      this.#href = href === '' || SAFE_HREF.test(href) ? trustHTML(href) : href;
    }

    return this.#href;
  }

  <template>
    {{~! A plain link, the usual case, is a static <a> with a delegated click modifier; any other tag goes through
        one dynamic element. The "~" keep this template's line breaks out of the page: two text nodes per link otherwise. ~}}
    {{~#if this.isAnchor~}}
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
