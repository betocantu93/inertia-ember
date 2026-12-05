// Runtime support for opt-in `experimental.compileSsr`: executes AOT-compiled SSR render functions emitted by
// `inertia-ember/vite` directly into a string buffer, emitting exact `fastSsr()` (`<!--%+i:0%-->`) markup and
// falling back transparently to Glimmer's `StreamSerializeBuilder` whenever an uncompiled component or unsupported
// dynamic case is encountered.
import { destroy } from '@ember/destroyable';
import { run } from '@ember/runloop';
import { getInternalComponentManager } from '@glimmer/manager';

import InertiaApp, { type InertiaAppSignature, resolveServerAppTree, type ServerAppNode } from '../components/app.gts';
import type { RenderedComponent } from '../server.ts';
import { setServerRendering } from './environment.ts';
import { escapeAttr, escapeHead, escapeText, isSafeString, sanitizeValue } from './ssr-builder.ts';

export const COMPILED_SSR = Symbol.for('inertia-ember.compiled-ssr');

const FALLBACK_SENTINEL = Object.freeze({ fallback: true });
const EMPTY_POSITIONAL: readonly unknown[] = Object.freeze([]);

interface ComponentManagerDelegate {
  capabilities?: { destructor?: boolean };
  createComponent(definition: object, args: { named: Record<string, unknown>; positional: readonly unknown[] }): object;
  getContext(instance: object): unknown;
  destroyComponent?(instance: object): void;
}

interface InternalCustomManager {
  getDelegateFor?(owner: object): ComponentManagerDelegate;
}

export interface DestroyableRecord {
  instance: object;
  delegate: ComponentManagerDelegate;
}

export interface SsrOut {
  /** Output HTML buffer. */
  h: string;
  /** Collected `<Head>` tag lists (one entry per `<Head>` rendered). */
  heads: string[][];
  /** 1 if the previous emitted node in the current element was a non-empty text node, else 0. */
  t: number;
  /** Class component instances created during this render (destroyed in `finally`). */
  d: DestroyableRecord[];
}

export interface CompiledSsrBlocks {
  default?: (out: SsrOut) => void;
}

export type CompiledSsrRenderFn = (
  ctx: unknown,
  args: Record<string, unknown>,
  out: SsrOut,
  owner: object,
  blocks?: CompiledSsrBlocks,
) => void;

export interface CompiledSsrEntry {
  kind: 'class' | 'toc';
  render: CompiledSsrRenderFn;
}

function getCompiledEntry(component: unknown): CompiledSsrEntry | undefined {
  if (!component || (typeof component !== 'function' && typeof component !== 'object')) {
    return undefined;
  }

  return (component as Record<symbol, CompiledSsrEntry | undefined>)[COMPILED_SSR];
}

function bailout(): never {
  throw FALLBACK_SENTINEL;
}

function ea(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  if (typeof value === 'number') {
    return `${value}`;
  }

  if (typeof value === 'string') {
    return escapeAttr(value);
  }

  if (isSafeString(value)) {
    return escapeAttr(value.toHTML());
  }

  return escapeAttr(String(value));
}

function et(value: unknown): string {
  if (typeof value === 'number') {
    return `${value}`;
  }

  return escapeText(typeof value === 'string' ? value : String(value));
}

/**
 * Emits a dynamic interpolation when statically known to be surrounded by non-text nodes (e.g. `<a>{{item.title}}</a>`).
 * Returns the serialized HTML fragment directly so callers can inline it in a single string concatenation.
 */
function tv(value: unknown): string {
  if (value === null || value === undefined || value === '') {
    return '<!--% %-->';
  }

  if (typeof value === 'number') {
    return `${value}`;
  }

  if (typeof value === 'string') {
    return escapeText(value);
  }

  if (isSafeString(value)) {
    const html = value.toHTML();
    return html === '' ? '<!--%glmr%--><!--% %--><!--%glmr%-->' : `<!--%glmr%-->${html}<!--%glmr%-->`;
  }

  const str = String(value);
  return str === '' ? '<!--% %-->' : escapeText(str);
}

