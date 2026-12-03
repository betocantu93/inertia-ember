# Server-side rendering

Server rendering runs your pages in Node with simple-dom: the HTML arrives complete, for crawlers, link previews and a
fast first paint, and the browser hydrates it.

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

The server writes Glimmer's rehydration markers (`<!--%+b:0%-->`) into the HTML. The browser attaches to those nodes
instead of building the page again, so anything typed before the JavaScript loaded is kept. Where the browser renders
something different from the server (`<WhenMounted>`, say), Glimmer replaces only that block.

::: warning Private Ember API
Ember's public `renderComponent` always builds the DOM from scratch, so hydration goes through the `Renderer` behind
it, with Glimmer's serialize and rehydrate builders. FastBoot's `_renderMode` and
[vite-ember-ssr](https://github.com/evoactivity/vite-ember-ssr) use the same mechanism, but it's private API. A unit
test pins it, and if an Ember release breaks it, the browser falls back to rendering from scratch, with a warning in
the console.
:::

Every page of the demo is rendered on the server first. Turn JavaScript off and <DemoLink>open it</DemoLink>.
