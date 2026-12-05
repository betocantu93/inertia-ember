import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { build } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';

import ember from '../vite/index.ts';
import {
  transformClientVmExecute,
  transformPolarisComponent,
  transformPolarisGlimmerInternals,
  transformPolarisRendererRuntime,
  transformProtocolForUrl,
  transformStripRehydrationBuilder,
} from '../vite/polaris-bundle.ts';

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

describe('experimental polarisBundle Vite plugin', () => {
  const tempDirs: string[] = [];

  afterAll(() => {
    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('matches all targeted ember-source modules in both prod and dev builds', () => {
    for (const mode of ['prod', 'dev'] as const) {
      const base = join(emberRoot, 'dist', mode, 'packages');

      const compFile = join(base, '@ember/component/index.js');
      expect(transformPolarisComponent(readFileSync(compFile, 'utf8'))).not.toBeNull();

      const glimmerFile = join(base, '@ember/-internals/glimmer/index.js');
      expect(transformPolarisGlimmerInternals(readFileSync(glimmerFile, 'utf8'), glimmerFile)).not.toBeNull();

      const files = collectJsFiles(join(base, 'shared-chunks'));
      expect(files.some((f) => transformPolarisRendererRuntime(readFileSync(f, 'utf8')) !== null)).toBe(true);
      expect(files.some((f) => transformClientVmExecute(readFileSync(f, 'utf8')) !== null)).toBe(true);
      expect(files.some((f) => transformProtocolForUrl(readFileSync(f, 'utf8')) !== null)).toBe(true);
    }

    const createAppDist = readFileSync(join(pkgRoot, 'dist/src/create-inertia-app.js'), 'utf8');
    expect(transformStripRehydrationBuilder(createAppDist, false)).not.toBeNull();
  });

  it('returns null safely on unrecognized code', () => {
    expect(transformPolarisComponent('export const x = 1;')).toBeNull();
    expect(transformPolarisGlimmerInternals('export const x = 1;', '/fake/index.js')).toBeNull();
    expect(transformPolarisRendererRuntime('export const x = 1;')).toBeNull();
    expect(transformClientVmExecute('export const x = 1;')).toBeNull();
    expect(transformProtocolForUrl('export const x = 1;')).toBeNull();
    expect(transformStripRehydrationBuilder('export const x = 1;', false)).toBeNull();
  });

  it('strips classic Ember from client bundles while preserving SSR, reactivity, URL sanitization, and @tracked/@cached', async () => {
    const cacheRoot = join(pkgRoot, 'node_modules', '.cache');
    mkdirSync(cacheRoot, { recursive: true });
    const work = mkdtempSync(join(cacheRoot, 'inertia-ember-polaris-'));
    tempDirs.push(work);

    writeFileSync(
      join(work, 'app.gts'),
      `import Component from '@glimmer/component';
import { cached, tracked } from '@glimmer/tracking';
import { trackedArray, trackedObject } from '@ember/reactive/collections';
import { on } from '@ember/modifier';
import { fn, hash } from '@ember/helper';
import { createInertiaApp, Head, Link } from 'inertia-ember';
import { renderToString } from 'inertia-ember/server';
import { fastSsr } from 'inertia-ember/experimental/server';

export class Store {
  @tracked count = 1;
  items = trackedArray([{ id: 1, label: 'Alpha', href: '/items/1' }]);
  meta = trackedObject({ status: 'ok' });

  @cached
  get doubled(): number {
    return this.count * 2;
  }
}

export const store = new Store();

class DemoPage extends Component<{ Args: { props: { evilUrl: string; safeUrl: string } } }> {
  bump = (delta: number) => {
    store.count += delta;
  };

  <template>
    <Head @title="Polaris Demo" />
    <main>
      <p class="count">{{store.count}}/{{store.doubled}}/{{store.meta.status}}</p>
      <a class="safe" href={{@props.safeUrl}}>Safe</a>
      <a class="evil" href={{@props.evilUrl}}>Evil</a>
      <button type="button" {{on "click" (fn this.bump 1)}}>Bump</button>
      {{#if store.items}}
        <ul>
          {{#each store.items key="id" as |item|}}
            <li><Link @href={{item.href}}>{{item.label}}</Link></li>
          {{/each}}
        </ul>
      {{/if}}
    </main>
  </template>
}

export async function renderStandard(props: { evilUrl: string; safeUrl: string }) {
  const render = (await createInertiaApp({
    resolve: () => DemoPage,
  })) as (p: unknown, r: typeof renderToString) => Promise<{ body: string; head: string[] }>;

  return render({ component: 'Demo', props, url: '/', version: '1' }, renderToString);
}

export async function renderFast(props: { evilUrl: string; safeUrl: string }) {
  const render = (await createInertiaApp({
    resolve: () => DemoPage,
    experimental: { ssr: fastSsr() },
  })) as (p: unknown, r: typeof renderToString) => Promise<{ body: string; head: string[] }>;

  return render({ component: 'Demo', props, url: '/', version: '1' }, renderToString);
}
`,
    );

    writeFileSync(
      join(work, 'client.gts'),
      `import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { on } from '@ember/modifier';
import { fn } from '@ember/helper';
import { createInertiaApp, Head, Link } from 'inertia-ember';
import { fastHydration } from 'inertia-ember/experimental';

class ClientPage extends Component {
  @tracked n = 0;
  inc = () => {
    this.n++;
  };

  <template>
    <Head @title="Client" />
    <div>
      <Link @href="/about">About</Link>
      <button type="button" {{on "click" (fn this.inc)}}>{{this.n}}</button>
    </div>
  </template>
}

createInertiaApp({
  resolve: () => ClientPage,
  experimental: { hydration: fastHydration() },
});
`,
    );

    const buildApp = async (label: string, polarisBundle: boolean, ssr: boolean) => {
      const outDir = join(work, `dist-${label}-${ssr ? 'ssr' : 'client'}`);
      await build({
        configFile: false,
        root: pkgRoot,
        mode: 'production',
        logLevel: 'silent',
        plugins: [ember(polarisBundle ? { experimental: { polarisBundle: true } } : {})],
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
          ssr: ssr ? join(work, 'app.gts') : undefined,
          rollupOptions: ssr
            ? { output: { entryFileNames: 'entry.mjs' } }
            : { input: join(work, 'client.gts'), output: { entryFileNames: 'entry.mjs' } },
        },
        ssr: { noExternal: true },
      });

      return outDir;
    };

    const defaultClientDir = await buildApp('default', false, false);
    const polarisClientDir = await buildApp('polaris', true, false);

    const defaultClientCode = collectJsFiles(defaultClientDir)
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    const polarisClientCode = collectJsFiles(polarisClientDir)
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');

    // Classic Ember dead code is completely absent from the Polaris client bundle.
    expect(defaultClientCode).toContain('CurlyComponentManager');
    expect(defaultClientCode).toContain('rehydrationBuilder');
    expect(polarisClientCode).not.toContain('CurlyComponentManager');
    expect(polarisClientCode).not.toContain('rehydrationBuilder');
    expect(polarisClientCode).not.toContain('class OutletView');
    expect(polarisClientCode).not.toContain('class CoreObject');
    expect(polarisClientCode).not.toContain('ComputedProperty');
    expect(polarisClientCode).not.toContain('notifyPropertyChange');

    // Client bundle is substantially smaller and includes inlined VM._execute + protocolForUrl fast path.
    expect(polarisClientCode.length).toBeLessThan(defaultClientCode.length - 80_000);
    expect(polarisClientCode).not.toContain('do result = this.next(); while (!result.done)');
    expect(polarisClientCode).toMatch(/url\.startsWith\(['"]https:\/\/['"]\)/);

    // SSR (both standard serializeBuilder and fastSsr) produces exact parity and still sanitizes unsafe URLs.
    const defaultSsrDir = await buildApp('default', false, true);
    const polarisSsrDir = await buildApp('polaris', true, true);

    const defaultMod = (await import(pathToFileURL(join(defaultSsrDir, 'entry.mjs')).href)) as {
      renderStandard: (p: { evilUrl: string; safeUrl: string }) => Promise<{ body: string; head: string[] }>;
      renderFast: (p: { evilUrl: string; safeUrl: string }) => Promise<{ body: string; head: string[] }>;
      store: {
        count: number;
        doubled: number;
        items: Array<{ id: number; label: string; href: string }>;
        meta: { status: string };
      };
    };
    const polarisMod = (await import(pathToFileURL(join(polarisSsrDir, 'entry.mjs')).href)) as typeof defaultMod;

    const props = { evilUrl: 'javascript:alert(1)', safeUrl: '/items/42' };
    const [dStd, pStd, dFast, pFast] = await Promise.all([
      defaultMod.renderStandard(props),
      polarisMod.renderStandard(props),
      defaultMod.renderFast(props),
      polarisMod.renderFast(props),
    ]);

    expect(pStd.body).toBe(dStd.body);
    expect(pStd.head).toEqual(dStd.head);
    expect(pFast.body).toBe(dFast.body);
    expect(pFast.head).toEqual(dFast.head);

    const stripComments = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '');
    const html = stripComments(pFast.body);
    expect(html).toContain('<p class="count">1/2/ok</p>');
    expect(html).toContain('<a class="safe" href="/items/42">Safe</a>');
    expect(html).toContain('<a class="evil" href="unsafe:javascript:alert(1)">Evil</a>');

    // @tracked, @cached, trackedArray, and trackedObject stay reactive under polarisBundle.
    polarisMod.store.count = 5;
    polarisMod.store.meta.status = 'updated';
    polarisMod.store.items.push({ id: 2, label: 'Beta', href: '/items/2' });
    const afterUpdate = stripComments((await polarisMod.renderFast(props)).body);
    expect(afterUpdate).toContain('<p class="count">5/10/updated</p>');
    expect(afterUpdate).toContain('<a href="/items/2" data-inertia-link>Beta</a>');
  }, 30_000);
});
