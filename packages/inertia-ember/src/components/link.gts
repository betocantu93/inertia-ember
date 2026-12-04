import Component from '@glimmer/component';
import { isUrlMethodPair, type Method } from '@inertiajs/core';

import type { ComponentLike, HelperLike } from '@glint/template';

import { element } from '../-private/element.ts';
import { mergeDataIntoQueryString } from '../-private/url.ts';
import { type LinkOptions, linkModifier } from '../modifiers/inertia.ts';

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
    {{~! A plain link, the usual case, is a static <a>; any other tag goes through one dynamic element. The modifier
        reads the options from the arguments this link was given, so a link with one argument passes one.
        The "~" keep this template's line breaks out of the page: two text nodes per link otherwise. ~}}
    {{~#if this.isAnchor~}}
      <a href={{this.href}} {{linkModifier this.args}} ...attributes>{{yield}}</a>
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
