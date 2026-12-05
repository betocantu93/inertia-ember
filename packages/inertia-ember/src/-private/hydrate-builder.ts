import { ConcreteBounds, CursorImpl, NewTreeBuilder, RemoteBlock } from '@glimmer/runtime';

import type { Builder } from './renderer.ts';

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const COMMENT_NODE = 8;
const NS_SVG = 'http://www.w3.org/2000/svg';
const COMPACT_ROOT_OPEN = '%+i:0%';
const COMPACT_ROOT_CLOSE = '%-i:0%';
const GLIMMER_ROOT_OPEN = '%+b:0%';
const GLIMMER_ROOT_CLOSE = '%-b:0%';

function isRootOpenValue(value: string | null): boolean {
  return value === COMPACT_ROOT_OPEN || value === GLIMMER_ROOT_OPEN;
}

function isRootCloseValue(value: string | null): boolean {
  return value === COMPACT_ROOT_CLOSE || value === GLIMMER_ROOT_CLOSE;
}

function isSameNodeType(candidate: Element, tag: string): boolean {
  if (candidate.namespaceURI === NS_SVG) {
    return candidate.tagName === tag;
  }

  return candidate.tagName === tag.toUpperCase();
}

function isLegacyOpenBlock(node: Node): boolean {
  return node.nodeType === COMMENT_NODE && (node.nodeValue?.startsWith('%+b:') ?? false);
}

function isLegacyCloseBlock(node: Node): boolean {
  return node.nodeType === COMMENT_NODE && (node.nodeValue?.startsWith('%-b:') ?? false);
}

function isInternalMarker(value: string | null): boolean {
  return (
    value === COMPACT_ROOT_OPEN ||
    value === COMPACT_ROOT_CLOSE ||
    value === GLIMMER_ROOT_OPEN ||
    value === GLIMMER_ROOT_CLOSE ||
    value === '%glmr%' ||
    value === '%|%' ||
    value === '% %' ||
    (value !== null && (value.startsWith('%+b:') || value.startsWith('%-b:')))
  );
}

interface HydrateCursor extends CursorImpl {
  candidate: Node | null;
  injectedOmittedNode: boolean;
}

class HydratingCursor extends CursorImpl implements HydrateCursor {
  candidate: Node | null = null;
  injectedOmittedNode = false;
}

/**
 * Fast Glimmer rehydration TreeBuilder paired with `ssrBuilder`.
 *
 * Avoids two major bottlenecks in Glimmer's default `RehydrateTree`:
 * 1. No per-block `<!--%+b:N%-->` / `<!--%-b:N%-->` comment nodes (only the single root marker pair), eliminating
 *    thousands of HTML comments and live-DOM `removeChild` mutations during hydration.
 * 2. Never touches `[].slice.call(element.attributes)` (which forces Blink to materialize C++ `Attr` DOM nodes on
 *    every element); reconciles attributes via `getAttribute()` + `attributes.length` and only calls
 *    `getAttributeNames()` when an element actually has unexpected extra attributes to remove.
 */
// `@glimmer/runtime`'s TypeScript declarations mark `NewTreeBuilder` internals as private; subclassing it at runtime
// is the same private Ember/Glimmer hook `RehydrateTree` uses and is guarded by `tests/hydration.test.gts`.
const BaseTreeBuilder = NewTreeBuilder as unknown as {
  new (
    env: unknown,
    parentNode: Element,
    nextSibling: Node | null,
  ): {
    dom: {
      createTextNode(text: string): Text;
      insertBefore(parent: Node, node: Node, reference: Node | null): void;
    };
    element: Element;
    constructing: Element | null;
    cursors: { current: HydrateCursor | null; push(cursor: HydrateCursor): void; pop(): HydrateCursor | null };
    initialize(): unknown;
    pushElement(element: Element, nextSibling?: Node | null): void;
    popElement(): void;
    pushBlock(block: unknown, isRemote?: boolean): unknown;
    __openBlock(): void;
    __closeBlock(): void;
    __openElement(tag: string): Element;
    __setAttribute(name: string, value: string, namespace: string | null): void;
    __setProperty(name: string, value: unknown): void;
    setStaticAttribute(name: string, value: string, namespace: string | null): void;
    __flushElement(parent: Element, constructing: Element): void;
    willCloseElement(): void;
    __appendText(text: string): Text;
    __appendComment(text: string): Comment;
    __appendHTML(html: string): ConcreteBounds;
    __appendNode(node: Node): Node;
    __pushRemoteElement(element: Element, cursorId: string, insertBefore?: Node | null): unknown;
  };
};

