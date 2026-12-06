// Experimental SSR-only Vite transform for `ember-source`: skips Glimmer autotracking and updating-VM bookkeeping
// during non-interactive (`isInteractive: false`) server renders. Never touches client bundles (gated on `options.ssr`)
// and leaves interactive renders (`isInteractive: true`) on standard Glimmer paths.
import type { Plugin } from 'vite';

export const VIRTUAL_SSR_STATE_ID = 'virtual:ember-gts/non-tracking-ssr';
export const RESOLVED_VIRTUAL_SSR_STATE_ID = `\0${VIRTUAL_SSR_STATE_ID}`;
export const VIRTUAL_SSR_STATE_CODE = 'export const __emberGtsSsrState = { active: false, generation: 0 };\n';

const STATE_IMPORT = `import { __emberGtsSsrState } from '${VIRTUAL_SSR_STATE_ID}';\n`;

interface PatchStep {
  pattern: RegExp;
  replacement: string | ((match: string, ...groups: string[]) => string);
}

function applyAll(code: string, steps: PatchStep[]): string | null {
  let next = code;

  for (const { pattern, replacement } of steps) {
    let matched = false;
    next = next.replace(pattern, (...args) => {
      matched = true;
      return typeof replacement === 'function' ? replacement(...(args as [string, ...string[]])) : replacement;
    });

    if (!matched) {
      return null;
    }
  }

  return next;
}