/** Emits a dynamic interpolation respecting and updating `out.t` for adjacent-text `<!--%|%-->` separation. */
function t(out: SsrOut, value: unknown): void {
  if (value === null || value === undefined || value === '') {
    out.h += '<!--% %-->';
    out.t = 0;
    return;
  }

  if (typeof value === 'number') {
    out.h += out.t === 1 ? `<!--%|%-->${value}` : `${value}`;
    out.t = 1;
    return;
  }

  if (typeof value === 'string') {
    out.h += out.t === 1 ? `<!--%|%-->${escapeText(value)}` : escapeText(value);
    out.t = 1;
    return;
  }

  if (isSafeString(value)) {
    const html = value.toHTML();
    out.h += html === '' ? '<!--%glmr%--><!--% %--><!--%glmr%-->' : `<!--%glmr%-->${html}<!--%glmr%-->`;
    out.t = 0;
    return;
  }

  const str = String(value);

  if (str === '') {
    out.h += '<!--% %-->';
    out.t = 0;
    return;
  }

  out.h += out.t === 1 ? `<!--%|%-->${escapeText(str)}` : escapeText(str);
  out.t = 1;
}

/** Emits a dynamic interpolation inside raw `<script>` or `<style>` elements (no escaping, no markers). */
function tRaw(out: SsrOut, value: unknown): void {
  if (value === null || value === undefined) {
    return;
  }

  out.h += isSafeString(value) ? value.toHTML() : String(value);
}

/** Emits a dynamic interpolation inside `<title>` (escaped text, no comment markers). */
function tTitle(out: SsrOut, value: unknown): void {
  if (value === null || value === undefined) {
    return;
  }

  out.h += isSafeString(value) ? value.toHTML() : escapeText(String(value));
}

/** Emits a dynamic interpolation directly inside `<table>` (wraps SafeString `<tr>` in `<tbody>`). */
function tTable(out: SsrOut, value: unknown): void {
  if (isSafeString(value)) {
    let html = value.toHTML();
    const openIndex = html.indexOf('<');

    if (openIndex > -1 && html.slice(openIndex + 1, openIndex + 3).toLowerCase() === 'tr') {
      html = `<tbody>${html}</tbody>`;
    }

    out.h += html === '' ? '<!--%glmr%--><!--% %--><!--%glmr%-->' : `<!--%glmr%-->${html}<!--%glmr%-->`;
    out.t = 0;
    return;
  }

  t(out, value);
}

function attr(tagUpper: string, name: string, value: unknown): string {
  const normalized = sanitizeValue(tagUpper, name, value, false);

  if (normalized === null) {
    return '';
  }

  return normalized ? ` ${name}="${escapeAttr(normalized)}"` : ` ${name}`;
}

function linkHref(value: unknown): string {
  if (typeof value === 'string' || value === undefined) {
    return attr('A', 'href', value ?? '');
  }

  bailout();
}

function bool(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length !== 0;
  }

  if (isSafeString(value)) {
    return Boolean(value.toHTML());
  }

  return Boolean(value);
}

function each(value: unknown): unknown[] {
  if (Array.isArray(value)) {
    return value;
  }

  if (value === null || value === undefined) {
    return [];
  }

  if (typeof value === 'object' && typeof (value as Iterable<unknown>)[Symbol.iterator] === 'function') {
    return Array.from(value as Iterable<unknown>);
  }

  bailout();
}

