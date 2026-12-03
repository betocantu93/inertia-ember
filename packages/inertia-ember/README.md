# inertia-ember

An [Inertia.js](https://inertiajs.com) v3 adapter for Ember. Your server keeps its routes and controllers and
answers with a page name and props; Ember renders that page as a component. You don't need ember-cli, an Ember
router, Ember Data or an API.

It runs on Ember 7's `renderComponent`, so all it needs is `ember-source`, `@glimmer/component` and Vite. Pages are
strict-mode `.gjs`/`.gts` files.

## Install

```bash
pnpm add inertia-ember ember-source @glimmer/component @inertiajs/vite
```

```js
// vite.config.js
import inertia from '@inertiajs/vite';
import ember, { framework } from 'inertia-ember/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    ember(), // compiles .gjs/.gts and decorators, resolves @ember/* from ember-source
    inertia({ frameworks: [framework], ssr: false }), // finds ./pages/**/*.gjs for you
  ],
});
```

```js
// app.js
import { createInertiaApp } from 'inertia-ember';
import AppLayout from './layouts/AppLayout.gjs';

createInertiaApp({
  layout: () => AppLayout, // for pages that don't name one
  title: (title) => `${title} · My app`,
  progress: { color: '#e04e39' },
});
```

Without `@inertiajs/vite`, pass `resolve`:

```js
const pages = import.meta.glob('./pages/**/*.gjs');
createInertiaApp({ resolve: (name) => pages[`./pages/${name}.gjs`]() });
```

The server side is any Inertia v3 server: Laravel, Laravel Rust, Rails, Django, and so on. The page has to load
`app.js` and have the usual `<div id="app" data-page="…">` (or the `<script data-page>` that v3 writes).

## Pages and layouts

A page gets its props as `@props`, since Glimmer can't spread arguments:

```gjs
// pages/Users/Show.gjs
import { Link } from 'inertia-ember';

<template>
  <h1>{{@props.user.name}}</h1>
  <Link @href='/users'>Back</Link>
</template>
```

A layout gets `@props` too (the page's props, plus whatever `setLayoutProps` set) and yields the page. Layouts stay
mounted while you move between pages that share them.

```gjs
// The page picks its layout, or a list of nested ones:
export const layout = AdminLayout;
export const layout = [AppLayout, AdminLayout];
export const layout = (props) => (props.user.admin ? AdminLayout : AppLayout);
```

`page` (or `usePage()`) is the current page, and it's tracked: `page.props.auth.user`, `page.url`, `page.flash`.

## Links

```gjs
<Link @href="/posts" @prefetch={{true}}>Posts</Link>
<Link @href="/posts/1" @method="delete" @onBefore={{this.confirm}}>Delete</Link>
<Link @href="/posts" @only={{array "posts"}} @preserveState={{true}} @reset={{array "posts"}}>Refresh</Link>
```

Every option from the other adapters is an argument: `@method`, `@data`, `@replace`, `@preserveScroll`,
`@preserveState`, `@preserveUrl`, `@only`, `@except`, `@reset`, `@headers`, `@prefetch` (`true`, `"hover"`,
`"click"`, `"mount"` or a list), `@cacheFor`, `@cacheTags`, `@viewTransition`, `@async`, plus the visit callbacks
(`@onStart`, `@onSuccess`, …). A link that isn't GET renders a `<button>`. While a visit is in flight the element
has `data-loading`.

To turn your own element into a link, use the `{{inertia}}` modifier, which takes the same options:
`<a href="/posts" {{inertia prefetch="mount"}}>`.

## Forms

`useForm` gives you tracked fields, errors and state. `{{bind}}` connects an input to a field: text, number,
checkbox (a boolean, or an array when there's a `value`), radio, select, multi-select and file.

```gjs
import Component from '@glimmer/component';
import { on } from '@ember/modifier';
import { bind, useForm } from 'inertia-ember';

export default class Edit extends Component {
  form = useForm(`Posts/Edit:${this.args.props.post.id}`, { title: this.args.props.post.title });

  save = (event) => {
    event.preventDefault();
    this.form.put(`/posts/${this.args.props.post.id}`, { preserveScroll: true });
  };

  <template>
    <form {{on 'submit' this.save}}>
      <input {{bind this.form 'title'}} />
      {{#if this.form.errors.title}}<p>{{this.form.errors.title}}</p>{{/if}}
      <button disabled={{this.form.processing}}>Save</button>
      {{if this.form.isDirty 'Unsaved changes'}}
    </form>
  </template>
}
```

Passing a key first remembers the form in history, so it survives the back button. The form also has `data()`,
`set(path, value)`, `transform`, `defaults`, `reset`, `setError`, `clearErrors`, `resetAndClearErrors`,
`dontRemember`, `optimistic`, `submit`, `get/post/put/patch/delete` and `cancel`.

`<Form>` keeps no state of its own. It reads the fields from the DOM by `name`:

```gjs
<Form @action="/posts" @method="post" @resetOnSuccess={{true}} as |form|>
  <input name="title" />
  {{#if form.errors.title}}<p>{{form.errors.title}}</p>{{/if}}
  <button disabled={{form.processing}}>Publish</button>
</Form>
```

It yields `errors`, `hasErrors`, `processing`, `progress`, `wasSuccessful`, `recentlySuccessful`, `isDirty`, `submit`,
`reset`, `defaults`, `clearErrors`, `resetAndClearErrors`, `setError`, `cancel`, `getData` and `getFormData`. It also
takes `@transform`, `@errorBag`, `@resetOnError`, `@setDefaultsOnSuccess`, `@disableWhileProcessing`,
`@cancelOnUnmount`, `@invalidateCacheTags` and `@optimistic`.

## Props that arrive later

```gjs
<Deferred @data="permissions">
  <:default as |state|>…{{if state.reloading "Refreshing"}}</:default>
  <:fallback>Loading…</:fallback>
</Deferred>

<WhenVisible @data="comments" @buffer={{200}}>
  <:default>…</:default>
  <:fallback>Loading comments…</:fallback>
</WhenVisible>

<InfiniteScroll @data="posts" class="grid gap-4">
  {{#each @props.posts.data key="id" as |post|}}…{{/each}}
</InfiniteScroll>
```

`<InfiniteScroll>` takes `@buffer`, `@manual`, `@manualAfter`, `@reverse`, `@autoScroll`, `@onlyNext`,
`@onlyPrevious`, `@preserveUrl` and `@itemsElement`. It has `<:previous>`, `<:next>` and `<:loading>` blocks, which
yield `loading`, `fetch`, `hasMore`, `autoMode` and `manualMode`. `...attributes` goes on the element that wraps the
items.

## Head

```gjs
<Head @title="{{@props.post.title}}">
  <meta name="description" content={{@props.post.excerpt}} head-key="description" />
</Head>
```

## Hooks

Ember doesn't have React-style hooks, so each of these takes the component that owns it and cleans up when that
component is destroyed:

| Hook                                          | What it does                                                                                                      |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `usePoll(this, 2000, { only: ['stats'] })`    | Reloads on an interval. Returns `{ polling, start(), stop() }`. Pass `{ autoStart: false }` to start it yourself. |
| `usePrefetch(this)`                           | `{ isPrefetched, isPrefetching, lastUpdatedAt, flush() }` for the current page.                                   |
| `useRemember({ view: 'grid' }, 'Posts/view')` | A tracked object that survives back and forward. It doesn't need an owner.                                        |
| `useProp(this, 'stats')`                      | `{ value, loading, loaded }` for a single prop.                                                                   |

`setLayoutProps({ title })` and `setLayoutProps('sidebar', { open })` hand props to layouts from inside a page.
`router`, `http`, `progress` and `config` are re-exported from `@inertiajs/core`.

## Ember owner and services

Pages are rendered with no owner unless you pass one: `createInertiaApp({ owner })`. Pass an owner to use
`@service` or other injections.

## Not supported yet

- SSR
- Live props over websockets (`configureLive` is set up but hasn't been tried), `useHttp`, Precognition and
  `<WhenMounted>`
- `@as` on `<InfiniteScroll>` and `<WhenVisible>`: they always render a `div`

The types in `types/` are hand-written, and component signatures follow Glint's format.
