import Component from '@glimmer/component';
import { isUrlMethodPair, mergeDataIntoQueryString, type Method } from '@inertiajs/core';

import type { ComponentLike, HelperLike } from '@glint/template';

import { element } from '../-private/element.ts';
import inertia, { type LinkOptions } from '../modifiers/inertia.ts';

// The element can be an `<a>`, a `<button>` or any other tag; typed as an anchor so Glint accepts `href` and `type`.
const linkElement = element as unknown as HelperLike<{
  Args: { Positional: [tagName: string] };
  Return: ComponentLike<{ Element: HTMLAnchorElement; Blocks: { default: [] } }>;
}>;

export interface LinkSignature {
  Element: HTMLAnchorElement | HTMLButtonElement | HTMLSpanElement;
  Args: LinkOptions & {
    /** The tag for a GET link (`a`); `button` or any other tag works too. Links with another method are always a `<button>`. */
    as?: string;
  };
  Blocks: { default: [] };
}

/**
 * `<Link @href="/users">Users</Link>` visits a page without a full reload. Every Inertia link option is an
 * argument: `@method`, `@data`, `@replace`, `@preserveScroll`, `@preserveState`, `@only`, `@except`,
 * `@reset` (merge props to replace instead of append), `@prefetch` (true, "hover", "click", "mount" or a list), `@cacheFor`, `@viewTransition`, and the visit
 * callbacks such as `@onSuccess`. A link with a method other than GET renders a `<button>`.
 */
export default class Link extends Component<LinkSignature> {
  get method(): Method {
    const href = this.args.href;
    return (isUrlMethodPair(href) ? href.method : (this.args.method ?? 'get')).toLowerCase() as Method;
  }

  get url(): string {
    const href = this.args.href ?? '';
    return isUrlMethodPair(href) ? href.url : href;
  }

  get tag(): string {
    if (this.method !== 'get') {
      return 'button';
    }

    return (this.args.as ?? 'a').toLowerCase();
  }

  get isAnchor(): boolean {
    return this.tag === 'a';
  }

  get isButton(): boolean {
    return this.tag === 'button';
  }

  /** Any other tag acts as a link for keyboards and screen readers too. */
  get isOther(): boolean {
    return !this.isAnchor && !this.isButton;
  }

  #hrefFor: { inputs: unknown[]; href: string } | undefined;

  /** The URL with a GET link's `@data` in its query string, so the server-rendered `href` has it too. */
  get href(): string {
    const inputs = [this.method, this.url, this.args.data, this.args.queryStringArrayFormat];

    // Kept while its inputs stay the same: in a list, a row that re-renders for another reason (a new object with
    // the same id) would otherwise parse its URL again.
    if (!this.#hrefFor || inputs.some((input, i) => input !== this.#hrefFor!.inputs[i])) {
      const [href] = mergeDataIntoQueryString(
        this.method,
        this.url,
        this.args.data ?? {},
        this.args.queryStringArrayFormat ?? 'brackets',
      );
      this.#hrefFor = { inputs, href };
    }

    return this.#hrefFor.href;
  }

  <template>
    {{! One element whatever the tag, so every tag gets every option. }}
    {{#let (linkElement this.tag) as |Tag|}}
      <Tag
        href={{if this.isAnchor this.href}}
        type={{if this.isButton 'button'}}
        role={{if this.isOther 'link'}}
        tabindex={{if this.isOther '0'}}
        {{inertia
          href=@href
          method=this.method
          data=@data
          replace=@replace
          preserveScroll=@preserveScroll
          preserveState=@preserveState
          preserveUrl=@preserveUrl
          only=@only
          except=@except
          reset=@reset
          headers=@headers
          queryStringArrayFormat=@queryStringArrayFormat
          async=@async
          prefetch=@prefetch
          cacheFor=@cacheFor
          cacheTags=@cacheTags
          viewTransition=@viewTransition
          component=@component
          instant=@instant
          pageProps=@pageProps
          onBefore=@onBefore
          onBeforeUpdate=@onBeforeUpdate
          onStart=@onStart
          onProgress=@onProgress
          onFinish=@onFinish
          onCancel=@onCancel
          onSuccess=@onSuccess
          onError=@onError
          onHttpException=@onHttpException
          onNetworkError=@onNetworkError
          onFlash=@onFlash
          onCancelToken=@onCancelToken
          onPrefetching=@onPrefetching
          onPrefetched=@onPrefetched
        }}
        ...attributes
      >{{yield}}</Tag>
    {{/let}}
  </template>
}
