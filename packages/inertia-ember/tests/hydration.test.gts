import { tracked } from '@glimmer/tracking';
import { serializeBuilder } from '@glimmer/node';
import { isSerializationFirstNode } from '@glimmer/runtime';
import { run } from '@ember/runloop';
import { trustHTML } from '@ember/template';
import type { TOC } from '@ember/component/template-only';
import type { Page as InertiaPage } from '@inertiajs/core';
import createDocument from '@simple-dom/document';
import HTMLSerializer from '@simple-dom/serializer';
import voidMap from '@simple-dom/void-map';
import { describe, expect, it, vi } from 'vitest';

import { renderWith } from '../src/-private/renderer.ts';
import { fastHydration } from '../src/experimental.ts';
import { fastSsr, renderToString as fastRenderToString } from '../src/experimental-server.ts';
import { createInertiaApp, Head, Link, type PageRenderer, WhenMounted } from '../src/index.ts';
import { renderToString as standardRenderToString } from '../src/server.ts';

if (typeof globalThis.Element === 'undefined') {
  (globalThis as { Element?: unknown }).Element = class Element {};
}

const Greeting: TOC<{ Args: { name?: string } }> = <template>
  <h1>Hola {{@name}}</h1>{{#if @name}}<p>con nombre</p>{{/if}}
</template>;

// Minimal HTML parser into a simple-dom tree so hydration tests can parse real SSR HTML in Node
// and verify DOM node reuse, marker cleanup, mismatch recovery, and post-hydration tracked updates.
const SVG_NS = 'http://www.w3.org/2000/svg';
const VOID = new Set(Object.keys(voidMap).map((k) => k.toLowerCase()));

function patchElement(el: Record<string, unknown>) {
  if (typeof el.getAttributeNames !== 'function') {
    el.getAttributeNames = function (this: { attributes: Array<{ name: string; specified: boolean }> }) {
      return this.attributes.filter((a) => a.specified).map((a) => a.name);
    };
  }
  if (typeof el.hasAttribute !== 'function') {
    el.hasAttribute = function (this: { getAttribute(name: string): string | null }, name: string) {
      return this.getAttribute(name) !== null;
    };
  }
  return el;
}

function unescapeHtml(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseIntoRoot(html: string) {
  const doc = createDocument();
  const root = patchElement(doc.createElement('div') as unknown as Record<string, unknown>);
  const stack: Array<{ node: ReturnType<typeof doc.createElement>; svg: boolean }> = [
    { node: root as unknown as ReturnType<typeof doc.createElement>, svg: false },
  ];
  let pos = 0;

  while (pos < html.length) {
    const parent = stack[stack.length - 1]!;

    if (html.startsWith('<!--', pos)) {
      const end = html.indexOf('-->', pos + 4);
      parent.node.appendChild(doc.createComment(html.slice(pos + 4, end)));
      pos = end + 3;
      continue;
    }

    if (html.startsWith('</', pos)) {
      const end = html.indexOf('>', pos + 2);
      stack.pop();
      pos = end + 1;
      continue;
    }

    if (html[pos] === '<') {
      const end = html.indexOf('>', pos + 1);
      const raw = html.slice(pos + 1, end);
      const match = /^([^\s/]+)([\s\S]*)$/.exec(raw)!;
      const tag = match[1]!;
      const attrStr = match[2] ?? '';
      const isSvg = parent.svg || tag === 'svg';
      const el = isSvg ? doc.createElementNS(SVG_NS as never, tag) : doc.createElement(tag);
      patchElement(el as unknown as Record<string, unknown>);

      const attrRe = /([^\s=/>]+)(?:="([^"]*)")?/g;
      let m: RegExpExecArray | null;
      while ((m = attrRe.exec(attrStr)) !== null) {
        el.setAttribute(m[1]!, m[2] !== undefined ? unescapeHtml(m[2]) : '');
      }

      parent.node.appendChild(el);
      if (isSvg || !VOID.has(tag.toLowerCase())) {
        stack.push({ node: el, svg: isSvg && tag !== 'foreignObject' });
      }
      pos = end + 1;
      continue;
    }

    const next = html.indexOf('<', pos);
    const textEnd = next === -1 ? html.length : next;
    parent.node.appendChild(doc.createTextNode(unescapeHtml(html.slice(pos, textEnd))));
    pos = textEnd;
  }

  return { doc, root: root as unknown as ReturnType<typeof doc.createElement> };
}

function serialize(root: ReturnType<ReturnType<typeof createDocument>['createElement']>): string {
  return new HTMLSerializer(voidMap).serializeChildren(root).replace(/ data-inertia-link/g, '');
}

// renderWith reaches into private Ember API (`@ember/-internals/glimmer`). If an Ember release changes it, this
// test is the one that says so.
describe('renderWith (private Renderer API)', () => {
  it('serializes with standard Glimmer rehydration markers by default', () => {
    const document = createDocument();
    const root = document.createElement('div');

    const result = renderWith(serializeBuilder, Greeting, {
      into: root as unknown as Element,
      args: { name: 'Beto' },
      document: document as unknown as Document,
      env: { isInteractive: false, hasDOM: false },
    });
    const html = new HTMLSerializer(voidMap).serializeChildren(root);
    result.destroy();

    // Block markers around every dynamic part: what Glimmer's rehydrationBuilder walks in the browser.
    expect(html).toBe(
      '<!--%+b:0%--><!--%+b:1%--><h1>Hola <!--%+b:2%-->Beto<!--%-b:2%--></h1>' +
        '<!--%+b:2%--><p>con nombre</p><!--%-b:2%--><!--%-b:1%--><!--%-b:0%-->',
    );
  });
});

describe('experimental fastSsr + fastHydration', () => {
  it('emits compact %+i:0% HTML without per-block comments and reuses existing DOM nodes on hydration', async () => {
    class State {
      @tracked title = 'Items';
      @tracked count = 2;
      @tracked showExtra = false;
      @tracked emptyText = '';
      @tracked items = [
        { id: 1, name: 'One' },
        { id: 2, name: 'Two' },
      ];
    }

    const Page: TOC<{ Args: { state: State } }> = <template>
      <main>
        <h1>{{@state.title}}</h1>
        <p>{{@state.count}} items · {{@state.title}}</p>
        <span class='empty'>{{@state.emptyText}}</span>
        {{#if @state.showExtra}}<em class='extra'>extra</em>{{/if}}
        <ul>
          {{#each @state.items key='id' as |item|}}
            <li><Link @href='/items/{{item.id}}'>{{item.name}}</Link></li>
          {{/each}}
        </ul>
      </main>
    </template>;

    const state = new State();
    const { body, heads } = fastRenderToString(Page, { args: { state } });

    expect(heads).toEqual([]);

    // Compact root markers only — zero per-block comments inside <ul>, and distinct from standard %+b:0%.
    expect(body.startsWith('<!--%+i:0%-->')).toBe(true);
    expect(body.endsWith('<!--%-i:0%-->')).toBe(true);
    expect(body).not.toContain('%+b:');
    expect(body).toContain(
      '<ul><li><a href="/items/1" data-inertia-link>One</a></li><li><a href="/items/2" data-inertia-link>Two</a></li></ul>',
    );

    const { doc, root } = parseIntoRoot(body);
    const leading = root.firstChild as unknown as Comment;
    const strategy = fastHydration();

    // Standard Glimmer ignores %+i:0% (safe fallback), while fastHydration() claims it.
    expect(isSerializationFirstNode(leading as never)).toBe(false);
    expect(strategy.matches(leading)).toBe(true);

    const { builder, renderWith: hydrateWith } = await strategy.load();
    const mainBefore = root.firstChild?.nextSibling; // after <!--%+i:0%-->
    const ulBefore = mainBefore?.lastChild;
    const firstLiBefore = ulBefore?.firstChild;

    const rendered = hydrateWith(builder, Page, {
      into: root as unknown as Element,
      args: { state },
      document: doc as unknown as Document,
      env: { isInteractive: false, hasDOM: true },
    });

    // Root markers removed and original DOM elements reused in place (not recreated).
    expect(root.firstChild).toBe(mainBefore);
    expect(root.firstChild?.lastChild).toBe(ulBefore);
    expect(root.firstChild?.lastChild?.firstChild).toBe(firstLiBefore);
    expect(serialize(root)).toContain(
      '<main><h1>Items</h1><p>2 items · Items</p><span class="empty"></span><!----><ul><li><a href="/items/1">One</a></li><li><a href="/items/2">Two</a></li></ul></main>',
    );

    // Post-hydration tracked mutations update the hydrated bounds cleanly.
    run(() => {
      state.title = 'Updated';
      state.count = 3;
      state.emptyText = 'filled';
      state.showExtra = true;
      state.items = [...state.items, { id: 3, name: 'Three' }];
    });

    expect(serialize(root)).toContain(
      '<main><h1>Updated</h1><p>3 items · Updated</p><span class="empty">filled</span><em class="extra">extra</em><ul><li><a href="/items/1">One</a></li><li><a href="/items/2">Two</a></li><li><a href="/items/3">Three</a></li></ul></main>',
    );

    // Turning {{#if}} back off removes the element cleanly.
    run(() => {
      state.showExtra = false;
    });
    expect(serialize(root)).toContain('<span class="empty">filled</span><!----><ul>');

    run(() => rendered.destroy());
  });

  it('also hydrates standard Glimmer serializeBuilder markup cleanly', async () => {
    const { body } = standardRenderToString(Greeting, { args: { name: 'Beto' } });
    expect(body.startsWith('<!--%+b:0%-->')).toBe(true);

    const { doc, root } = parseIntoRoot(body);
    const strategy = fastHydration();
    expect(strategy.matches(root.firstChild as unknown as Comment)).toBe(true);

    const { builder, renderWith: hydrateWith } = await strategy.load();
    const h1Before = root.firstChild?.nextSibling?.nextSibling; // after <!--%+b:0%--><!--%+b:1%-->

    const rendered = hydrateWith(builder, Greeting, {
      into: root as unknown as Element,
      args: { name: 'Beto' },
      document: doc as unknown as Document,
      env: { isInteractive: false, hasDOM: true },
    });

    expect(root.firstChild).toBe(h1Before);
    expect(serialize(root)).toBe('<h1>Hola Beto</h1><p>con nombre</p>');

    run(() => rendered.destroy());
  });

  it('reconciles <WhenMounted> mismatches and extra SSR attributes cleanly', async () => {
    const Page: TOC<{ Args: { greeting: string } }> = <template>
      <h1>{{@greeting}}</h1>
      <WhenMounted>
        <:default><p class='live'>browser only</p></:default>
        <:fallback><p data-fallback='1'>loading…</p></:fallback>
      </WhenMounted>
      <footer>end</footer>
    </template>;

    const { body } = fastRenderToString(Page, { args: { greeting: 'Hi' } });
    expect(body).toContain('<p data-fallback="1">loading…</p>');
    expect(body).not.toContain('browser only');

    const { doc, root } = parseIntoRoot(body);
    const h1Before = root.firstChild?.nextSibling;
    const { builder, renderWith: hydrateWith } = await fastHydration().load();

    const rendered = hydrateWith(builder, Page, {
      into: root as unknown as Element,
      args: { greeting: 'Hi' },
      document: doc as unknown as Document,
      env: { isInteractive: false, hasDOM: true },
    });

    expect(root.firstChild).toBe(h1Before);
    expect(serialize(root)).toBe('<h1>Hi</h1><p class="live">browser only</p><footer>end</footer>');

    run(() => rendered.destroy());
  });

  it('hydrates trustHTML raw sections, auto-wrapped <tbody>, SVG casing, and sanitizes javascript: URLs', async () => {
    const rich = trustHTML('<strong>bold</strong><em>italic</em>');
    const unsafeHref = 'javascript:alert(1)';
    const Page: TOC<Record<string, never>> = <template>
      <div class='rich'>{{rich}}</div>
      <a href={{unsafeHref}}>bad</a>
      <table><tr><td>cell</td></tr></table>
      <svg viewBox='0 0 10 10'><linearGradient id='g'></linearGradient></svg>
    </template>;

    const { body } = fastRenderToString(Page, {});
    expect(body).toContain('href="unsafe:javascript:alert(1)"');
    expect(body).toContain('<table><tbody><tr><td>cell</td></tr></tbody></table>');
    expect(body).toContain('<svg viewBox="0 0 10 10"><linearGradient id="g"></linearGradient></svg>');

    const { doc, root } = parseIntoRoot(body);
    const richDivBefore = root.firstChild?.nextSibling;
    const { builder, renderWith: hydrateWith } = await fastHydration().load();

    const rendered = hydrateWith(builder, Page, {
      into: root as unknown as Element,
      args: {},
      document: doc as unknown as Document,
      env: { isInteractive: false, hasDOM: true },
    });

    expect(root.firstChild).toBe(richDivBefore);
    expect(serialize(root)).toBe(
      '<div class="rich"><strong>bold</strong><em>italic</em></div>' +
        '<a href="unsafe:javascript:alert(1)">bad</a>' +
        '<table><tbody><tr><td>cell</td></tr></tbody></table>' +
        '<svg viewBox="0 0 10 10"><linearGradient id="g"></linearGradient></svg>',
    );

    run(() => rendered.destroy());
  });

  it('lets createInertiaApp({ experimental: { ssr: fastSsr() } }) override the default SSR renderer and capture <Head>', async () => {
    const Simple: TOC<Record<string, never>> = <template>
      <Head @title='Fast'>
        <meta name='description' content='Direct SSR' head-key='description' />
      </Head>
      <p>fast</p>
    </template>;
    const defaultRender = vi.fn(standardRenderToString);
    const render = (await createInertiaApp({
      resolve: () => Simple,
      experimental: { ssr: fastSsr() },
    })) as PageRenderer;

    const { head, body } = await render(
      {
        component: 'Simple',
        props: { errors: {} },
        url: '/',
        version: null,
        clearHistory: false,
        encryptHistory: false,
      } as unknown as InertiaPage,
      defaultRender,
    );

    expect(defaultRender).not.toHaveBeenCalled();
    expect(body).toContain('<!--%+i:0%-->');
    expect(body).toContain('<p>fast</p><!--%-i:0%-->');
    expect(head).toContain('<title data-inertia="">Fast</title>');
    expect(head).toContain('<meta name="description" content="Direct SSR" data-inertia="description">');
  });

  it('keeps a single <tbody> open across multiple direct <tr> children and reuses every node on hydration', async () => {
    class TableState {
      @tracked rows = ['a', 'b', 'c'];
    }

    const TablePage: TOC<{ Args: { state: TableState } }> = <template>
      <table>
        {{#each @state.rows as |row|}}
          <tr><td>{{row}}</td></tr>
        {{/each}}
      </table>
    </template>;

    const state = new TableState();
    const { body } = fastRenderToString(TablePage, { args: { state } });

    expect(body).toBe(
      '<!--%+i:0%--><table><tbody><tr><td>a</td></tr><tr><td>b</td></tr><tr><td>c</td></tr></tbody></table><!--%-i:0%-->',
    );

    const { doc, root } = parseIntoRoot(body);
    const tableBefore = root.firstChild?.nextSibling;
    const tbodyBefore = tableBefore?.firstChild;
    const tr0Before = tbodyBefore?.firstChild;
    const tr1Before = tr0Before?.nextSibling;
    const tr2Before = tr1Before?.nextSibling;
    const createSpy = vi.spyOn(doc, 'createElement');
    const createTextSpy = vi.spyOn(doc, 'createTextNode');

    const { builder, renderWith: hydrateWith } = await fastHydration().load();
    const rendered = hydrateWith(builder, TablePage, {
      into: root as unknown as Element,
      args: { state },
      document: doc as unknown as Document,
      env: { isInteractive: false, hasDOM: true },
    });

    // Zero table/tbody/tr/td elements or text nodes created (Glimmer's DOMTreeConstruction only creates scratch divs).
    expect(createSpy.mock.calls.filter(([tag]) => tag !== 'div')).toEqual([]);
    expect(createTextSpy).not.toHaveBeenCalled();
    expect(root.firstChild).toBe(tableBefore);
    expect(root.firstChild?.firstChild).toBe(tbodyBefore);
    expect(tbodyBefore?.firstChild).toBe(tr0Before);
    expect(tbodyBefore?.firstChild?.nextSibling).toBe(tr1Before);
    expect(tbodyBefore?.firstChild?.nextSibling?.nextSibling).toBe(tr2Before);
    expect(serialize(root)).toBe(
      '<table><tbody><tr><td>a</td></tr><tr><td>b</td></tr><tr><td>c</td></tr></tbody></table>',
    );

    // Reactive updates after hydration mutate the existing rows cleanly.
    run(() => {
      state.rows = ['a', 'updated', 'c'];
    });
    expect(serialize(root)).toBe(
      '<table><tbody><tr><td>a</td></tr><tr><td>updated</td></tr><tr><td>c</td></tr></tbody></table>',
    );

    run(() => rendered.destroy());
  });

  it('closes an auto-inserted <tbody> cleanly before a sibling <tfoot> and hydrates both sections in place', async () => {
    const MixedTable: TOC<Record<string, never>> = <template>
      <table>
        <tr><td>r1</td></tr>
        <tr><td>r2</td></tr>
        <tfoot><tr><td>total</td></tr></tfoot>
      </table>
    </template>;

    const { body } = fastRenderToString(MixedTable);
    expect(body).toBe(
      '<!--%+i:0%--><table><tbody><tr><td>r1</td></tr><tr><td>r2</td></tr></tbody><tfoot><tr><td>total</td></tr></tfoot></table><!--%-i:0%-->',
    );

    const { doc, root } = parseIntoRoot(body);
    const tableBefore = root.firstChild?.nextSibling;
    const tbodyBefore = tableBefore?.firstChild;
    const tfootBefore = tbodyBefore?.nextSibling;
    const createSpy = vi.spyOn(doc, 'createElement');

    const { builder, renderWith: hydrateWith } = await fastHydration().load();
    const rendered = hydrateWith(builder, MixedTable, {
      into: root as unknown as Element,
      args: {},
      document: doc as unknown as Document,
      env: { isInteractive: false, hasDOM: true },
    });

    expect(createSpy.mock.calls.filter(([tag]) => tag !== 'div')).toEqual([]);
    expect(root.firstChild).toBe(tableBefore);
    expect(tableBefore?.firstChild).toBe(tbodyBefore);
    expect(tbodyBefore?.nextSibling).toBe(tfootBefore);
    expect(serialize(root)).toBe(
      '<table><tbody><tr><td>r1</td></tr><tr><td>r2</td></tr></tbody><tfoot><tr><td>total</td></tr></tfoot></table>',
    );

    run(() => rendered.destroy());
  });
});
