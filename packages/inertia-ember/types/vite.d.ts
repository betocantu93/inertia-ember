import type { Plugin } from 'vite';

/** Pass to `@inertiajs/vite`: `inertia({ frameworks: [framework], ssr: false })`. */
export const framework: {
  package: 'inertia-ember';
  extensions: string[];
  extractDefault: boolean;
  ssr: () => never;
};

/** Compiles `.gjs`/`.gts` and decorators, and resolves the `@ember/*` and `@glimmer/*` modules from ember-source. */
export default function ember(options?: { include?: (id: string) => boolean }): Plugin[];
