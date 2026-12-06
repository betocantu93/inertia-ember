# Changelog

## 0.1.0-beta.6

- The Vite plugin is now built on [vite-plugin-ember-gts](https://github.com/betocantu93/inertia-ember/tree/main/packages/vite-plugin-ember-gts), which compiles Ember for any
  Vite app. `inertia-ember/vite` keeps the same options and `framework`, and adds `packages` from it: dependencies
  that ship `.gts` or decorators. Nothing to change in `vite.config.ts`.

## 0.1.0-beta.5

New, all experimental and off by default (options of the Vite plugin's `ember({ experimental: { … } })`):

- `compileSsr`: production server builds compile templates the compiler knows to plain string functions that write
  `fastSsr()` markup with no Glimmer VM. Anything else renders through Glimmer as before. Needs `fastSsr()` and
  `fastHydration()`.
- `inlinePlainLinks`: a `<Link>` with only a string `@href` and no modifiers compiles to
  `<a href="…" data-inertia-link>`, with no component on the server, in hydration or on visits.
- `polarisBundle`: for apps with no classic components, leaves classic `@ember/component`, `EmberObject`, mixins,
  `computed` and Glimmer's rehydration builder out of the browser bundle, runs the browser VM without an iterator per
  opcode, and skips `new URL()` for safe `href` prefixes. A class that extends `@ember/component` throws when created.

The demo now runs with every experimental option on: `fastSsr()`, `fastHydration()`, `nonTrackingSsr`, `compileSsr`,
`inlinePlainLinks` and `polarisBundle`.

## 0.1.0-beta.4

Changes that can break an app:

- `createOwner` resolves to a lightweight `InertiaOwner`, an `@ember/owner`, instead of a booted
  `ApplicationInstance`. `@ember/application` is no longer loaded. `lookup`, `register`, `@service` and `destroy()`
  work as before. Code that used other `ApplicationInstance` APIs needs to change. Services are created on first
  lookup: `@ember/service` subclasses with `.create()`, plain classes with `new Class(owner)`.
- The Vite plugin condenses template whitespace by default. Text nodes that only hold indentation between lines are
  removed, and whitespace that spans lines collapses to one space, as in Vue and JSX. `<pre>`, `<textarea>`, `<script>`
  and `<style>` keep theirs, and so do spaces within a line. `ember({ whitespace: 'preserve' })` keeps Glimmer's
  whitespace.
- `<Link>` is no longer a class that extends `@glimmer/component`; its type is `ComponentLike<LinkSignature>`. Using
  it in templates doesn't change, but a class that extends `Link` no longer works.

New:

- `createOwner({ services, modules })` takes services by name, as classes or plain objects, besides a module map
  from `import.meta.glob`. The owner's types are exported: `InertiaOwner`, `CreateOwnerOptions`, `ServiceEntry`.
- Experimental, opt-in fast server rendering:
  - `fastSsr()` from `inertia-ember/experimental/server` writes HTML straight to a string, with one pair of root
    markers instead of one per block.
  - `fastHydration()` from `inertia-ember/experimental` hydrates that HTML and Glimmer's standard markup without
    creating `Attr` nodes. With `fastSsr()` but no `fastHydration()`, the browser renders the page from scratch.
  - An app that doesn't import them doesn't ship them. See the SSR guide.
- Experimental Vite option `ember({ experimental: { nonTrackingSsr: true } })`: server renders skip autotracking and
  the bookkeeping for updates, and production SSR builds leave out element modifiers, which never run on the server.
  Client bundles are unchanged.

Faster:

- `<Link>` has its own lighter component manager. A GET link with only `@href` installs no modifier: one listener on
  the document handles its clicks, marked by a `data-inertia-link` attribute on the `<a>`. An `href` that is a path from the root, an
  http(s) URL, or only a query or hash skips Glimmer's URL sanitizer.
- Plain `{{inertia}}` links also share the document's click listener, and an `href` that didn't change isn't written
  again.
- `page`, `page.props`, flash and layout props are tracked per key, so a change re-renders only what reads that key.
  Server renders skip the tracked stores.
- The browser loads the hydration code only when the page was rendered on the server, without a chain of dynamic
  imports when the app is one chunk.
- `useRemember` does less work per change. `<WhenVisible>` elements share their `IntersectionObserver`s.
- A form's `isDirty` is cached and no longer deep-clones its data.

Fixes:

- `<Link>` takes the same template branch on the server and in the browser, so hydration attaches to it instead of
  replacing it.
- With `fastSsr()`, sibling `<tr>` rows share the one `<tbody>` the browser inserts, and `fastHydration()` matches it.

## 0.1.0-beta.3

- `<Link>` and `{{inertia}}` no longer parse a plain path like `/items/1` with `new URL()` when there's no
  `@data` to put in its query string; the href is used as written, which is what parsing gave.
- A lighter `<Link>`. A GET link is a plain `<a>` (other tags still work), it hands its arguments to its modifier as
  one object instead of 34 named arguments, and it builds the options of a visit the first time it's used instead of
  for every link on the page. In the benchmark's list of 1000 links: server render -25%, memory -31%, updating every
  row -38%, and coming back to the list -33%.
- `<Link>` no longer puts whitespace around its element. `Read the <Link>guide</Link>.` used to render a space before
  the period, which React's and Vue's links don't.
- `{{inertia}}` also builds a visit's options when the link is first used.

## 0.1.0-beta.2

- A smaller bundle: the package says it has no side effects, so a bundler leaves out what an app doesn't use. An app
  that doesn't call `createOwner` no longer ships Ember's `Application` and router: a page with a list of links went
  from 136 KB to 87 KB of gzipped JS.
- Server rendering keeps one renderer per owner instead of making one per render, and destroys each render before
  `renderToString` returns. Renders that came back to back used to pile up in memory until the event loop had a
  turn, and each one compiled its templates again.
- `<Link>` and `{{inertia}}` skip an update whose arguments haven't changed. A list whose rows get new objects with
  the same values no longer reconfigures every link in it.

## 0.1.0-beta.1

No changes to the adapter. The first version published from GitHub Actions, with npm provenance.

## 0.1.0-beta.0

The first release: an Inertia.js v3 adapter for Ember 7, with the same API as Inertia's React, Vue and Svelte adapters.

- Pages and persistent layouts as `.gts` components, typed with `PageSignature` and checked by Glint.
- `<Link>` and the `{{inertia}}` modifier, with prefetching, partial reloads and every visit option and callback.
- Forms: `<Form>`, `useForm`, `useHttp` and the `{{bind}}` modifier, with Precognition and optimistic updates.
- `<Deferred>`, `<WhenVisible>`, `<InfiniteScroll>`, `<WhenMounted>` and `<Head>`.
- `usePoll`, `usePrefetch`, `useProp`, `useRemember`, `usePage` and live props over Laravel Echo.
- Server-side rendering with hydration, a Vite plugin, and an owner per page for services.

Hydration goes through private Ember API; see "Compared to other adapters" in the docs. Documentation:
https://betocantu93.github.io/inertia-ember/
