# inertia-ember

An [Inertia.js](https://inertiajs.com) v3 adapter for Ember. Your server keeps its routes and controllers and
answers with a page name and props; Ember renders that page as a component. You don't need ember-cli, an Ember
router, Ember Data or an API.

It runs on Ember 7's `renderComponent`, so all it needs is `ember-source`, `@glimmer/component` and Vite. Pages are
strict-mode `.gts` (or `.gjs`) files. The package is written in TypeScript and ships its types, checked in templates
by [Glint](https://typed-ember.gitbook.io/glint).

## Install

```bash
pnpm add inertia-ember@beta ember-source @glimmer/component @inertiajs/vite
```

```js
// vite.config.ts
import inertia from '@inertiajs/vite';
import ember, { framework } from 'inertia-ember/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    ember(), // compiles .gjs/.gts and decorators, resolves @ember/* from ember-source
    inertia({ frameworks: [framework] }), // finds ./pages/**/*.gts for you, and wires up ssr.ts (see SSR)
  ],
});
```

```ts
// app.ts
import { createInertiaApp } from 'inertia-ember';
import AppLayout from './layouts/AppLayout.gts';

createInertiaApp({
  layout: () => AppLayout, // for pages that don't name one
  title: (title) => `${title} · My app`,
  progress: { color: '#e04e39' },
});
```

Without `@inertiajs/vite`, pass `resolve`:

```js
const pages = import.meta.glob('./pages/**/*.gts');
createInertiaApp({ resolve: (name) => pages[`./pages/${name}.gts`]!() });
```

The server side is any Inertia v3 server: Laravel, Laravel Rust, Rails, Django, and so on. The page has to load
`app.ts` and have the `<script data-page="app" type="application/json">` that v3 writes with the first page (an older
`<div id="app" data-page="…">` isn't read).

## Pages and layouts

A page gets its props as `@props`, since Glimmer can't spread arguments:

```gts
// pages/Users/Show.gts
import type { TOC } from '@ember/component/template-only';
import { Link, type PageSignature } from 'inertia-ember';

export default <template>
  <h1>{{@props.user.name}}</h1>
  <Link @href='/users'>Back</Link>
</template> satisfies TOC<PageSignature<{ user: User }>>;
```

A layout gets `@props` too (the page's props, plus whatever `setLayoutProps` set) and yields the page. Layouts stay
mounted while you move between pages that share them.

```gts
// The page picks its layout, or a list of nested ones:
export const layout = AdminLayout;
export const layout = [AppLayout, AdminLayout];
export const layout = (props) => (props.user.admin ? AdminLayout : AppLayout);
```

`page` (or `usePage()`) is the current page, and it's tracked: `page.props.auth.user`, `page.url`, `page.flash`.

## Types

The same `InertiaConfig` the React, Vue and Svelte adapters read types the shared props, the flash data and the error
values everywhere: `@props`, `page`, `usePage()`, `useForm` and `<Form>`.

```ts
// resources/js/types.ts
declare module '@inertiajs/core' {
  export interface InertiaConfig {
    sharedPageProps: { auth: { user: User | null } };
    flashDataType: { toast?: string };
    errorValueType: string;
  }
}
```

`PageSignature<Props>` gives a page its `@props` (yours, the shared ones and `errors`), and Glint checks the template
against it: `{{@props.idea.titel}}` is an error. `LayoutSignature` does the same for layouts.

```gts
interface Props {
  idea: Idea;
  similar?: Idea[]; // deferred
}

export default class Show extends Component<PageSignature<Props>> {
  form = useForm({ title: this.args.props.idea.title }); // form.title: string, form.errors.title

  <template>…</template>
}
```

`useForm<T>` and `useHttp<T, Response>` are generic over their fields (dot paths included: `form.set('address.city',
…)`), and `createForm<T>()` gives a `<Form>` whose block knows its field names. Every component and modifier exports
its Glint signature (`LinkSignature`, `FormSignature`, `BindSignature`, …), and `head-key` is a known attribute.
You need `@glint/ember-tsc` to check templates; `ember-tsc --noEmit` replaces `tsc`.

## Links

```gts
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
checkbox (a boolean, or a list of values when the field holds an array), radio, select, multi-select and file.

```gts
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

### Precognition

Pass a method and URL first and the form validates against the server's rules before it's sent (the server needs
Precognition middleware on that route):

```gts
form = useForm('put', `/posts/${this.args.props.post.id}`, { title: '' }).setValidationTimeout(300);

<template>
  <input {{bind this.form 'title' validate=true}} />
  {{! validates on change; validate='blur' for another event }}
  {{#if this.form.validating}}Checking…{{/if}}
  {{#if (this.form.valid 'title')}}✓{{/if}}
  {{#if this.form.errors.title}}<p>{{this.form.errors.title}}</p>{{/if}}
</template>
```

`form.validate('title')` checks one field and `form.validate()` the touched ones; with `{{on "change" (fn form.validate
"title")}}` the event is ignored. Only fields that were touched show errors. There are also `touch`, `touched`,
`valid`, `invalid`, `validating`, `validator()`, `validateFiles`, `withoutFileValidation`, `withAllErrors`,
`setErrors` and `forgetError`, and `form.submit()` sends to the same method and URL. A validation still waiting out its
debounce is dropped when the form is sent.

### useHttp

For JSON endpoints that aren't Inertia pages: the same fields, errors and states as `useForm`, but the request is plain
HTTP, so the page stays put.

```js
search = useHttp({ title: '' });

lookUp = async () => {
  const matches = await this.search.get('/api/ideas/similar'); // also in this.search.response
};
```

GET data goes in the query string, other methods send JSON (or `FormData` when there are files). A 422 fills `errors`
and resolves to `undefined`; any other failure rejects. It takes `onSuccess`, `onError`, `onHttpException`,
`onNetworkError`, `optimistic` (rolled back on failure) and, with `useHttp(method, url, data)`, Precognition.

`<Form>` keeps no state of its own. It reads the fields from the DOM by `name`:

```gts
<Form @action="/posts" @method="post" @resetOnSuccess={{true}} as |form|>
  <input name="title" />
  {{#if form.errors.title}}<p>{{form.errors.title}}</p>{{/if}}
  <button disabled={{form.processing}}>Publish</button>
</Form>
```

It yields `errors`, `hasErrors`, `processing`, `progress`, `wasSuccessful`, `recentlySuccessful`, `isDirty`, `submit`,
`reset`, `defaults`, `clearErrors`, `resetAndClearErrors`, `setError`, `cancel`, `getData` and `getFormData`, plus
Precognition against its own action: `validate`, `validating`, `touch`, `touched`, `valid`, `invalid` and `validator`:

```gts
<input name="email" {{on "change" (fn form.validate "email")}} />
```

It also takes `@transform`, `@errorBag`, `@resetOnError`, `@setDefaultsOnSuccess`, `@disableWhileProcessing`,
`@cancelOnUnmount`, `@invalidateCacheTags`, `@optimistic`, `@validationTimeout` (1500 ms), `@validateFiles` and
`@withAllErrors`. A component inside it gets the same API with `useFormContext(element)`. `createForm()` returns `<Form>`,
for code that follows the Vue and Svelte adapters.

## Props that arrive later

```gts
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
items, and `@as` picks its tag: `@as="ul"` when the items are `<li>`. On `<WhenVisible>`, `@as` is the tag of the empty
element it watches, placed before the content; the content isn't wrapped.

Content that only makes sense in the browser (a chart, anything that reads `window`) goes in `<WhenMounted>`; server
rendering shows its fallback:

```gts
<WhenMounted>
  <:default><Chart @data={{@props.sales}} /></:default>
  <:fallback><Skeleton /></:fallback>
</WhenMounted>
```

## Live props

A prop the server marks as live reloads when its broadcast event arrives. With Laravel Echo (Reverb, Pusher, Ably):

```js
import Echo from 'laravel-echo';
import Pusher from 'pusher-js';
import { createInertiaApp, socketId } from 'inertia-ember';
import { echo } from 'inertia-ember/echo';

const instance = new Echo({
  broadcaster: 'reverb',
  Pusher,
  key: import.meta.env.VITE_REVERB_APP_KEY,
  namespace: false,
});

// So the server can leave out the tab that caused the broadcast (`.to_others()`).
socketId.resolveUsing(() => instance.socketId());

createInertiaApp({ live: echo(instance) });
```

`echo()` also takes a function that returns the instance once it's ready, and Inertia's live options such as
`throttle`.

## Head

```gts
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

Pages are rendered with no owner unless you pass one. `createOwner` builds one from your service modules, the way
Ember's strict resolver reads them, with no ember-cli or ember-resolver:

```js
import { createInertiaApp, createOwner } from 'inertia-ember';

createInertiaApp({
  // ./services/cart.ts becomes `service:cart`, for `@service cart` in any page or layout.
  owner: () => createOwner(import.meta.glob('./services/*.ts', { eager: true })),
});
```

A service lives as long as the owner, so its state carries across Inertia visits. Pass a function, not an owner:
in the browser it's called once, and on the server once per page, so one visitor's service state never reaches the
next.

## SSR

Server rendering runs your pages in Node with simple-dom: the HTML arrives complete for crawlers and link previews,
and the browser hydrates it. The server writes Glimmer's rehydration markers (`<!--%+b:0%-->`) into the HTML, and the
browser attaches to those nodes instead of building the page again, so anything typed before the JavaScript loaded is
kept. Where the browser renders something different from the server (`<WhenMounted>`, say), Glimmer replaces only
that block.

```js
// resources/js/ssr.ts: the server-side twin of app.ts
import { createInertiaApp, createOwner } from 'inertia-ember';
import AppLayout from './layouts/AppLayout.gts';

createInertiaApp({
  layout: () => AppLayout,
  owner: () => createOwner(import.meta.glob('./services/*.ts', { eager: true })),
});
```

`@inertiajs/vite` wraps that call: in development Vite renders each first page load, and `vite build --ssr` builds the
server you run with `node`. Name the input in `laravel-vite-plugin` (`ssr: 'resources/js/ssr.ts'`); Laravel looks for
the bundle at `bootstrap/ssr/app.js`, so the demo names its output file that way.

While rendering on the server, modifiers don't run, `router` isn't started, polls and remembered state stay inert,
and `<WhenMounted>` shows its fallback. `<Head>` tags go to the document head.

Ember's public `renderComponent` always builds the DOM from scratch, so hydration goes through the `Renderer` behind
it, with Glimmer's serialize and rehydrate builders: the same mechanism FastBoot's `_renderMode` and
[vite-ember-ssr](https://github.com/evoactivity/vite-ember-ssr) use, but private Ember API. A unit test pins it, and if
an Ember release breaks it the browser falls back to rendering from scratch, with a warning in the console.

## How it differs from the React, Vue and Svelte adapters

The public API is the same set, plus `createOwner` and the `{{bind}}` and `{{inertia}}` modifiers. The differences:

- **Hydration uses private Ember API** (see [SSR](#ssr)); the other adapters hydrate through their framework's public
  API.
- **Hooks take an owner** (`usePoll(this, …)`), since Ember components have no hook lifecycle.
- **Pages get `@props`**, because Glimmer can't spread arguments.
- **Templates are typed through Glint**, not the framework's compiler: `ember-tsc` checks `.gts` files the way `tsc`
  checks TSX and `vue-tsc` checks SFCs.

## Tests

```bash
pnpm test        # Vitest: forms, useHttp, Precognition, server rendering and owners
```

```bash
pnpm build       # dist/: JavaScript through Babel (templates stay `precompileTemplate` for your build), types from Glint
```

```bash
pnpm typecheck   # the sources, the tests, and type-tests/ against the built types (a .ts file and a .gts template)
```

The demo in this repository runs an end-to-end walk-through in Chromium, Firefox and WebKit.