class FastHydrateBuilder extends BaseTreeBuilder {
  // Declared without an initializer because `super()` calls `pushElement()` before subclass fields run.
  declare private _cursor: HydrateCursor | null;
  #blockDepth = 0;
  #hydratingElement = false;
  #hydratingSvg = false;
  #seenAttrs: string[] = [];
  #seenCount = 0;

  constructor(env: unknown, parentNode: Element, nextSibling: Node | null) {
    super(env, parentNode, nextSibling);

    if (nextSibling) {
      throw new Error('Rehydration with nextSibling not supported');
    }

    let node: Node | null = parentNode.firstChild;

    while (node !== null) {
      if (node.nodeType === COMMENT_NODE && isRootOpenValue(node.nodeValue)) {
        break;
      }

      node = node.nextSibling;
    }

    if (this._cursor) {
      this._cursor.candidate = node !== null ? this.#remove(node) : null;
    }
  }

  #remove(node: Node): Node | null {
    const next = node.nextSibling;
    node.parentNode?.removeChild(node);
    return next;
  }

  #clearMismatch(candidate: Node | null): void {
    const cursor = this._cursor;
    if (!cursor) {
      return;
    }

    let current = candidate;

    while (current !== null) {
      // Stop before the root closing marker so siblings outside the rendered root are untouched.
      if (current.nodeType === COMMENT_NODE && isRootCloseValue(current.nodeValue)) {
        break;
      }

      current = this.#remove(current);
    }

    cursor.candidate = null;
    cursor.nextSibling = current as never;
  }

  #recordAttr(name: string): void {
    const key = this.#hydratingSvg ? name : name.toLowerCase();
    const seen = this.#seenAttrs;
    const count = this.#seenCount;

    for (let i = 0; i < count; i++) {
      if (seen[i] === key) {
        return;
      }
    }

    seen[count] = key;
    this.#seenCount = count + 1;
  }

  #hasSeenAttr(name: string): boolean {
    const seen = this.#seenAttrs;
    const count = this.#seenCount;

    for (let i = 0; i < count; i++) {
      if (seen[i] === name) {
        return true;
      }
    }

    return false;
  }

  override pushElement(element: Element, nextSibling: Node | null = null): void {
    const cursor = new HydratingCursor(element as never, nextSibling as never);
    const parent = this._cursor ?? null;

    if (parent !== null && parent.candidate !== null) {
      cursor.candidate = element.firstChild;
      parent.candidate = element.nextSibling;
    }

    this.cursors.push(cursor);
    this._cursor = cursor;
  }

  override popElement(): void {
    super.popElement();
    this._cursor = this.cursors.current;
  }

  override __openBlock(): void {
    this.#blockDepth++;
    const cursor = this._cursor;
    const c = cursor ? cursor.candidate : null;

    if (c !== null && c.nodeType === COMMENT_NODE && isLegacyOpenBlock(c)) {
      cursor!.candidate = this.#remove(c);
    }
  }

  override __closeBlock(): void {
    const depth = --this.#blockDepth;
    const cursor = this._cursor;

    if (!cursor) {
      return;
    }

    if (depth === 0) {
      let c = cursor.candidate ?? (cursor.nextSibling as unknown as Node | null);

      while (c !== null) {
        const isEnd = c.nodeType === COMMENT_NODE && isRootCloseValue(c.nodeValue);
        c = this.#remove(c);

        if (isEnd) {
          break;
        }
      }

      cursor.candidate = null;
      cursor.nextSibling = null;
      return;
    }

    const c = cursor.candidate;

    if (c !== null && c.nodeType === COMMENT_NODE && isLegacyCloseBlock(c)) {
      cursor.candidate = this.#remove(c);
    }
  }

  override __openElement(tag: string): Element {
    const cursor = this._cursor;
    const c = cursor ? cursor.candidate : null;

    if (cursor && cursor.injectedOmittedNode && tag !== 'tr' && tag !== 'TR') {
      if (c !== null) {
        this.#clearMismatch(c);
      }

      this.popElement();
      return this.__openElement(tag);
    }

    if (c !== null) {
      if (c.nodeType === ELEMENT_NODE && isSameNodeType(c as Element, tag)) {
        this.#hydratingElement = true;
        this.#hydratingSvg = (c as Element).namespaceURI === NS_SVG;
        this.#seenCount = 0;
        return c as Element;
      }

      if (c.nodeType === ELEMENT_NODE && (c as Element).tagName === 'TBODY' && (tag === 'tr' || tag === 'TR')) {
        this.pushElement(c as Element, null);
        this._cursor!.injectedOmittedNode = true;
        return this.__openElement(tag);
      }

      this.#clearMismatch(c);
    }

    this.#hydratingElement = false;
    return super.__openElement(tag);
  }

  override setStaticAttribute(name: string, value: string, namespace: string | null): void {
    if (this.#hydratingElement) {
      const el = this.constructing!;
      this.#recordAttr(name);
      const existing = namespace ? el.getAttributeNS(namespace, name) : el.getAttribute(name);

      if (existing !== value) {
        if (namespace) {
          el.setAttributeNS(namespace, name, value);
        } else {
          el.setAttribute(name, value);
        }
      }

      return;
    }

    super.setStaticAttribute(name, value, namespace);
  }

  override __setAttribute(name: string, value: string, namespace: string | null): void {
    if (this.#hydratingElement) {
      const el = this.constructing!;
      this.#recordAttr(name);
      const existing = namespace ? el.getAttributeNS(namespace, name) : el.getAttribute(name);

      if (existing !== value) {
        if (namespace) {
          el.setAttributeNS(namespace, name, value);
        } else {
          el.setAttribute(name, value);
        }
      }

      return;
    }

    super.__setAttribute(name, value, namespace);
  }

  override __setProperty(name: string, value: unknown): void {
    if (this.#hydratingElement) {
      const el = this.constructing!;
      const existing = el.getAttribute(name);

      if (existing !== null) {
        this.#recordAttr(name);

        if (value === true) {
          if (existing !== '' && existing.toLowerCase() !== name.toLowerCase()) {
            el.setAttribute(name, '');
          }
        } else {
          const str = String(value);
          if (existing !== str) {
            el.setAttribute(name, str);
          }
        }

        return;
      }

      super.__setProperty(name, value);

      if (el.hasAttribute(name)) {
        this.#recordAttr(name);
      }

      return;
    }

    super.__setProperty(name, value);
  }

  override __flushElement(parent: Element, constructing: Element): void {
    if (this.#hydratingElement) {
      this.#hydratingElement = false;

      // `attributes.length` does not materialize Blink `Attr` DOM nodes; only inspect names if extra SSR attrs exist.
      if (constructing.attributes.length > this.#seenCount) {
        const names = constructing.getAttributeNames();

        for (let i = 0; i < names.length; i++) {
          const attrName = names[i]!;
          if (!this.#hasSeenAttr(attrName)) {
            constructing.removeAttribute(attrName);
          }
        }
      }

      return;
    }

    super.__flushElement(parent, constructing);
  }

  override willCloseElement(): void {
    const cursor = this._cursor;

    if (cursor && cursor.candidate !== null) {
      this.#clearMismatch(cursor.candidate);
    }

    if (cursor && cursor.injectedOmittedNode) {
      this.popElement();
    }

    super.willCloseElement();
  }

  override __appendText(string: string): Text {
    const cursor = this._cursor;
    const c = cursor ? cursor.candidate : null;

    if (c !== null) {
      if (c.nodeType === TEXT_NODE) {
        if (c.nodeValue !== string) {
          c.nodeValue = string;
        }

        cursor!.candidate = c.nextSibling;
        return c as Text;
      }

      if (c.nodeType === COMMENT_NODE) {
        const val = c.nodeValue;

        if (val === '%|%') {
          cursor!.candidate = this.#remove(c);
          return this.__appendText(string);
        }

        if (val === '% %' && string === '') {
          const next = this.#remove(c);
          const text = this.dom.createTextNode('');
          this.dom.insertBefore(this.element, text, next);
          cursor!.candidate = next;
          return text;
        }
      }

      this.#clearMismatch(c);
    }

    return super.__appendText(string);
  }

  override __appendComment(string: string): Comment {
    const cursor = this._cursor;
    const c = cursor ? cursor.candidate : null;

    if (c !== null) {
      if (c.nodeType === COMMENT_NODE) {
        if (c.nodeValue === string) {
          cursor!.candidate = c.nextSibling;
          return c as Comment;
        }

        if (!isInternalMarker(c.nodeValue)) {
          c.nodeValue = string;
          cursor!.candidate = c.nextSibling;
          return c as Comment;
        }
      }

      this.#clearMismatch(c);
    }

    return super.__appendComment(string);
  }

  override __appendNode(node: Node): Node {
    const cursor = this._cursor;
    const c = cursor ? cursor.candidate : null;

    if (c !== null) {
      cursor!.candidate = c.nextSibling;
      return c;
    }

    return super.__appendNode(node);
  }

  override __appendHTML(html: string): ConcreteBounds {
    const cursor = this._cursor;
    const c = cursor ? cursor.candidate : null;

    if (c !== null) {
      if (c.nodeType === COMMENT_NODE && c.nodeValue === '%glmr%') {
        let last = c.nextSibling;

        while (last !== null && !(last.nodeType === COMMENT_NODE && last.nodeValue === '%glmr%')) {
          last = last.nextSibling;
        }

        if (last !== null) {
          const firstChild = c.nextSibling!;
          const lastChild = last.previousSibling!;
          const afterLast = last.nextSibling;

          this.#remove(c);
          this.#remove(last);
          cursor!.candidate = afterLast;

          if (firstChild === lastChild && firstChild.nodeType === COMMENT_NODE && firstChild.nodeValue === '% %') {
            firstChild.nodeValue = '';
            return new ConcreteBounds(this.element as never, firstChild as never, firstChild as never);
          }

          return new ConcreteBounds(this.element as never, firstChild as never, lastChild as never);
        }
      }

      this.#clearMismatch(c);
    }

    return super.__appendHTML(html);
  }

  override __pushRemoteElement(element: Element, cursorId: string, insertBefore?: Node | null): unknown {
    const marker = element.querySelector(`script[glmr="${cursorId}"]`);

    if (insertBefore === undefined) {
      while (element.firstChild !== null && element.firstChild !== marker) {
        this.#remove(element.firstChild);
      }

      insertBefore = null;
    }

    const cursor = new HydratingCursor(element as never, null);
    this.cursors.push(cursor);
    this._cursor = cursor;

    if (marker === null) {
      cursor.candidate = null;
      cursor.nextSibling = insertBefore as never;
    } else {
      cursor.candidate = this.#remove(marker);
    }

    const block = new RemoteBlock(element as never);
    return this.pushBlock(block, true);
  }
}

export const hydrateBuilder = ((env: unknown, cursor: { element: Element; nextSibling: Node | null }) =>
  new FastHydrateBuilder(env, cursor.element, cursor.nextSibling).initialize()) as unknown as Builder;
