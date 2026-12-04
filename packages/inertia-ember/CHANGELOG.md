# Changelog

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
