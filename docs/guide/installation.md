# Installation

## Install the packages

```bash
pnpm add inertia-ember@beta ember-source @glimmer/component @inertiajs/vite
```

For TypeScript, add Glint as well (see [TypeScript and Glint](./typescript)):

```bash
pnpm add -D typescript @glint/ember-tsc @glint/template
```

## Configure Vite

```ts
// vite.config.ts
import inertia from '@inertiajs/vite';
import ember, { framework } from 'inertia-ember/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    ember(), // compiles .gjs/.gts and decorators, resolves @ember/* from ember-source
    inertia({ frameworks: [framework] }), // finds ./pages/**/*.gts for you, and wires up ssr.ts
  ],
});
```

With Laravel (or Laravel Rust), add `laravel-vite-plugin` too. The demo's config:

<<< @/../demo/vite.config.ts

### Plugin options

`ember()` is built on [vite-plugin-ember-gts](https://github.com/betocantu93/inertia-ember/tree/main/packages/vite-plugin-ember-gts),
which compiles Ember for Vite in any app, with or without Inertia, and adds inertia-ember's own options. It takes an
options object. All of them are optional.

| Option                          | Type                       | Default      | Description                                                                                                                                                                                                                                                                                                                  |
| ------------------------------- | -------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `whitespace`                    | `'condense' \| 'preserve'` | `'condense'` | How template whitespace is compiled. `'condense'` drops text nodes that only hold indentation between lines and collapses whitespace that spans lines to one space, as Vue and JSX do. `<pre>`, `<textarea>`, `<script>` and `<style>` keep theirs, and so do spaces within a line. `'preserve'` keeps Glimmer's whitespace. |
| `include`                       | `(id: string) => boolean`  |              | Extra files to compile. Every source file outside `node_modules` is compiled already, and `inertia-ember` itself; return `true` for a dependency that ships `.gts` or decorators.                                                                                                                                            |
| `packages`                      | `string[]`                 | `[]`         | Dependencies that ship `.gts`, decorators or `precompileTemplate` calls. Their files are compiled, left out of pre-bundling and bundled into server builds.                                                                                                                                                                  |
| `experimental.nonTrackingSsr`   | `boolean`                  | `false`      | Faster server renders. See [Server-side rendering](/guide/ssr#non-tracking-server-renders).                                                                                                                                                                                                                                  |
| `experimental.compileSsr`       | `boolean`                  | `false`      | Compiles templates to plain string functions for production server renders. See [Server-side rendering](/guide/ssr#compiled-server-templates).                                                                                                                                                                               |
| `experimental.inlinePlainLinks` | `boolean`                  | `false`      | Compiles a `<Link>` that only has a string `@href` to a plain `<a>`. See [`<Link>`](/api/link#element-and-attributes).                                                                                                                                                                                                       |
| `experimental.polarisBundle`    | `boolean`                  | `false`      | A smaller, faster browser bundle for apps with no classic components. See [Polaris-only bundles](#polaris-only-bundles).                                                                                                                                                                                                     |

With `'condense'`, two inline elements on separate lines render with no space between them, as in JSX: this renders
`ab`.

```hbs
<span>a</span>
<span>b</span>
```

Put them on one line to keep a space: `<span>a</span> <span>b</span>` renders `a b`.

### Polaris-only bundles

`experimental.polarisBundle` is for apps built only from `<template>` and `@glimmer/component`, which is what
inertia-ember's pages are. It leaves out of the bundle what such an app never runs:

- classic `@ember/component`, with `EmberObject`, mixins and `computed` behind it;
- Glimmer's standard rehydration builder, since inertia-ember's own builder reads both kinds of server markup;
- the iterator the browser VM allocates for each opcode;
- `new URL()` for `href`s that start with `/`, `http(s)://`, `?` or `#`. Other URLs are still sanitized.

```ts
// vite.config.ts
ember({ experimental: { polarisBundle: true } });
```

A class that extends `@ember/component` throws when it's created. `@ember/service` and `@glimmer/tracking` keep working.

## Start the app

```ts
// resources/js/app.ts
import { createInertiaApp } from 'inertia-ember';

import AppLayout from './layouts/AppLayout.gts';

createInertiaApp({
  layout: () => AppLayout, // for pages that don't name one
  title: (title) => `${title} · My app`,
  progress: { color: '#e04e39' },
});
```

`@inertiajs/vite` finds the pages in `./pages/**/*.gts` on its own. Without it, pass `resolve`:

```ts
const pages = import.meta.glob('./pages/**/*.gts');

createInertiaApp({ resolve: (name) => pages[`./pages/${name}.gts`]!() });
```

## The server side

Any Inertia v3 server works: Laravel, Laravel Rust, Rails, Django and so on. Its root view loads `app.ts` and has the
`<script data-page="app" type="application/json">` that v3 writes with the first page (an older
`<div id="app" data-page="…">` isn't read). The demo's root view, with Laravel
Rust's template syntax:

<<< @/../demo/resources/views/app.html

A handler answers with a page name and its props:

<<< @/../demo/src/http/handlers/welcome.rs

## Next steps

- [Pages and layouts](./pages): what a page component looks like.
- [Forms](./forms): sending data back.
- [Server-side rendering](./ssr): full HTML on the first visit.
