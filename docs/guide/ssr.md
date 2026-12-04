# Server-side rendering

Server rendering runs your pages in Node, streaming HTML directly to a string without building a virtual DOM: the HTML
arrives complete, for crawlers, link previews and a fast first paint, and the browser hydrates it.

## Setup

`ssr.ts` is the server-side twin of `app.ts`:

<<< @/../demo/resources/js/ssr.ts

`@inertiajs/vite` wraps that call. In development, Vite renders each first page load. In production,
`vite build --ssr` builds a server you run with `node`. With `laravel-vite-plugin`, name the input
(`ssr: 'resources/js/ssr.ts'`); Laravel looks for the bundle at `bootstrap/ssr/app.js`, so the demo names its output
file that way. Setting `ssr.noExternal: true` for the SSR build bundles every dependency, so the server runs without
`node_modules`.

## What runs on the server

While rendering on the server, modifiers don't run, `router` isn't started, polls and remembered state stay inert,
and `<WhenMounted>` shows its fallback. `<Head>` tags go to the document head.

## Hydration

The server wraps the root in a compact marker pair (`<!--%+b:0%-->` … `<!--%-b:0%-->`, with no per-block comments inside
lists or components). The browser lazily loads the hydration builder only when that marker is present and attaches to
the existing DOM nodes in place, so anything typed before JavaScript loaded is kept. Where the browser renders something
different from the server (`<WhenMounted>`, say), it replaces only the mismatched nodes.

::: warning Private Ember API
Ember's public `renderComponent` always builds the DOM from scratch, so hydration goes through the `Renderer` behind
it, with Glimmer's `TreeBuilder` hook. FastBoot's `_renderMode` and
[vite-ember-ssr](https://github.com/evoactivity/vite-ember-ssr) use the same mechanism, but it's private API. Unit
tests pin it, and if an Ember release breaks it, the browser falls back to rendering from scratch, with a warning in
the console.
:::

Every page of the demo is rendered on the server first. Turn JavaScript off and <DemoLink>open it</DemoLink>.
