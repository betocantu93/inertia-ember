import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { build } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';

import ember from '../vite/index.ts';
import { transformNonTrackingSsr } from '../vite/non-tracking-ssr.ts';

const require = createRequire(import.meta.url);
const emberRoot = dirname(require.resolve('ember-source/package.json'));
const pkgRoot = dirname(dirname(new URL(import.meta.url).pathname));

function collectJsFiles(dir: string): string[] {
  const out: string[] = [];

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);

    if (entry.isDirectory()) {
      out.push(...collectJsFiles(full));
    } else if (/\.m?js$/.test(entry.name)) {
      out.push(full);
    }
  }

  return out;
}

describe('experimental nonTrackingSsr Vite plugin', () => {
  const tempDirs: string[] = [];

  afterAll(() => {
    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('transforms all targeted Glimmer modules in both dev and prod ember-source builds', () => {
    for (const mode of ['prod', 'dev'] as const) {
      const files = collectJsFiles(join(emberRoot, 'dist', mode, 'packages'));
      const transformed: string[] = [];

      for (const file of files) {
        const code = readFileSync(file, 'utf8');
        const next = transformNonTrackingSsr(code);

        if (next !== null) {
          transformed.push(file);
        }
      }

      // Validator, reference, args-proxy, @glimmer/reference, render VM, and arguments/opcodes.
      expect(transformed.length).toBeGreaterThanOrEqual(6);
      expect(transformed.some((f) => f.endsWith('@glimmer/reference/index.js'))).toBe(true);
    }
  });

  it('returns null without throwing on unrecognized modules', () => {
    expect(transformNonTrackingSsr('export const x = 1;')).toBeNull();
    expect(transformNonTrackingSsr('function beginTrackFrame() { /* changed upstream */ }')).toBeNull();
  });

  it('produces identical SSR output, preserves @cached per-request freshness & destructors, and never touches client bundles', async () => {
    const cacheRoot = join(pkgRoot, 'node_modules', '.cache');
    mkdirSync(cacheRoot, { recursive: true });
    const work = mkdtempSync(join(cacheRoot, 'inertia-ember-nontrack-'));
    tempDirs.push(work);

    // Mini app exercising #each, #if, <Link>, <Head>, @tracked, @cached across requests, and registerDestructor.
    writeFileSync(
      join(work, 'page.gts'),
      `import Component from '@glimmer/component';
import { cached, tracked } from '@glimmer/tracking';
import { registerDestructor } from '@ember/destroyable';
import { on } from '@ember/modifier';
import { Head, Link, createInertiaApp } from 'inertia-ember';
import { renderToString } from 'inertia-ember/server';

export class SharedCounter {
  @tracked value = 0;
  computations = 0;

  @cached
  get doubled(): number {
    this.computations++;
    return this.value * 2;
  }
}

export const shared = new SharedCounter();
export const destroyed: string[] = [];
export let modifierHelperCalls = 0;

function makeHandler(id: number) {
  modifierHelperCalls++;
  return () => id;
}

class Row extends Component<{ Args: { item: { id: number; name: string } } }> {
  constructor(owner: unknown, args: { item: { id: number; name: string } }) {
    super(owner, args);
    registerDestructor(this, () => {
      destroyed.push(String(this.args.item.id));
    });
  }

  <template>
    <li>
      <Link @href="/items/{{@item.id}}">{{@item.name}}</Link>
      <button type="button" {{on "click" (makeHandler @item.id)}}>Vote</button>
    </li>
  </template>
}

class ListPage extends Component<{ Args: { props: { title: string; items: { id: number; name: string }[]; showExtra: boolean } } }> {
  @tracked heading = this.args.props.title;

  get twiceA(): number {
    return shared.doubled;
  }

  get twiceB(): number {
    return shared.doubled;
  }

  <template>
    <Head @title={{this.heading}} />
    <main>
      <h1>{{this.heading}}</h1>
      <p class="cached">{{this.twiceA}}/{{this.twiceB}}</p>
      {{#if @props.showExtra}}
        <span class="extra">yes</span>
      {{/if}}
      <ul>
        {{#each @props.items key="id" as |item|}}
          <Row @item={{item}} />
        {{/each}}
      </ul>
    </main>
  </template>
}

export async function renderPage(page: { component: string; props: Record<string, unknown>; url: string; version: string }) {
  const render = (await createInertiaApp({
    resolve: () => ListPage,
  })) as (p: unknown, r: typeof renderToString) => Promise<{ body: string; head: string[] }>;

  return render(page, renderToString);
}

export class ReactiveBox {
  @tracked count = 1;
  computations = 0;

  @cached
  get tripled(): number {
    this.computations++;
    return this.count * 3;
  }
}
`,
    );

    writeFileSync(
      join(work, 'client.gts'),
      `import { on } from '@ember/modifier';
import { createInertiaApp } from 'inertia-ember';
const noop = () => {};
const ClientButton = <template><button type="button" {{on "click" noop}}>Click</button></template>;
createInertiaApp({ resolve: () => ClientButton });
`,
    );

    const buildApp = async (label: string, nonTrackingSsr: boolean, ssr: boolean) => {
      const outDir = join(work, `dist-${label}-${ssr ? 'ssr' : 'client'}`);
      await build({
        configFile: false,
        root: pkgRoot,
        mode: 'production',
        logLevel: 'silent',
        plugins: [ember(nonTrackingSsr ? { experimental: { nonTrackingSsr: true } } : {})],
        define: { 'process.env.NODE_ENV': '"production"' },
        resolve: {
          alias: [
            { find: 'inertia-ember/server', replacement: join(pkgRoot, 'dist/src/server.js') },
            { find: 'inertia-ember', replacement: join(pkgRoot, 'dist/src/index.js') },
          ],
        },
        build: {
          outDir,
          emptyOutDir: true,
          minify: false,
          ssr: ssr ? join(work, 'page.gts') : undefined,
          rollupOptions: ssr
            ? { output: { entryFileNames: 'ssr.mjs' } }
            : { input: join(work, 'client.gts'), output: { entryFileNames: 'client.mjs' } },
        },
        ssr: { noExternal: true },
      });

      return outDir;
    };

    // Build client with nonTrackingSsr enabled — verify 0 bytes of SSR state leaked and modifiers stay intact.
    const clientDir = await buildApp('opt', true, false);
    const clientCode = collectJsFiles(clientDir)
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    expect(clientCode).not.toContain('__inertiaSsrState');
    expect(clientCode).not.toContain('__SSR_CACHE_TAG');
    expect(clientCode).toContain('"click"');

    // Build SSR both with default ember() and with experimental.nonTrackingSsr: true.
    const defaultSsrDir = await buildApp('default', false, true);
    const fastSsrDir = await buildApp('opt', true, true);

    const defaultSsrCode = readFileSync(join(defaultSsrDir, 'ssr.mjs'), 'utf8');
    const fastSsrCode = readFileSync(join(fastSsrDir, 'ssr.mjs'), 'utf8');
    expect(fastSsrCode).toContain('__inertiaSsrState');
    // Default SSR still compiles element modifiers into wire-format bytecode; nonTrackingSsr strips them.
    expect(defaultSsrCode).toContain('makeHandler');
    expect(fastSsrCode).not.toContain('makeHandler');

    const defaultMod = (await import(pathToFileURL(join(defaultSsrDir, 'ssr.mjs')).href)) as {
      renderPage: (page: unknown) => Promise<{ body: string; head: string[] }>;
      shared: { value: number; computations: number };
      destroyed: string[];
      ReactiveBox: new () => { count: number; computations: number; tripled: number };
    };
    const fastMod = (await import(pathToFileURL(join(fastSsrDir, 'ssr.mjs')).href)) as typeof defaultMod;

    const stripComments = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '');
    const makePage = (title: string, items: { id: number; name: string }[], showExtra: boolean) => ({
      component: 'List',
      props: { title, items, showExtra },
      url: '/',
      version: '1',
    });

    const items = [
      { id: 1, name: 'Alpha' },
      { id: 2, name: 'Beta' },
      { id: 3, name: 'Gamma' },
    ];

    defaultMod.shared.value = 10;
    fastMod.shared.value = 10;

    const a1 = await defaultMod.renderPage(makePage('First', items, true));
    const b1 = await fastMod.renderPage(makePage('First', items, true));

    expect(b1.body).toBe(a1.body);
    expect(b1.head).toEqual(a1.head);
    expect(stripComments(b1.body)).toContain('<p class="cached">20/20</p>');
    // @cached computed once for both reads inside the same SSR render.
    expect(fastMod.shared.computations).toBe(1);
    // Component destructors still ran on teardown.
    expect(fastMod.destroyed).toEqual(['1', '2', '3']);

    // Second request with updated singleton value must NOT serve a stale cached value from request 1.
    defaultMod.shared.value = 25;
    fastMod.shared.value = 25;
    fastMod.destroyed.length = 0;

    const a2 = await defaultMod.renderPage(makePage('Second', [items[0]!], false));
    const b2 = await fastMod.renderPage(makePage('Second', [items[0]!], false));

    expect(b2.body).toBe(a2.body);
    expect(b2.head).toEqual(a2.head);
    expect(stripComments(b2.body)).toContain('<p class="cached">50/50</p>');
    expect(fastMod.shared.computations).toBe(2);
    expect(fastMod.destroyed).toEqual(['1']);

    // Outside SSR VM._execute, normal @tracked + @cached autotracking still works identically.
    const box = new fastMod.ReactiveBox();
    expect(box.tripled).toBe(3);
    expect(box.tripled).toBe(3);
    expect(box.computations).toBe(1);
    box.count = 4;
    expect(box.tripled).toBe(12);
    expect(box.computations).toBe(2);
  }, 30_000);
});
