// Opt-in Polaris-only bundle optimizer for `ember({ experimental: { polarisBundle: true } })`.
// Strips classic Ember dead code that pure `<template>` / `@glimmer/component` apps never use:
//   1. Replaces `@ember/component/index.js`'s 40 kB classic Component (and its CoreView / EmberObject / Mixin /
//      @computed / CurlyComponentManager import graph) with pure re-exports of `getComponentTemplate`,
//      `setComponentTemplate`, `capabilities`, and `setComponentManager`.
//   2. Replaces `@ember/-internals/glimmer/index.js`'s classic re-exports (`setup-registry`, `textarea`, `routing`,
//      `component/helper`, `rehydrate-builder`) with a minimal `Renderer` extending `BaseRenderer` + `ResolverImpl`
//      (the exact renderer `@ember/renderer` already uses).
//   3. Strips classic `-proxy` (`ObjectProxy`/`ArrayProxy`) and `property_set` (`@computed` setter / observer
//      notification) imports from `@ember/renderer`'s runtime chunk so `computed`, `mixin`, `EmberObject`, and
//      `observable` are completely tree-shaken out.
//   4. Replaces Glimmer's `rehydrationBuilder` fallback in `create-inertia-app` with `hydrateBuilder` (which already
//      handles both `%+b:0%` and `%+i:0%` SSR markup), eliminating `rehydrate-builder` from client bundles.
//   5. Inlines browser `VM._execute()` (eliminating `{ done, value }` iterator allocations per opcode) and adds a
//      safe-prefix fast path to `protocolForUrl()` (avoiding `new URL()` `TypeError`s on relative/http(s)/query/hash
//      links while keeping full sanitization for unsafe schemes).
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import type { Plugin } from 'vite';

function findExportAlias(chunkCode: string, localName: string): string | null {
  const match = new RegExp(`\\b${localName}\\s+as\\s+([A-Za-z0-9_$]+)\\b`).exec(chunkCode);
  if (match) return match[1]!;

  const direct = new RegExp(`export\\s*\\{[^}]*\\b${localName}\\b[^}]*\\}`).exec(chunkCode);
  return direct ? localName : null;
}

/**
 * Strips classic `Component` from `ember-source`'s `@ember/component/index.js`, preserving the Polaris
 * template/manager exports (`getComponentTemplate`, `setComponentTemplate`, `capabilities`, `setComponentManager`).
 */
export function transformPolarisComponent(code: string): string | null {
  const templateExport =
    /export\s*\{[^}]*\bgetComponentTemplate\b[^}]*\bsetComponentTemplate\b[^}]*\}\s*from\s*['"][^'"]+['"];/.exec(code);
  const setManagerImport =
    /import\s*\{\s*([A-Za-z0-9_$]+)\s+as\s+setComponentManager\$1\s*\}\s*from\s*['"]([^'"]+)['"];/.exec(code);
  const capabilitiesExport = /export\s*\{\s*([A-Za-z0-9_$]+)\s+as\s+capabilities\s*\}\s*from\s*['"]([^'"]+)['"];/.exec(
    code,
  );

  if (!templateExport || !setManagerImport || !capabilitiesExport) {
    return null;
  }

  return (
    `${templateExport[0]}\n` +
    `export { ${setManagerImport[1]} as setComponentManager } from '${setManagerImport[2]}';\n` +
    `export { ${capabilitiesExport[1]} as capabilities } from '${capabilitiesExport[2]}';\n` +
    `export default class ClassicComponentExcluded {\n` +
    `  constructor() {\n` +
    `    throw new Error('[inertia-ember] Classic @ember/component is excluded by experimental.polarisBundle. Use @glimmer/component or disable polarisBundle.');\n` +
    `  }\n` +
    `}\n`
  );
}

/**
 * Rewires `@ember/-internals/glimmer/index.js` so `Renderer` extends `BaseRenderer` (from `@ember/renderer`'s
 * already-bundled chunk) and drops classic re-exports (`setup-registry`, `Input`/`Textarea`, `LinkTo`, classic
 * `Helper`, `rehydrate-builder`) whose module side effects otherwise block tree-shaking.
 */