function patchValidator(code: string): string | null {
  // Per-render cache tag sentinel: acts like VOLATILE_TAG if later inspected in interactive mode (recomputes and
  // installs real tracking tags), while hitting cache within the same SSR render generation.
  const patched = applyAll(code, [
    {
      pattern: /function beginTrackFrame\([^)]*\)\s*\{/,
      replacement: (m) => `${m}\n  if (__emberGtsSsrState.active) return;`,
    },
    {
      pattern: /function endTrackFrame\(\)\s*\{/,
      replacement: (m) => `${m}\n  if (__emberGtsSsrState.active) return CONSTANT_TAG;`,
    },
    {
      pattern: /function track\(block[^)]*\)\s*\{/,
      replacement: (m) => `${m}\n  if (__emberGtsSsrState.active) { block(); return CONSTANT_TAG; }`,
    },
    {
      pattern: /function getValue\(cache\)\s*\{[\s\S]*?let fn = cache\[FN\];/,
      replacement: (m) =>
        `const __SSR_CACHE_TAG = { [COMPUTE]() { return VOLATILE; } };\n${m}\n` +
        `  if (__emberGtsSsrState.active) {\n` +
        `    if (cache[TAG] === __SSR_CACHE_TAG && cache[SNAPSHOT] === __emberGtsSsrState.generation) {\n` +
        `      return cache[LAST_VALUE];\n` +
        `    }\n` +
        `    cache[LAST_VALUE] = fn();\n` +
        `    cache[TAG] = __SSR_CACHE_TAG;\n` +
        `    cache[SNAPSHOT] = __emberGtsSsrState.generation;\n` +
        `    return cache[LAST_VALUE];\n` +
        `  }`,
    },
  ]);

  return patched ? `${STATE_IMPORT}${patched}` : null;
}

function patchReference(code: string): string | null {
  const patched = applyAll(code, [
    {
      pattern: /if \(tag === CONSTANT_TAG\)\s*\{\s*return ref\.lastValue;\s*\}/,
      replacement: (m) =>
        `${m}\n` +
        `  if (__emberGtsSsrState.active) {\n` +
        `    if (tag === null) {\n` +
        `      ref.tag = CONSTANT_TAG;\n` +
        `      return (ref.lastValue = ref.compute());\n` +
        `    }\n` +
        `    return ref.lastValue;\n` +
        `  }`,
    },
    {
      pattern: /const type = parentRef\[REFERENCE\];/,
      replacement: (m) =>
        `${m}\n` +
        `  if (type === UNBOUND && __emberGtsSsrState.active) {\n` +
        `    const parent = parentRef.lastValue;\n` +
        `    if (isDict(parent)) {\n` +
        `      const value = parent[path];\n` +
        `      if (value === undefined) return UNDEFINED_REFERENCE;\n` +
        `      if (value === null) return NULL_REFERENCE;\n` +
        `      if (value === true) return TRUE_REFERENCE;\n` +
        `      if (value === false) return FALSE_REFERENCE;\n` +
        `      return createUnboundRef(value);\n` +
        `    }\n` +
        `    return UNDEFINED_REFERENCE;\n` +
        `  }`,
    },
  ]);

  return patched ? `${STATE_IMPORT}${patched}` : null;
}

function patchArgsProxy(code: string): string | null {
  const helper =
    `const __SSR_EMPTY_POS = Object.freeze([]);\n` +
    `const __SSR_NAMED_HANDLER = {\n` +
    `  get(target, prop) {\n` +
    `    const ref = target[prop];\n` +
    `    return ref !== undefined ? valueForRef(ref) : undefined;\n` +
    `  },\n` +
    `  has(target, prop) { return prop in target; },\n` +
    `  ownKeys(target) { return Object.keys(target); },\n` +
    `  isExtensible() { return false; },\n` +
    `  getOwnPropertyDescriptor() { return { enumerable: true, configurable: true }; },\n` +
    `};\n`;

  const patched = applyAll(code, [
    {
      pattern:
        /const argsProxyFor = \(capturedArgs, type\) => \{\s*const \{\s*named,\s*positional\s*\} = capturedArgs;/,
      replacement: (m) =>
        `${helper}${m}\n` +
        `  if (__emberGtsSsrState.active) {\n` +
        `    return {\n` +
        `      named: new Proxy(named, __SSR_NAMED_HANDLER),\n` +
        `      positional: positional.length === 0 ? __SSR_EMPTY_POS : new Proxy([], new PositionalArgsProxy(positional)),\n` +
        `    };\n` +
        `  }`,
    },
  ]);

  return patched ? `${STATE_IMPORT}${patched}` : null;
}

function patchIteratorRef(code: string): string | null {
  const patched = applyAll(code, [
    {
      pattern: /let keyFor = makeKeyFor\(key\);/,
      replacement: 'let keyFor = __emberGtsSsrState.active ? __SSR_NOOP_KEY : makeKeyFor(key);',
    },
  ]);

  return patched ? `${STATE_IMPORT}const __SSR_NOOP_KEY = (_, i) => i;\n${patched}` : null;
}

function patchUpdateWithCalls(code: string): string {
  return code.replace(/(return )?vm\.updateWith\(new /g, (_, ret) =>
    ret ? 'if (vm.env.isInteractive) return vm.updateWith(new ' : 'if (vm.env.isInteractive) vm.updateWith(new ',
  );
}

function patchRenderVm(code: string): string | null {
  const patched = applyAll(code, [
    {
      pattern: /registerDestructor\(this, \(\) => clear\(this\.bounds\)\);/,
      replacement: 'if (env.isInteractive) registerDestructor(this, () => clear(this.bounds));',
    },
    {
      pattern: /beginCacheGroup\(name\)\s*\{/,
      replacement: (m) => `${m}\n    if (!this.env.isInteractive) return;`,
    },
    {
      pattern: /commitCacheGroup\(\)\s*\{/,
      replacement: (m) => `${m}\n    if (!this.env.isInteractive) return;`,
    },
    {
      pattern: /\benter\(args\)\s*\{/,
      replacement: (m) => `${m}\n    if (!this.env.isInteractive) { this.#tree.pushResettableBlock(); return; }`,
    },
    {
      pattern: /enterItem\(\{\s*key,\s*value,\s*memo\s*\}\)\s*\{/,
      replacement: (m) =>
        `${m}\n` +
        `    if (!this.env.isInteractive) {\n` +
        `      this.stack.push(__ssrCreateUnboundRef(value));\n` +
        `      this.stack.push(__ssrCreateUnboundRef(memo));\n` +
        `      this.#tree.pushResettableBlock();\n` +
        `      return null;\n` +
        `    }`,
    },
    {
      pattern: /registerItem\(opcode\)\s*\{/,
      replacement: (m) => `${m}\n    if (!this.env.isInteractive) return;`,
    },
    {
      pattern: /enterList\(iterableRef, offset\)\s*\{/,
      replacement: (m) =>
        `${m}\n    if (!this.env.isInteractive) { this.#tree.pushBlockList(__SSR_EMPTY_UPDATING); return; }`,
    },
    {
      pattern: /\bexit\(\)\s*\{/,
      replacement: (m) => `${m}\n    if (!this.env.isInteractive) { this.#tree.popBlock(); return; }`,
    },
    {
      pattern: /exitList\(\)\s*\{/,
      replacement: (m) => `${m}\n    if (!this.env.isInteractive) { this.#tree.popBlock(); return; }`,
    },
    {
      pattern: /updateWith\(opcode\)\s*\{/,
      replacement: (m) => `${m}\n    if (!this.env.isInteractive) return;`,
    },
    {
      pattern:
        /_execute\(initialize\)\s*\{\s*if \(initialize\) initialize\(this\);\s*let result;\s*do result = this\.next\(\); while \(!result\.done\);\s*return result\.value;\s*\}/,
      replacement:
        `_execute(initialize) {\n` +
        `    const prev = __emberGtsSsrState.active;\n` +
        `    if (!this.env.isInteractive) {\n` +
        `      if (!prev) __emberGtsSsrState.generation++;\n` +
        `      __emberGtsSsrState.active = true;\n` +
        `    }\n` +
        `    try {\n` +
        `      if (initialize) initialize(this);\n` +
        `      let lowlevel = this.lowlevel;\n` +
        `      let opcode;\n` +
        `      while ((opcode = lowlevel.nextStatement()) !== null) {\n` +
        `        lowlevel.evaluateOuter(opcode, this);\n` +
        `      }\n` +
        `      this.stack.reset();\n` +
        `      return new RenderResultImpl(this.env, this.popUpdating(), this.#tree.popBlock(), this.#stacks.drop);\n` +
        `    } finally {\n` +
        `      __emberGtsSsrState.active = prev;\n` +
        `    }\n` +
        `  }`,
    },
  ]);

  if (!patched) {
    return null;
  }

  const header =
    `${STATE_IMPORT}` +
    `import { createUnboundRef as __ssrCreateUnboundRef } from '../@glimmer/reference/index.js';\n` +
    `const __SSR_EMPTY_UPDATING = [];\n`;

  return `${header}${patchUpdateWithCalls(patched)}`;
}

/**
 * Applies the experimental non-tracking SSR transform to a single `ember-source` module. Returns `null` if the module
 * is not one of the targeted Glimmer modules or if its signatures do not match (safe fallback).
 */
export function transformNonTrackingSsr(code: string): string | null {
  if (
    code.includes('function beginTrackFrame(') &&
    code.includes('function endTrackFrame(') &&
    code.includes('function getValue(')
  ) {
    return patchValidator(code);
  }

  if (code.includes('function valueForRef(') && code.includes('function childRefFor(')) {
    return patchReference(code);
  }

  if (code.includes('const argsProxyFor =') && code.includes('class NamedArgsProxy')) {
    return patchArgsProxy(code);
  }

  if (code.includes('function createIteratorRef(') && code.includes('function createIteratorItemRef(')) {
    return patchIteratorRef(code);
  }

  if (code.includes('beginCacheGroup(') && code.includes('enterItem(') && code.includes('_execute(initialize)')) {
    return patchRenderVm(code);
  }

  if (code.includes('vm.updateWith(new ')) {
    const next = patchUpdateWithCalls(code);
    return next === code ? null : next;
  }

  return null;
}

/** Vite plugin that injects non-tracking / non-updating SSR mode into `ember-source` for SSR transforms only. */
export function nonTrackingSsrPlugin(getEmberRoot: () => string | undefined): Plugin {
  return {
    name: 'ember-gts:non-tracking-ssr',

    resolveId(source) {
      if (source === VIRTUAL_SSR_STATE_ID) {
        return RESOLVED_VIRTUAL_SSR_STATE_ID;
      }

      return null;
    },

    load(id) {
      if (id === RESOLVED_VIRTUAL_SSR_STATE_ID) {
        return VIRTUAL_SSR_STATE_CODE;
      }

      return null;
    },

    transform(code, id, options) {
      if (!options?.ssr) {
        return null;
      }

      const emberRoot = getEmberRoot();

      if (!emberRoot) {
        return null;
      }

      const normalizedRoot = `${emberRoot.replaceAll('\\', '/')}/dist/`;
      const file = (id.split('?')[0] ?? id).replaceAll('\\', '/');

      if (!file.startsWith(normalizedRoot)) {
        return null;
      }

      const transformed = transformNonTrackingSsr(code);
      return transformed === null ? null : { code: transformed, map: null };
    },
  };
}