function headChild(tags: string[], rawHtml: string, headKey: string | null, hasInertia: boolean): void {
  if (hasInertia) {
    tags.push(rawHtml);
    return;
  }

  const closeIdx = rawHtml.indexOf('>');
  const opening = rawHtml.slice(0, closeIdx);
  const rest = rawHtml.slice(closeIdx);
  const attribute = ` data-inertia="${escapeHead(headKey ?? '')}"`;
  const withoutKey = headKey === null ? opening : opening.replace(/ head-key(?:="[^"]*")?/, '');

  tags.push(
    withoutKey.endsWith('/') ? `${withoutKey.slice(0, -1)}${attribute}/${rest}` : `${withoutKey}${attribute}${rest}`,
  );
}

function head(out: SsrOut, title: unknown, renderChildren?: (tags: string[]) => void): void {
  const titleAttr = attr('INERTIA-HEAD', 'data-title', title);
  out.h += `<inertia-head hidden${titleAttr}>`;
  out.t = 0;

  const tags: string[] = [];

  if (renderChildren) {
    renderChildren(tags);
  }

  out.h += '</inertia-head>';
  out.t = 0;

  const titleStr = sanitizeValue('INERTIA-HEAD', 'data-title', title, false);

  if (titleStr && !tags.some((item) => item.startsWith('<title'))) {
    tags.push(`<title data-inertia="">${escapeHead(titleStr)}</title>`);
  }

  out.heads.push(tags);
}

function invoke(
  component: unknown,
  args: Record<string, unknown>,
  out: SsrOut,
  owner: object,
  defaultBlock?: (out: SsrOut) => void,
): void {
  const entry = getCompiledEntry(component);

  if (!entry) {
    bailout();
  }

  const blocks = defaultBlock ? { default: defaultBlock } : undefined;

  if (entry.kind === 'class') {
    const manager = getInternalComponentManager(component as object, true) as InternalCustomManager | null;

    if (!manager || typeof manager.getDelegateFor !== 'function') {
      bailout();
    }

    const delegate = manager.getDelegateFor(owner);
    const instance = delegate.createComponent(component as object, { named: args, positional: EMPTY_POSITIONAL });
    out.d.push({ instance, delegate });
    entry.render(delegate.getContext(instance), args, out, owner, blocks);
  } else {
    entry.render(null, args, out, owner, blocks);
  }
}

function attach<T extends object>(component: T, kind: 'class' | 'toc', render: CompiledSsrRenderFn): T {
  Object.defineProperty(component, COMPILED_SSR, {
    value: { kind, render } satisfies CompiledSsrEntry,
    configurable: true,
  });

  return component;
}

/** Compact runtime helper namespace imported by `experimental.compileSsr` SSR builds. */
export const __ssr = {
  attach,
  attr,
  bailout,
  bool,
  ea,
  each,
  et,
  head,
  headChild,
  invoke,
  linkHref,
  t,
  tRaw,
  tTable,
  tTitle,
  tv,
};

function allNodesCompiled(node: ServerAppNode | null): boolean {
  let cur = node;

  while (cur) {
    if (!getCompiledEntry(cur.component)) {
      return false;
    }

    cur = cur.child ?? null;
  }

  return true;
}

function renderAppNode(node: ServerAppNode, out: SsrOut, owner: object): void {
  if (node.child) {
    const child = node.child;
    invoke(node.component, { props: node.props, name: node.name }, out, owner, (innerOut) => {
      renderAppNode(child, innerOut, owner);
    });
  } else {
    invoke(node.component, { props: node.props }, out, owner);
  }
}

/**
 * Attempts to render `component` directly via AOT-compiled SSR functions. Returns `null` if the component (or any
 * nested child / layout) is not compiled or triggers a runtime bailout so the caller falls back cleanly to Glimmer.
 */
export function tryRenderCompiled(
  component: object,
  args: Record<string, unknown>,
  owner: object,
): RenderedComponent | null {
  const isApp = component === (InertiaApp as unknown as object);
  let appTree: ServerAppNode | null = null;

  if (isApp) {
    appTree = resolveServerAppTree(args as unknown as InertiaAppSignature['Args']);

    if (!allNodesCompiled(appTree)) {
      return null;
    }
  } else if (!getCompiledEntry(component)) {
    return null;
  }

  const out: SsrOut = { h: '<!--%+i:0%-->', heads: [], t: 0, d: [] };

  setServerRendering(true);

  try {
    if (isApp) {
      if (appTree) {
        renderAppNode(appTree, out, owner);
      }
    } else {
      invoke(component, args, out, owner);
    }

    if (out.h.length === 13) {
      out.h += '<!---->';
    }

    out.h += '<!--%-i:0%-->';
    return { body: out.h, heads: out.heads };
  } catch (error) {
    if (error === FALLBACK_SENTINEL) {
      return null;
    }

    throw error;
  } finally {
    setServerRendering(false);

    if (out.d.length > 0) {
      run(() => {
        for (let i = 0; i < out.d.length; i++) {
          const { instance, delegate } = out.d[i]!;
          if (delegate.capabilities?.destructor && delegate.destroyComponent) {
            delegate.destroyComponent(instance);
          }
          destroy(instance);
        }
      });
    }
  }
}