export function transformPolarisGlimmerInternals(code: string, filePath: string): string | null {
  const indexExport = /export\s*\{[^}]*\brenderComponent\b[^}]*\}\s*from\s*['"]([^'"]+)['"];/.exec(code);
  const apiExport = /export\s*\{[^}]*\bDOMTreeConstruction\b[^}]*\}\s*from\s*['"]([^'"]+)['"];/.exec(code);

  if (!indexExport || !apiExport) {
    return null;
  }

  const indexRel = indexExport[1]!;
  const apiRel = apiExport[1]!;
  const dir = dirname(filePath);

  let indexCode: string;
  let apiCode: string;

  try {
    indexCode = readFileSync(resolve(dir, indexRel), 'utf8');
    apiCode = readFileSync(resolve(dir, apiRel), 'utf8');
  } catch {
    return null;
  }

  const baseRendererAlias = findExportAlias(indexCode, 'BaseRenderer');
  const resolverAlias = findExportAlias(indexCode, 'ResolverImpl');
  const clientBuilderAlias = findExportAlias(apiCode, 'clientBuilder');

  if (!baseRendererAlias || !resolverAlias || !clientBuilderAlias) {
    return null;
  }

  // Keep only the pure Polaris / Glimmer re-exports (no setup-registry, textarea, routing, helper, rehydrate-builder).
  const keepLines: string[] = [];

  for (const line of code.split('\n')) {
    if (
      /^export\s+\{/.test(line) &&
      /(?:index-[^'"]+|render-[^'"]+|api-[^'"]+|element-[^'"]+|unique-id-[^'"]+|@glimmer\/node)/.test(line)
    ) {
      keepLines.push(line);
    }
  }

  return (
    `import { ${baseRendererAlias} as __PolarisBaseRenderer, ${resolverAlias} as __PolarisResolverImpl } from '${indexRel}';\n` +
    `import { ${clientBuilderAlias} as __polarisClientBuilder } from '${apiRel}';\n` +
    `${keepLines.join('\n')}\n` +
    `export { setComponentManager } from '../../component/index.js';\n` +
    `export class Renderer extends __PolarisBaseRenderer {\n` +
    `  constructor(owner, document, env, _rootTemplate, _viewRegistry, builder = __polarisClientBuilder, resolver = new __PolarisResolverImpl()) {\n` +
    `    super(owner, env, document, resolver, builder);\n` +
    `  }\n` +
    `}\n`
  );
}

/**
 * Strips classic `ObjectProxy`/`ArrayProxy` (`-proxy.js`) and classic `Ember.set` (`property_set-*.js`) imports
 * from `@ember/renderer`'s runtime chunk, replacing them with lightweight direct property assignment for Polaris
 * `@tracked` / plain JS objects. Eliminates `computed`, `mixin`, `observable`, and `EmberObject`.
 */
export function transformPolarisRendererRuntime(code: string): string | null {
  const proxyImport = /import\s*\{\s*contentFor\s*\}\s*from\s*['"][^'"]*-proxy\.js['"];/.exec(code);
  const propSetImport =
    /import\s*\{\s*([A-Za-z0-9_$]+)\s+as\s+_setProp\s*,\s*([A-Za-z0-9_$]+)\s+as\s+set\s*\}\s*from\s*['"][^'"]*property_set-[^'"]+['"];/.exec(
      code,
    );
  const isArrayImport = /import\s+isArray\s+from\s*['"][^'"]*is-array\.js['"];/.exec(code);

  if (!proxyImport || !propSetImport || !isArrayImport) {
    return null;
  }

  const polarisSetHelpers =
    `function _setProp(obj, keyName, value) {\n` +
    `  if (obj != null) obj[keyName] = value;\n` +
    `  return value;\n` +
    `}\n` +
    `function set(obj, keyName, value) {\n` +
    `  if (obj == null || obj.isDestroyed) return value;\n` +
    `  if (typeof keyName === 'string' && keyName.indexOf('.') !== -1) {\n` +
    `    const parts = keyName.split('.');\n` +
    `    let cur = obj;\n` +
    `    for (let i = 0; i < parts.length - 1; i++) {\n` +
    `      const part = parts[i];\n` +
    `      if (cur == null || cur.isDestroyed || part === '__proto__' || part === 'constructor' || part === 'prototype') return value;\n` +
    `      cur = cur[part];\n` +
    `    }\n` +
    `    if (cur != null) cur[parts[parts.length - 1]] = value;\n` +
    `    return value;\n` +
    `  }\n` +
    `  obj[keyName] = value;\n` +
    `  return value;\n` +
    `}`;

  return code
    .replace(proxyImport[0], 'const contentFor = (value) => value;')
    .replace(propSetImport[0], polarisSetHelpers)
    .replace(isArrayImport[0], 'const isArray = Array.isArray;');
}

/**
 * Inlines Glimmer's `VM._execute()` loop on the client to avoid allocating `{ done: false, value: null }` on every
 * opcode during hydration and client-side visits.
 */
export function transformClientVmExecute(code: string): string | null {
  if (!code.includes('_execute(initialize)') || !code.includes('new RenderResultImpl(')) {
    return null;
  }

  const pattern =
    /_execute\(initialize\)\s*\{\s*if \(initialize\) initialize\(this\);\s*let result;\s*do result = this\.next\(\); while \(!result\.done\);\s*return result\.value;\s*\}/;

  if (!pattern.test(code)) {
    return null;
  }

  return code.replace(
    pattern,
    `_execute(initialize) {\n` +
      `    if (initialize) initialize(this);\n` +
      `    let lowlevel = this.lowlevel;\n` +
      `    let opcode;\n` +
      `    while ((opcode = lowlevel.nextStatement()) !== null) {\n` +
      `      lowlevel.evaluateOuter(opcode, this);\n` +
      `    }\n` +
      `    this.stack.reset();\n` +
      `    return new RenderResultImpl(this.env, this.popUpdating(), this.#tree.popBlock(), this.#stacks.drop);\n` +
      `  }`,
  );
}

/**
 * Adds a provably-safe prefix fast path to Glimmer's `protocolForUrl()` so relative paths (`/items/1`, `?q=1`, `#a`)
 * and `http://`/`https://` URLs skip `new URL()` (which throws a `TypeError` on every relative URL). Any other input
 * (including `javascript:`, `data:`, `vbscript:`, control-char-prefixed schemes, or `//...`) still runs the full
 * upstream sanitizer.
 */
export function transformProtocolForUrl(code: string): string | null {
  if (!code.includes('function protocolForUrl(url)')) {
    return null;
  }

  const pattern =
    /function protocolForUrl\(url\)\s*\{\s*if \(!_protocolForUrlImplementation\)\s*\{\s*_protocolForUrlImplementation = findProtocolForURL\(\);\s*\}\s*return _protocolForUrlImplementation\(url\);\s*\}/;

  if (!pattern.test(code)) {
    return null;
  }

  return code.replace(
    pattern,
    `function protocolForUrl(url) {\n` +
      `  if (typeof url === 'string') {\n` +
      `    if (url.length === 0) return ':';\n` +
      `    const c0 = url.charCodeAt(0);\n` +
      `    if (c0 === 47 ? url.charCodeAt(1) !== 47 : c0 === 63 || c0 === 35) return ':';\n` +
      `    if (url.startsWith('https://')) return 'https:';\n` +
      `    if (url.startsWith('http://')) return 'http:';\n` +
      `  }\n` +
      `  if (!_protocolForUrlImplementation) {\n` +
      `    _protocolForUrlImplementation = findProtocolForURL();\n` +
      `  }\n` +
      `  return _protocolForUrlImplementation(url);\n` +
      `}`,
  );
}

/**
 * Rewrites `create-inertia-app`'s default hydration fallback to use `hydrateBuilder` (which handles both `%+b:0%`
 * and `%+i:0%`), allowing bundlers to tree-shake Glimmer's `rehydrationBuilder` out of client bundles.
 */
export function transformStripRehydrationBuilder(code: string, isTs: boolean): string | null {
  if (!code.includes('rehydrationBuilder') || !code.includes('defaultHydration')) {
    return null;
  }

  const importPattern =
    /import\s*\{\s*isSerializationFirstNode\s*,\s*rehydrationBuilder\s*\}\s*from\s*['"]@glimmer\/runtime['"];/;
  const strategyPattern =
    /const defaultHydration(?::\s*HydrationStrategy)?\s*=\s*\{\s*matches:\s*(?:\(comment\)|comment)\s*=>\s*comment\.nodeValue === ['"]%\+b:0%['"],\s*load:\s*\(\)\s*=>\s*\(\{\s*matches:\s*(?:\(comment\)|comment)\s*=>\s*isSerializationFirstNode\(comment(?:\s+as\s+never)?\),\s*builder:\s*rehydrationBuilder,\s*renderWith,?\s*\}\),?\s*\};/;

  if (!importPattern.test(code) || !strategyPattern.test(code)) {
    return null;
  }

  const ext = isTs ? 'ts' : 'js';
  return code
    .replace(
      importPattern,
      `import { hydrateBuilder as __polarisHydrateBuilder } from './-private/hydrate-builder.${ext}';`,
    )
    .replace(
      strategyPattern,
      `const defaultHydration = {\n` +
        `  matches: (comment) => comment.nodeValue === '%+b:0%' || comment.nodeValue === '%+i:0%',\n` +
        `  load: () => ({\n` +
        `    builder: __polarisHydrateBuilder,\n` +
        `    renderWith,\n` +
        `  }),\n` +
        `};`,
    );
}

/** Vite plugin implementing opt-in `experimental.polarisBundle` optimizations. */
export function polarisBundlePlugin(getEmberRoot: () => string | undefined, ownSource: string): Plugin {
  return {
    name: 'inertia-ember:polaris-bundle',

    transform(code, id, options) {
      const ssr = Boolean(options?.ssr);
      const file = (id.split('?')[0] ?? id).replaceAll('\\', '/');

      // Strip Glimmer's `rehydrationBuilder` from `inertia-ember`'s `create-inertia-app` on client builds.
      if (
        !ssr &&
        file.startsWith(ownSource) &&
        (file.endsWith('/create-inertia-app.js') || file.endsWith('/create-inertia-app.ts'))
      ) {
        const next = transformStripRehydrationBuilder(code, file.endsWith('.ts'));
        return next === null ? null : { code: next, map: null };
      }

      const emberRoot = getEmberRoot();

      if (!emberRoot) {
        return null;
      }

      const normalizedRoot = `${emberRoot.replaceAll('\\', '/')}/dist/`;

      if (!file.startsWith(normalizedRoot)) {
        return null;
      }

      if (file.endsWith('/@ember/component/index.js')) {
        const next = transformPolarisComponent(code);
        return next === null ? null : { code: next, map: null };
      }

      if (file.endsWith('/@ember/-internals/glimmer/index.js')) {
        const next = transformPolarisGlimmerInternals(code, file);
        return next === null ? null : { code: next, map: null };
      }

      if (code.includes("mixins/-proxy.js'") && code.includes('property_set-')) {
        const next = transformPolarisRendererRuntime(code);
        return next === null ? null : { code: next, map: null };
      }

      if (code.includes('function protocolForUrl(url)')) {
        const next = transformProtocolForUrl(code);
        return next === null ? null : { code: next, map: null };
      }

      if (!ssr && code.includes('_execute(initialize)') && code.includes('new RenderResultImpl(')) {
        const next = transformClientVmExecute(code);
        return next === null ? null : { code: next, map: null };
      }

      return null;
    },
  };
}
