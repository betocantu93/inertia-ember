import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { build } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';

import ember from '../vite/index.ts';
import { findInertiaLinkNames } from '../vite/inline-plain-links.ts';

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

describe('experimental inlinePlainLinks Vite transform', () => {
  const tempDirs: string[] = [];

  afterAll(() => {
    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('finds unshadowed Link imports from inertia-ember and ignores type-only or foreign imports', () => {
    expect([...findInertiaLinkNames(`import { Link } from 'inertia-ember';`)]).toEqual(['Link']);
    expect([...findInertiaLinkNames(`import { Head, Link as NavLink } from "inertia-ember";`)]).toEqual(['NavLink']);
    expect([...findInertiaLinkNames(`import {\n  Head,\n  Link,\n} from 'inertia-ember';`)]).toEqual(['Link']);
    expect([...findInertiaLinkNames(`import type { Link } from 'inertia-ember';`)]).toEqual([]);
    expect([...findInertiaLinkNames(`import { type Link, Head } from 'inertia-ember';`)]).toEqual([]);
    expect([...findInertiaLinkNames(`import { Link } from './local-link';`)]).toEqual([]);
    expect([...findInertiaLinkNames(`import { Link } from 'inertia-ember';\nconst Link = () => {};`)]).toEqual([]);
    expect([...findInertiaLinkNames(`import { Link as Nav } from 'inertia-ember';\nclass Nav {}`)]).toEqual([]);
  });

  it('lowers plain <Link> to <a data-inertia-link> with zero LinkComponent overhead and preserves all bailout cases', async () => {
    const cacheRoot = join(pkgRoot, 'node_modules', '.cache');
    mkdirSync(cacheRoot, { recursive: true });
    const work = mkdtempSync(join(cacheRoot, 'inertia-ember-inline-links-'));
    tempDirs.push(work);

    // Page 1: only plain <Link> usages (static + concat @href, aliased import, HTML attrs).
    writeFileSync(
      join(work, 'plain-only.gts'),
      `import { Link, Link as NavLink, createInertiaApp } from 'inertia-ember';
import { renderToString } from 'inertia-ember/server';

const PlainPage = <template>
  <nav>
    <Link @href="/about" class="top">About</Link>
    <NavLink @href="?page=2">Next</NavLink>
    <Link @href="">Home</Link>
    <ul>
      {{#each @props.items key="id" as |item|}}
        <li><Link @href="/items/{{item.id}}" class="row-link">{{item.title}}</Link></li>
      {{/each}}
    </ul>
  </nav>
</template>;

export async function renderPlain(items: Array<{ id: number; title: string }>) {
  const render = (await createInertiaApp({
    resolve: () => PlainPage,
  })) as (p: unknown, r: typeof renderToString) => Promise<{ body: string; head: string[] }>;

  return render({ component: 'Plain', props: { items }, url: '/', version: '1' }, renderToString);
}
`,
    );

    writeFileSync(
      join(work, 'plain-client.gts'),
      `import { Link, createInertiaApp } from 'inertia-ember';

const ClientPlain = <template>
  <Link @href="/about" class="top">About</Link>
</template>;

createInertiaApp({ resolve: () => ClientPlain });
`,
    );

    // Page 2: bailout cases that MUST keep <Link> (or the shadowed component).
    writeFileSync(
      join(work, 'bailouts.gts'),
      `import { on } from '@ember/modifier';
import { Link, createInertiaApp } from 'inertia-ember';
import { renderToString } from 'inertia-ember/server';

const noop = () => {};
const ShadowedLink = <template><span class="shadowed">{{@href}}</span></template>;
const urlPair = { url: '/pair', method: 'post' as const };

const BailoutPage = <template>
  <div>
    <Link @href="/plain" class="plain">Plain</Link>
    <Link @href="/post" @method="post">Submit</Link>
    <Link @href="/replace" @replace={{true}}>Replace</Link>
    <Link @href={{urlPair}}>Pair</Link>
    <Link @href="javascript:alert(1)">Unsafe</Link>
    <Link @href="/dup" href="/override">Dup</Link>
    <Link @href="/mod" {{on "click" noop}}>Modified</Link>
    {{#let ShadowedLink as |Link|}}
      <Link @href="/shadowed" />
    {{/let}}
  </div>
</template>;

export async function renderBailouts() {
  const render = (await createInertiaApp({
    resolve: () => BailoutPage,
  })) as (p: unknown, r: typeof renderToString) => Promise<{ body: string; head: string[] }>;

  return render({ component: 'Bailout', props: {}, url: '/', version: '1' }, renderToString);
}
`,
    );

    const buildEntry = async (label: string, entry: string, inlinePlainLinks: boolean, ssr: boolean) => {
      const outDir = join(work, `dist-${label}-${ssr ? 'ssr' : 'client'}`);
      await build({
        configFile: false,
        root: pkgRoot,
        mode: 'production',
        logLevel: 'silent',
        plugins: [ember(inlinePlainLinks ? { experimental: { inlinePlainLinks: true } } : {})],
        define: { 'process.env.NODE_ENV': '"production"' },
        resolve: {
          alias: [
            { find: 'inertia-ember/experimental', replacement: join(pkgRoot, 'dist/src/experimental.js') },
            { find: 'inertia-ember/server', replacement: join(pkgRoot, 'dist/src/server.js') },
            { find: 'inertia-ember', replacement: join(pkgRoot, 'dist/src/index.js') },
          ],
        },
        build: {
          outDir,
          emptyOutDir: true,
          minify: false,
          ssr: ssr ? entry : undefined,
          rollupOptions: ssr
            ? { output: { entryFileNames: 'entry.mjs' } }
            : { input: entry, output: { entryFileNames: 'entry.mjs' } },
        },
        ssr: { noExternal: true },
      });

      return outDir;
    };

    // 1. Plain-only SSR: default keeps LinkComponent; inlinePlainLinks tree-shakes LinkComponent completely.
    const defaultPlainSsr = await buildEntry('default-plain', join(work, 'plain-only.gts'), false, true);
    const inlinedPlainSsr = await buildEntry('inlined-plain', join(work, 'plain-only.gts'), true, true);

    const defaultPlainSsrCode = readFileSync(join(defaultPlainSsr, 'entry.mjs'), 'utf8');
    const inlinedPlainSsrCode = readFileSync(join(inlinedPlainSsr, 'entry.mjs'), 'utf8');

    expect(defaultPlainSsrCode).toContain('linkComponentManager');
    expect(inlinedPlainSsrCode).not.toContain('linkComponentManager');
    // SSR must never inject the browser-only delegated click registration call.
    expect(inlinedPlainSsrCode).not.toContain('__inertiaEnsurePlainLinks');

    const defaultPlainMod = (await import(pathToFileURL(join(defaultPlainSsr, 'entry.mjs')).href)) as {
      renderPlain: (items: Array<{ id: number; title: string }>) => Promise<{ body: string }>;
    };
    const inlinedPlainMod = (await import(
      pathToFileURL(join(inlinedPlainSsr, 'entry.mjs')).href
    )) as typeof defaultPlainMod;

    const stripComments = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '');
    const items = [
      { id: 1, title: 'Alpha' },
      { id: 2, title: 'Beta' },
    ];
    const defaultHtml = stripComments((await defaultPlainMod.renderPlain(items)).body);
    const inlinedHtml = stripComments((await inlinedPlainMod.renderPlain(items)).body);

    expect(inlinedHtml).toContain('<a href="/about" class="top" data-inertia-link>About</a>');
    expect(inlinedHtml).toContain('<a href="?page=2" data-inertia-link>Next</a>');
    expect(inlinedHtml).toContain('<a href data-inertia-link>Home</a>');
    expect(inlinedHtml).toContain('<a href="/items/1" class="row-link" data-inertia-link>Alpha</a>');
    expect(inlinedHtml).toContain('<a href="/items/2" class="row-link" data-inertia-link>Beta</a>');
    // Default `<Link>` emits `data-inertia-link` on the same plain anchor elements.
    expect(defaultHtml).toContain('href="/items/1"');
    expect(defaultHtml).toContain('data-inertia-link');

    // 2. Plain-only client bundle: tree-shakes LinkComponent AND registers ensureDocumentDelegatedClick().
    const inlinedClientDir = await buildEntry('inlined-client', join(work, 'plain-client.gts'), true, false);
    const inlinedClientCode = collectJsFiles(inlinedClientDir)
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');

    expect(inlinedClientCode).not.toContain('linkComponentManager');
    expect(inlinedClientCode).toContain('ensureDocumentDelegatedClick');

    // 3. Bailout cases: non-plain links, urlMethodPair, unsafe scheme, modifiers, duplicate href, and shadowed block param
    // all render identically to default <Link>.
    const defaultBailoutSsr = await buildEntry('default-bailout', join(work, 'bailouts.gts'), false, true);
    const inlinedBailoutSsr = await buildEntry('inlined-bailout', join(work, 'bailouts.gts'), true, true);

    const defaultBailoutMod = (await import(pathToFileURL(join(defaultBailoutSsr, 'entry.mjs')).href)) as {
      renderBailouts: () => Promise<{ body: string }>;
    };
    const inlinedBailoutMod = (await import(
      pathToFileURL(join(inlinedBailoutSsr, 'entry.mjs')).href
    )) as typeof defaultBailoutMod;

    const bailoutHtml = stripComments((await inlinedBailoutMod.renderBailouts()).body);
    const defaultBailoutHtml = stripComments((await defaultBailoutMod.renderBailouts()).body);

    expect(bailoutHtml).toContain('<a href="/plain" class="plain" data-inertia-link>Plain</a>');
    expect(bailoutHtml).toContain('<button type="button">Submit</button>');
    expect(bailoutHtml).toContain('<a href="/replace">Replace</a>');
    expect(bailoutHtml).toContain('<button type="button">Pair</button>');
    expect(bailoutHtml).toContain('<a href="unsafe:javascript:alert(1)" data-inertia-link>Unsafe</a>');
    expect(bailoutHtml).toContain('<span class="shadowed">/shadowed</span>');
    expect(defaultBailoutHtml).toContain('<span class="shadowed">/shadowed</span>');
  }, 30_000);
});
