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
