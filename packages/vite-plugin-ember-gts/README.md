# vite-plugin-ember-gts

A Vite plugin for Ember 7 apps without ember-cli. It compiles `.gjs`/`.gts` files and decorators, and resolves the
`@ember/*` and `@glimmer/*` modules that ship inside ember-source. The same config works in the browser, in server
renders and in Vitest.

```bash
pnpm add -D vite-plugin-ember-gts
```

```bash
pnpm add ember-source @glimmer/component
```

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import ember from 'vite-plugin-ember-gts';

export default defineConfig({
  plugins: [ember()],
});
```

```ts
// app.ts
import { renderComponent } from '@ember/renderer';

import App from './app.gts';

renderComponent(App, { into: document.querySelector('#app')! });
```

## What it does

- Turns `<template>` into JavaScript with [content-tag](https://github.com/embroider-build/content-tag), then compiles
  the templates to Glimmer's wire format, TypeScript and decorators with Babel. Plain `.js`/`.ts` files go through
  Babel only when they have decorators or `precompileTemplate` calls.
- Resolves `@ember/*` and `@glimmer/*` imports to ember-source's `dist/dev` build when serving and `dist/prod` when
  building for production.
- Keeps ember-source out of Vite's dependency pre-bundling and bundles it into server builds, since Node can't load it
  as it ships.
- Condenses template whitespace by default (see `whitespace`).

## Options

All of them are optional.

| Option                        | Type                       | Default      | Description                                                                                                                                                                                                               |
| ----------------------------- | -------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages`                    | `string[]`                 | `[]`         | Dependencies that ship `.gts`, decorators or `precompileTemplate` calls. Their files are compiled, left out of pre-bundling and bundled into server builds.                                                               |
| `include`                     | `(id: string) => boolean`  |              | Any other file to compile. Every source file outside `node_modules` is compiled already, and every `.gjs`/`.gts` file.                                                                                                    |
| `whitespace`                  | `'condense' \| 'preserve'` | `'condense'` | `'condense'` drops text nodes that only hold indentation between lines and collapses whitespace that spans lines to one space, as Vue and JSX do. `<pre>`, `<textarea>`, `<script>` and `<style>` keep theirs.            |
| `experimental.nonTrackingSsr` | `boolean`                  | `false`      | Turns off autotracking during non-interactive (`isInteractive: false`) server renders, and strips element modifiers from server builds. Browser bundles are untouched.                                                    |
| `experimental.polarisBundle`  | `boolean`                  | `false`      | For apps built only from `<template>` and `@glimmer/component`: leaves classic `@ember/component` out of the browser bundle, and a few hot paths get faster. A class that extends `@ember/component` throws when created. |
| `extend`                      | `(context) => extension`   |              | For plugins built on this one; see below.                                                                                                                                                                                 |

With `'condense'`, two inline elements on separate lines render with no space between them, as in JSX. Put them on one
line to keep a space.

The experimental options patch ember-source's own files as Vite loads them, by matching their code. If an Ember
release changes a file so that a patch no longer matches, that file is left as it ships: Ember still works, without
that optimization. The tests check every patch against the ember-source version they run with.

## Building on it

`extend` is called for each file about to be compiled, with `{ file, code, template, ssr, build }`. It can return
Glimmer AST transforms, Babel plugins and a `finish(code)` rewrite for that file, or nothing.
[inertia-ember](https://github.com/betocantu93/inertia-ember)'s Vite plugin is built this way.

```ts
import ember from 'vite-plugin-ember-gts';

ember({
  extend: ({ template, ssr }) =>
    template && !ssr ? { finish: (code) => `${code}\nimport 'my-lib/client-setup';\n` } : undefined,
});
```

## Requirements

Ember 7 (`ember-source` 7.0 or newer) and Vite 7 or newer.
