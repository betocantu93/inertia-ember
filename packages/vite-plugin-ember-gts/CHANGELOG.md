# Changelog

## 0.1.0

First release, split out of `inertia-ember/vite` so Ember apps that don't use Inertia can use it too.

- Compiles `.gjs`/`.gts`, decorators and `precompileTemplate` calls, in the browser, in server renders and in Vitest.
- Resolves `@ember/*` and `@glimmer/*` from ember-source's own `dist/dev` or `dist/prod`.
- `packages`: dependencies that ship `.gts` or decorators are compiled, kept out of pre-bundling and bundled into
  server builds.
- `whitespace: 'condense'` by default.
- Experimental `nonTrackingSsr` and `polarisBundle`, moved from inertia-ember.
- `extend`: lets a plugin built on this one add template transforms, Babel plugins or a final rewrite per file.
