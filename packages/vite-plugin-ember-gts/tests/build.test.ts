// Builds small apps with Vite and this plugin, for the browser and for the server, and checks what comes out.
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { build } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';

import ember, { type CompileContext, type EmberGtsOptions } from '../src/index.ts';
import { transformNonTrackingSsr } from '../src/non-tracking-ssr.ts';
import {
  transformClientVmExecute,
  transformPolarisComponent,
  transformPolarisGlimmerInternals,
  transformPolarisRendererRuntime,
  transformProtocolForUrl,
} from '../src/polaris-bundle.ts';

const require = createRequire(import.meta.url);
const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const emberRoot = dirname(require.resolve('ember-source/package.json'));
const work: string[] = [];

afterAll(() => {
  for (const dir of work) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function jsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? jsFiles(full) : /\.m?js$/.test(entry.name) ? [full] : [];
  });
}

const GREETING = `import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import Badge from 'fake-gts-lib';

export default class Greeting extends Component<{ Args: { name: string } }> {
  @tracked count = 0;

  <template>
    <h1>
      Hello,
      {{@name}}!
    </h1>
    <Badge @count={{this.count}} />
  </template>
}
`;

const BADGE = `<template>
  <span class='badge'>{{@count}}</span>
</template>
`;

const SERVER_ENTRY = `import { renderComponent } from '@ember/renderer';
import createDocument from '@simple-dom/document';
import Serializer from '@simple-dom/serializer';
import voidMap from '@simple-dom/void-map';
import Greeting from './greeting.gts';

globalThis.Element ??= class {};

export function render(name) {
  const document = createDocument();
  const root = document.createElement('div');
  const result = renderComponent(Greeting, { into: root, args: { name }, env: { isInteractive: false, hasDOM: false, document } });
  const html = new Serializer(voidMap).serializeChildren(root);
  result.destroy();
  return html;
}
`;

const CLIENT_ENTRY = `import { renderComponent } from '@ember/renderer';
import Greeting from './greeting.gts';

renderComponent(Greeting, { into: document.body, args: { name: 'browser' } });
`;

/** A throwaway app: a component, a dependency in node_modules that ships `.gts`, and both entries. */
function makeApp(): string {
  const cache = join(pkgRoot, 'node_modules', '.cache');
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(join(cache, 'ember-gts-build-'));
  work.push(root);

  writeFileSync(join(root, 'package.json'), '{ "name": "app", "type": "module" }');
  writeFileSync(join(root, 'greeting.gts'), GREETING);
  writeFileSync(join(root, 'server.js'), SERVER_ENTRY);
  writeFileSync(join(root, 'client.js'), CLIENT_ENTRY);

  const lib = join(root, 'node_modules', 'fake-gts-lib');
  mkdirSync(lib, { recursive: true });
  writeFileSync(
    join(lib, 'package.json'),
    '{ "name": "fake-gts-lib", "type": "module", "exports": { ".": "./index.gjs", "./package.json": "./package.json" } }',
  );
  writeFileSync(join(lib, 'index.gjs'), BADGE);

  // The app resolves ember-source, @glimmer/component and simple-dom from this package's own node_modules.
  for (const name of [
    'ember-source',
    '@glimmer/component',
    '@simple-dom/document',
    '@simple-dom/serializer',
    '@simple-dom/void-map',
  ]) {
    const target = join(root, 'node_modules', name);
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(realpathSync(join(pkgRoot, 'node_modules', name)), target, 'dir');
  }

  return root;
}

async function buildApp(root: string, ssr: boolean, options: EmberGtsOptions = {}): Promise<string> {
  const outDir = join(root, ssr ? 'dist-server' : 'dist-client');

  await build({
    root,
    configFile: false,
    logLevel: 'silent',
    mode: 'production',
    plugins: [ember({ packages: ['fake-gts-lib'], ...options })],
    build: {
      outDir,
      minify: false,
      ssr: ssr ? join(root, 'server.js') : undefined,
      rollupOptions: ssr ? { output: { entryFileNames: 'server.mjs' } } : { input: join(root, 'client.js') },
    },
  });

  return outDir;
}

