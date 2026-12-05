import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { build } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';

import ember from '../vite/index.ts';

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

describe('experimental compileSsr AOT template compiler', () => {
  const tempDirs: string[] = [];

  afterAll(() => {
    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('produces byte-for-byte identical HTML & heads vs fastSsr() Glimmer VM, runs destructors, falls back cleanly, and never leaks into client bundles', async () => {
    const cacheRoot = join(pkgRoot, 'node_modules', '.cache');
    mkdirSync(cacheRoot, { recursive: true });
    const work = mkdtempSync(join(cacheRoot, 'inertia-ember-compile-ssr-'));
    tempDirs.push(work);

    writeFileSync(
      join(work, 'pages.gts'),
      `import Component from '@glimmer/component';
import { cached, tracked } from '@glimmer/tracking';
import { registerDestructor } from '@ember/destroyable';
import { on } from '@ember/modifier';
import { eq, gt, not } from '@ember/helper';
import { trustHTML } from '@ember/template';
import type { TOC } from '@ember/component/template-only';
import { createInertiaApp, Head, Link } from 'inertia-ember';
import { fastSsr } from 'inertia-ember/experimental/server';
import { renderToString } from 'inertia-ember/server';

export const destroyed: string[] = [];

const Shell: TOC<{ Args: { props: Record<string, unknown>; name?: string }; Blocks: { default: [] } }> = <template>
  <div class="shell">{{yield}}</div>
</template>;

class Row extends Component<{ Args: { item: { id: number; title: string; votes: number }; idx: number } }> {
  constructor(owner: unknown, args: { item: { id: number; title: string; votes: number }; idx: number }) {
    super(owner, args);
    registerDestructor(this, () => {
      destroyed.push('row-' + this.args.item.id);
    });
  }

  <template>
    <li data-idx={{@idx}}>
      <Link @href="/items/{{@item.id}}" class={{if (gt @item.votes 5) "hot" "cool"}}>{{@item.title}}</Link>
      <span>{{@item.votes}}</span>
    </li>
  </template>
}

export class RichPage extends Component<{
  Args: {
    props: {
      title: string;
      desc: string;
      items: Array<{ id: number; title: string; votes: number }>;
      emptyArr: unknown[];
      zero: number;
      emptyStr: string;
      rawHtml: string;
      evilUrl: string;
      dynamicHref: string;
      disabled: boolean;
      enabled: boolean;
    };
  };
}> {
  static layout = Shell;

  @tracked items = this.args.props.items;

  constructor(owner: unknown, args: RichPage['args']) {
    super(owner, args);
    registerDestructor(this, () => {
      destroyed.push('page');
    });
  }

  @cached
  get total(): number {
    return this.items.reduce((sum, item) => sum + item.votes, 0);
  }

  get trusted() {
    return trustHTML(this.args.props.rawHtml);
  }

  get emptyTrusted() {
    return trustHTML('');
  }

  noop = () => {};

  <template>
    <Head @title={{@props.title}}>
      <meta name="description" content={{@props.desc}} head-key="desc" />
    </Head>
    <main>
      <h1>{{@props.title}}</h1>
      <p class="summary">{{this.items.length}} items · {{this.total}} votes · {{@props.zero}} · {{@props.emptyStr}}!</p>
      <div class="raw">{{this.trusted}}|{{this.emptyTrusted}}</div>
      <a class="evil" href={{@props.evilUrl}}>Evil</a>
      <Link @href={{@props.dynamicHref}} class="dyn">Dyn</Link>
      <Link @href="">EmptyLink</Link>
      <button type="button" disabled={{@props.disabled}} data-ok={{@props.enabled}} {{on "click" this.noop}}>Go</button>
      <br />
      <img src="/logo.png" alt="Logo &amp; &quot;Brand&quot;" />
      <svg viewBox="0 0 10 10"><linearGradient id="g"><stop offset="0%" /></linearGradient></svg>
      {{#if @props.emptyArr}}
        <p>should-not-show</p>
      {{else}}
        <p class="empty-arr">empty-array-falsy</p>
      {{/if}}
      {{#if (not (eq this.items.length 0))}}
        <ul>
          {{#each this.items key="id" as |item idx|}}
            <Row @item={{item}} @idx={{idx}} />
          {{/each}}
        </ul>
      {{else}}
        <p class="none">No items</p>
      {{/if}}
      {{#let @props.title as |heading|}}
        <footer>{{heading}}</footer>
      {{/let}}
      <table>
        <thead><tr><th>Name</th></tr></thead>
        <tbody>
          {{#each this.items key="id" as |item|}}
            <tr><td>{{item.title}}</td></tr>
          {{/each}}
        </tbody>
      </table>
    </main>
  </template>
}

// Fallback cases: splattributes, bare <table><tr>, non-plain <Link @method="post">, runtime UrlMethodPair.
const SplattrBox: TOC<{ Element: HTMLDivElement; Blocks: { default: [] } }> = <template>
  <div ...attributes>{{yield}}</div>
</template>;

export const FallbackPage: TOC<{
  Args: { props: { pair: { url: string; method: 'post' }; rows: string[] } };
}> = <template>
  <Head @title="Fallback" />
  <SplattrBox class="box">
    <Link @href="/logout" @method="post">Logout</Link>
    <Link @href={{@props.pair}}>Pair</Link>
    <table>
      {{#each @props.rows as |row|}}
        <tr><td>{{row}}</td></tr>
      {{/each}}
    </table>
  </SplattrBox>
</template>;

// Runtime bailout: compiled page whose dynamic @href receives a UrlMethodPair at runtime.
export const RuntimeBailoutPage: TOC<{ Args: { props: { target: string | { url: string; method: 'post' } } } }> = <template>
  <Link @href={{@props.target}}>Go</Link>
</template>;

const pages: Record<string, object> = {
  Rich: RichPage,
  Fallback: FallbackPage,
  RuntimeBailout: RuntimeBailoutPage,
};

export async function renderPage(component: string, props: Record<string, unknown>) {
  const render = (await createInertiaApp({
    resolve: (name) => pages[name]!,
    experimental: { ssr: fastSsr() },
  })) as (p: unknown, r: typeof renderToString) => Promise<{ body: string; head: string[] }>;

  return render({ component, props, url: '/', version: '1' }, renderToString);
}
`,
    );

    writeFileSync(
      join(work, 'client.gts'),
      `import { createInertiaApp, Link } from 'inertia-ember';

const ClientOnly = <template>
  <main><Link @href="/home">Home</Link></main>
</template>;

createInertiaApp({ resolve: () => ClientOnly });
`,
    );

    const buildEntry = async (label: string, compileSsr: boolean, ssr: boolean) => {
      const outDir = join(work, `dist-${label}-${ssr ? 'ssr' : 'client'}`);
      await build({
        configFile: false,
        root: pkgRoot,
        mode: 'production',
        logLevel: 'silent',
        plugins: [ember(compileSsr ? { experimental: { compileSsr: true } } : {})],
        define: { 'process.env.NODE_ENV': '"production"' },
        resolve: {
          alias: [
            {
              find: 'inertia-ember/experimental/server',
              replacement: join(pkgRoot, 'dist/src/experimental-server.js'),
            },
            { find: 'inertia-ember/experimental', replacement: join(pkgRoot, 'dist/src/experimental.js') },
            { find: 'inertia-ember/server', replacement: join(pkgRoot, 'dist/src/server.js') },
            { find: 'inertia-ember', replacement: join(pkgRoot, 'dist/src/index.js') },
          ],
        },
        build: {
          outDir,
          emptyOutDir: true,
          minify: false,
          ssr: ssr ? join(work, 'pages.gts') : undefined,
          rollupOptions: ssr
            ? { output: { entryFileNames: 'entry.mjs' } }
            : { input: join(work, 'client.gts'), output: { entryFileNames: 'entry.mjs' } },
        },
        ssr: { noExternal: true },
      });

      return outDir;
    };

    // 1. Client bundle must have ZERO compiled-SSR runtime leakage.
    const clientDir = await buildEntry('compiled', true, false);
    const clientCode = collectJsFiles(clientDir)
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    expect(clientCode).not.toContain('__inertiaSsr');
    expect(clientCode).not.toContain('inertia-ember.compiled-ssr');

    // 2. Build SSR both without and with compileSsr.
    const vmSsrDir = await buildEntry('vm', false, true);
    const compiledSsrDir = await buildEntry('compiled', true, true);

    const compiledSsrCode = readFileSync(join(compiledSsrDir, 'entry.mjs'), 'utf8');
    expect(compiledSsrCode).toContain('inertia-ember.compiled-ssr');

    const vmMod = (await import(pathToFileURL(join(vmSsrDir, 'entry.mjs')).href)) as {
      renderPage: (component: string, props: Record<string, unknown>) => Promise<{ body: string; head: string[] }>;
      destroyed: string[];
    };
    const compiledMod = (await import(pathToFileURL(join(compiledSsrDir, 'entry.mjs')).href)) as typeof vmMod;

    // 3. RichPage with items: byte-for-byte HTML & head parity + all destructors run!
    const richProps = {
      title: 'Hello <World> & "Friends"',
      desc: 'Page "desc" & more',
      items: [
        { id: 1, title: 'Alpha & <One>', votes: 10 },
        { id: 2, title: 'Beta', votes: 2 },
      ],
      emptyArr: [],
      zero: 0,
      emptyStr: '',
      rawHtml: '<strong>Trusted</strong>',
      evilUrl: 'javascript:alert(1)',
      dynamicHref: '/dynamic/42',
      disabled: true,
      enabled: false,
    };

    const vmRich = await vmMod.renderPage('Rich', richProps);
    const compiledRich = await compiledMod.renderPage('Rich', richProps);

    expect(compiledRich.body).toBe(vmRich.body);
    expect(compiledRich.head).toEqual(vmRich.head);
    expect(compiledMod.destroyed).toEqual(['page', 'row-1', 'row-2']);

    // 4. RichPage with empty items list: empty #if/#each branch parity!
    compiledMod.destroyed.length = 0;
    const emptyProps = { ...richProps, items: [] };
    const vmEmpty = await vmMod.renderPage('Rich', emptyProps);
    const compiledEmpty = await compiledMod.renderPage('Rich', emptyProps);

    expect(compiledEmpty.body).toBe(vmEmpty.body);
    expect(compiledEmpty.head).toEqual(vmEmpty.head);
    expect(compiledMod.destroyed).toEqual(['page']);

    // 5. FallbackPage (splattributes, bare <table><tr>, non-plain <Link>): byte-for-byte parity via Glimmer fallback!
    const fallbackProps = { pair: { url: '/pair', method: 'post' }, rows: ['One', 'Two'] };
    const vmFallback = await vmMod.renderPage('Fallback', fallbackProps);
    const compiledFallback = await compiledMod.renderPage('Fallback', fallbackProps);

    expect(compiledFallback.body).toBe(vmFallback.body);
    expect(compiledFallback.head).toEqual(vmFallback.head);

    // 6. RuntimeBailoutPage: fast path when target is string, transparent fallback when target is UrlMethodPair!
    const vmStr = await vmMod.renderPage('RuntimeBailout', { target: '/ok' });
    const compiledStr = await compiledMod.renderPage('RuntimeBailout', { target: '/ok' });
    expect(compiledStr.body).toBe(vmStr.body);

    const vmPair = await vmMod.renderPage('RuntimeBailout', { target: { url: '/submit', method: 'post' } });
    const compiledPair = await compiledMod.renderPage('RuntimeBailout', { target: { url: '/submit', method: 'post' } });
    expect(compiledPair.body).toBe(vmPair.body);
    expect(compiledPair.body).toContain('<button type="button">Go</button>');
  }, 30_000);
});
