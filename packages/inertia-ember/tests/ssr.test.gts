import Component from '@glimmer/component';
import type { TOC } from '@ember/component/template-only';
import { registerDestructor } from '@ember/destroyable';
import type Owner from '@ember/owner';
import Service, { service } from '@ember/service';
import { trustHTML } from '@ember/template';
import { describe, expect, it } from 'vitest';

import type { Page as InertiaPage } from '@inertiajs/core';

import {
  createInertiaApp,
  createOwner,
  type CreateInertiaAppOptions,
  Head,
  InfiniteScroll,
  type PageRenderer,
  type PageSignature,
  WhenMounted,
  WhenVisible,
} from '../src/index.ts';
import { renderToString } from '../src/server.ts';

const Page: TOC<PageSignature<{ greeting: string }>> = <template>
  <Head @title='Hello'>
    <meta name='description' content='A page' head-key='description' />
  </Head>
  <h1>{{@props.greeting}}</h1>
  <WhenMounted>
    <:default><p>browser only</p></:default>
    <:fallback><p data-fallback>loading…</p></:fallback>
  </WhenMounted>
  <WhenVisible @data='more' @as='section'>more</WhenVisible>
</template>;

// The server's HTML carries Glimmer's rehydration markers (<!--%+b:0%-->); the assertions read it without them.
const strip = (html: string): string => html.replace(/<!--%[^%]*%-->/g, '');

const page = (component: string, props: Record<string, unknown> = {}): InertiaPage =>
  ({
    component,
    props: { errors: {}, ...props },
    url: '/',
    version: null,
    clearHistory: false,
    encryptHistory: false,
  }) as unknown as InertiaPage;

// On the server createInertiaApp resolves to the page renderer.
const serverApp = async (options: CreateInertiaAppOptions) => (await createInertiaApp(options)) as PageRenderer;

describe('renderToString', () => {
  it('renders markup with rehydration markers and collects the <Head> tags', async () => {
    const { body: html, heads } = renderToString(Page, { args: { props: { greeting: 'Hola' } } });
    const body = strip(html);

    expect(html.startsWith('<!--%+b:0%-->')).toBe(true);
    expect(body).toContain('<h1>Hola</h1>');
    // Kept (hidden) so the markup matches what the browser renders when it attaches to it.
    expect(body).toContain('<inertia-head hidden data-title="Hello">');
    expect(heads).toEqual([
      ['<meta name="description" content="A page" data-inertia="description">', '<title data-inertia="">Hello</title>'],
    ]);
  });

  it('returns no heads when the page renders without <Head>', () => {
    // Render a page with <Head> first to verify the per-render head flag resets.
    expect(renderToString(Page, { args: { props: { greeting: 'Hola' } } }).heads).toHaveLength(1);

    const Plain = <template>
      <main>
        <h1>Plain</h1>
        <p>No head here</p>
      </main>
    </template>;

    const { body, heads } = renderToString(Plain, {});

    expect(heads).toEqual([]);
    expect(strip(body)).toBe('<main><h1>Plain</h1><p>No head here</p></main>');
  });

  it('renders trustHTML raw HTML sections', () => {
    const snippet = trustHTML('<strong>bold</strong> &amp; <em>italic</em>');
    const Raw = <template>
      <div class='rich'>{{snippet}}</div>
    </template>;

    const { body, heads } = renderToString(Raw, {});

    expect(heads).toEqual([]);
    expect(strip(body)).toBe('<div class="rich"><strong>bold</strong> &amp; <em>italic</em></div>');
  });

  it('condenses template indentation while preserving <pre> and inline spaces', () => {
    const Sample = <template>
      <div>
        <p>Hello <span>world</span></p>
        <pre>line 1
          line 2</pre>
      </div>
    </template>;

    const body = strip(renderToString(Sample, {}).body);

    expect(body).toBe('<div><p>Hello <span>world</span></p><pre>line 1\n    line 2</pre></div>');
  });

  it('renders the fallback of <WhenMounted> and the tag in @as', () => {
    const body = strip(renderToString(Page, { args: { props: { greeting: 'Hola' } } }).body);

    expect(body).toContain('<p data-fallback>loading…</p>');
    expect(body).not.toContain('browser only');
    // Nothing to show until the prop loads in the browser, but the wrapper already has the right tag.
    expect(body).toContain('<section data-inertia-when-visible></section>');
  });

  it('uses @as on <InfiniteScroll>', () => {
    const List = <template>
      <InfiniteScroll @data='items' @as='ul' @manual={{true}}><li>one</li></InfiniteScroll>
    </template>;

    const body = strip(renderToString(List, {}).body);

    expect(body).toMatch(/<ul>\s*<li>one<\/li>\s*<\/ul>/);
  });
});

let destroyed = 0;

class Tracked extends Component<{ Args: { name: string } }> {
  constructor(owner: Owner, args: { name: string }) {
    super(owner, args);
    registerDestructor(this, () => destroyed++);
  }

  <template>
    <p>{{@name}}</p>
  </template>
}

describe('renderToString, render after render', () => {
  it('renders each one on its own and destroys it before returning', () => {
    destroyed = 0;

    const first = strip(renderToString(Tracked, { args: { name: 'uno' } }).body);
    expect(destroyed).toBe(1);

    const second = strip(renderToString(Tracked, { args: { name: 'dos' } }).body);
    expect(destroyed).toBe(2);

    // The renderer is shared between them; neither render shows up in the other.
    expect(first).toBe('<p>uno</p>');
    expect(second).toBe('<p>dos</p>');
  });
});

class GreeterService extends Service {
  greeting = 'Hola desde un service';
}

class ServicePage extends Component {
  @service declare greeter: GreeterService;

  <template>
    <p>{{this.greeter.greeting}}</p>
  </template>
}

describe('createInertiaApp on the server', () => {
  it('renders a page with its layout, head and the page data', async () => {
    const Layout: TOC<{ Blocks: { default: [] } }> = <template>
      <main>{{yield}}</main>
    </template>;
    const render = await serverApp({
      resolve: () => Page,
      layout: () => Layout,
      title: (title) => `${title} · App`,
    });

    const { head, body: html } = await render(page('Home', { greeting: 'Hola' }), renderToString);
    const body = strip(html);

    expect(body).toContain('<script data-page="app" type="application/json">');
    expect(body).toMatch(/<div data-server-rendered="true" id="app">\s*<main>[\s\S]*<h1>Hola<\/h1>/);
    expect(head).toContain('<title data-inertia="">Hello · App</title>');
    expect(head).toContain('<meta name="description" content="A page" data-inertia="description">');
  });

  it('gives every page its own owner, so services work and no state leaks', async () => {
    const owners: Array<Awaited<ReturnType<typeof createOwner>>> = [];
    const render = await serverApp({
      resolve: () => ServicePage,
      owner: async () => {
        const owner = await createOwner({ './services/greeter.js': { default: GreeterService } });
        owners.push(owner);
        return owner;
      },
    });

    const first = await render(page('Greeting'), renderToString);
    await render(page('Greeting'), renderToString);

    expect(strip(first.body)).toContain('<p>Hola desde un service</p>');
    expect(owners).toHaveLength(2);
    expect(owners[0]).not.toBe(owners[1]);
    expect(owners[0].isDestroying || owners[0].isDestroyed).toBe(true);
  });
});
