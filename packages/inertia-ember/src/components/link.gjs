import Component from '@glimmer/component';
import { isUrlMethodPair } from '@inertiajs/core';

import inertia from '../modifiers/inertia.js';

/**
 * `<Link @href="/users">Users</Link>` visits a page without a full reload. Every Inertia link option is an
 * argument: `@method`, `@data`, `@replace`, `@preserveScroll`, `@preserveState`, `@only`, `@except`,
 * `@reset` (merge props to replace instead of append), `@prefetch` (true, "hover", "click", "mount" or a list), `@cacheFor`, `@viewTransition`, and the visit
 * callbacks such as `@onSuccess`. A link with a method other than GET renders a `<button>`.
 */
export default class Link extends Component {
  get method() {
    const href = this.args.href;
    return (isUrlMethodPair(href) ? href.method : (this.args.method ?? 'get')).toLowerCase();
  }

  get url() {
    const href = this.args.href ?? '';
    return isUrlMethodPair(href) ? href.url : href;
  }

  get tag() {
    if (this.method !== 'get') {
      return 'button';
    }

    return (this.args.as ?? 'a').toLowerCase();
  }

  get isAnchor() {
    return this.tag === 'a';
  }

  get isButton() {
    return this.tag === 'button';
  }

  <template>
    {{#if this.isAnchor}}
      <a
        href={{this.url}}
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
      >{{yield}}</a>
    {{else if this.isButton}}
      <button
        type='button'
        {{inertia
          href=this.url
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
      >{{yield}}</button>
    {{else}}
      <span
        role='link'
        tabindex='0'
        {{inertia
          href=this.url
          method=this.method
          data=@data
          replace=@replace
          preserveScroll=@preserveScroll
          preserveState=@preserveState
          only=@only
          except=@except
          reset=@reset
          prefetch=@prefetch
          cacheFor=@cacheFor
          onSuccess=@onSuccess
          onFinish=@onFinish
        }}
        ...attributes
      >{{yield}}</span>
    {{/if}}
  </template>
}