describe('vite build', () => {
  it('renders an Ember component on the server, with a .gjs dependency from node_modules', async () => {
    const root = makeApp();
    const out = await buildApp(root, true);
    const { render } = (await import(pathToFileURL(join(out, 'server.mjs')).href)) as {
      render: (name: string) => string;
    };

    expect(render('Ada')).toBe('<h1>Hello, Ada!</h1><span class="badge">0</span>');
    expect(render('Grace')).toBe('<h1>Hello, Grace!</h1><span class="badge">0</span>');
  });

  it("keeps Glimmer's whitespace with whitespace: 'preserve'", async () => {
    const root = makeApp();
    const out = await buildApp(root, true, { whitespace: 'preserve' });
    const { render } = (await import(pathToFileURL(join(out, 'server.mjs')).href)) as {
      render: (name: string) => string;
    };

    expect(render('Ada')).toMatch(/<h1>\n\s+Hello,\n\s+Ada!\n\s*<\/h1>/);
  });

  it('builds a browser bundle with no <template> left and @ember/* from the production build', async () => {
    const root = makeApp();
    const out = await buildApp(root, false);
    const code = jsFiles(out)
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');

    // The app's and the dependency's templates are compiled to Glimmer's wire format, with whitespace condensed.
    const app = code.slice(code.indexOf('fake-gts-lib/index.gjs'));
    expect(app).not.toContain('<template>');
    expect(app).not.toContain('{{@name}}');
    expect(app).toContain('[1,\\"Hello, \\"],[1,[30,1]],[1,\\"!\\"]');
    expect(app).toContain('decorateFieldV2(this.prototype, "count", [tracked]');
    // Every @ember/* and @glimmer/* import was bundled from ember-source's production build.
    expect(app).not.toMatch(/from ['"]@(ember|glimmer)\//);
    expect(code).toContain('ember-source/dist/prod/packages/');
    expect(code).not.toContain('ember-source/dist/dev/packages/');
    // Debug-only assertions are stripped from ember-source's production build.
    expect(code).not.toContain('You attempted to update');
  });

  it('calls extend for each compiled file and applies what it returns', async () => {
    const root = makeApp();
    const seen: CompileContext[] = [];
    const out = await buildApp(root, true, {
      extend: (context) => {
        seen.push(context);

        return context.file.endsWith('greeting.gts')
          ? { finish: (code) => `${code}\nglobalThis.__emberGtsExtended = ${JSON.stringify(context.ssr)};\n` }
          : undefined;
      },
    });
    const files = seen.map((context) => context.file);

    expect(files.some((file) => file.endsWith('/greeting.gts'))).toBe(true);
    expect(files.some((file) => file.endsWith('/fake-gts-lib/index.gjs'))).toBe(true);
    expect(seen.every((context) => context.ssr && context.build)).toBe(true);
    expect(seen.find((context) => context.file.endsWith('/greeting.gts'))?.template).toBe(true);
    expect(readFileSync(join(out, 'server.mjs'), 'utf8')).toContain('globalThis.__emberGtsExtended = true');
  });
});

describe('experimental transforms still match ember-source', () => {
  for (const mode of ['prod', 'dev'] as const) {
    const base = join(emberRoot, 'dist', mode, 'packages');
    const chunks = jsFiles(join(base, 'shared-chunks'));

    it(`nonTrackingSsr (${mode})`, () => {
      const matched = jsFiles(base).filter((file) => transformNonTrackingSsr(readFileSync(file, 'utf8')) !== null);

      expect(matched.length).toBeGreaterThanOrEqual(6);
      expect(matched.some((file) => file.endsWith('@glimmer/reference/index.js'))).toBe(true);
    });

    it(`polarisBundle (${mode})`, () => {
      const glimmer = join(base, '@ember/-internals/glimmer/index.js');

      expect(transformPolarisComponent(readFileSync(join(base, '@ember/component/index.js'), 'utf8'))).not.toBeNull();
      expect(transformPolarisGlimmerInternals(readFileSync(glimmer, 'utf8'), glimmer)).not.toBeNull();
      expect(chunks.some((file) => transformPolarisRendererRuntime(readFileSync(file, 'utf8')) !== null)).toBe(true);
      expect(chunks.some((file) => transformClientVmExecute(readFileSync(file, 'utf8')) !== null)).toBe(true);
      expect(chunks.some((file) => transformProtocolForUrl(readFileSync(file, 'utf8')) !== null)).toBe(true);
    });
  }

  it('leaves code it does not recognize alone', () => {
    expect(transformNonTrackingSsr('export const x = 1;')).toBeNull();
    expect(transformNonTrackingSsr('function beginTrackFrame() { /* changed upstream */ }')).toBeNull();
    expect(transformPolarisComponent('export const x = 1;')).toBeNull();
    expect(transformPolarisGlimmerInternals('export const x = 1;', '/fake/index.js')).toBeNull();
    expect(transformPolarisRendererRuntime('export const x = 1;')).toBeNull();
    expect(transformClientVmExecute('export const x = 1;')).toBeNull();
    expect(transformProtocolForUrl('export const x = 1;')).toBeNull();
  });
});
