// Turns results/results.json (and the hello-world sizes) into the tables the results page draws:
// results/data/{bundle,hello,ssr,browser,fixes}.json. `node report-data.mjs` after `node run.mjs`.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const read = (file) => JSON.parse(readFileSync(`${here}results/${file}`, 'utf8'));
const results = read('results.json');
const APPS = ['react', 'vue', 'ember'];

// Rounded the way the page prints them, so a printed number is its cell.
const kb = (bytes) => Math.round((bytes / 1024) * 10) / 10;
const ms = (value) => (value == null ? null : value < 10 ? Math.round(value * 10) / 10 : Math.round(value));
const mb = (value) => Math.round(value * 10) / 10;

const FRAMEWORK = {
  react: ['react', 'react-dom', 'scheduler'],
  vue: ['@vue/shared', '@vue/reactivity', '@vue/runtime-core', '@vue/runtime-dom'],
  ember: ['ember-source', '@glimmer/component', 'decorator-transforms'],
};
const ADAPTER = { react: ['@inertiajs/react'], vue: ['@inertiajs/vue3'], ember: ['inertia-ember'] };
const INERTIA = ['@inertiajs/core', 'es-toolkit', 'laravel-precognition'];
const sum = (packages, names) => names.reduce((total, name) => total + (packages[name] ?? 0), 0);

const bundle = APPS.map((app) => {
  const { raw, gzip, brotli, packages } = results.apps[app].bundle;
  const framework = sum(packages, FRAMEWORK[app]);
  const adapter = sum(packages, ADAPTER[app]);
  const inertia = sum(packages, INERTIA);
  return {
    app,
    gzip_kb: kb(gzip),
    brotli_kb: kb(brotli),
    min_kb: kb(raw),
    framework_kb: kb(framework),
    inertia_kb: kb(inertia),
    adapter_kb: kb(adapter),
    other_kb: kb(raw - framework - adapter - inertia),
  };
});

const helloSizes = JSON.parse(execFileSync(process.execPath, [`${here}hello-size.mjs`], { encoding: 'utf8' }));
const hello = APPS.map((app) => ({
  app,
  gzip_kb: kb(helloSizes[app].gzip),
  brotli_kb: kb(helloSizes[app].brotli),
  min_kb: kb(helloSizes[app].raw),
}));

const ssr = APPS.flatMap((app) =>
  Object.entries(results.apps[app].ssr.sizes).map(([rows, s]) => ({
    app,
    rows: Number(rows),
    p50_ms: ms(s.p50),
    p95_ms: ms(s.p95),
    per_second: Math.round(s.perSecond),
    html_kb: kb(s.htmlBytes),
  })),
);

const browser = APPS.flatMap((app) =>
  Object.entries(results.apps[app].browser).flatMap(([profile, sizes]) =>
    Object.entries(sizes).map(([rows, b]) => ({
      app,
      profile,
      rows: Number(rows),
      ttfb_ms: ms(b.ttfb),
      fcp_ms: ms(b.fcp),
      lcp_ms: ms(b.lcp),
      interactive_ms: ms(b.interactive),
      tbt_ms: ms(b.tbt),
      heap_mb: mb(b.heapAfterLoadMB),
      dom_nodes: Math.round(b.domNodes),
      vote_one_ms: ms(b.voteOne),
      vote_all_ms: ms(b.voteAll),
      reverse_ms: ms(b.reverse),
      visit_show_ms: ms(b.visitShow),
      visit_back_ms: ms(b.visitBack),
    })),
  ),
);

// Before and after the fixes to inertia-ember. The 0.1.0-beta.2 fixes: "before" comes from runs of this benchmark on
// the published 0.1.0-beta.1 (results/before-side-effects-smoke.json, one run) and on the adapter with the first two
// fixes only (results/after-side-effects-and-ssr.json, five runs), "after" from the 0.1.0-beta.2 run
// (results/beta2.json); the memory figures from tight-loop runs noted below. The 0.1.0-beta.3 fixes compare that run
// with the 0.1.0-beta.3 one (results/beta3.json). The 0.1.0-beta.4 rows compare the beta.3 run with a run of Ember on
// 0.1.0-beta.4 without the experimental options (results/beta4-default.json), and that run with the 0.1.0-beta.4 one
// that turns them on (results/beta4.json). The 0.1.0-beta.5 rows compare that run with this one, which adds
// compileSsr, inlinePlainLinks and polarisBundle (results/beta5.json is a copy of it).
const before = read('before-side-effects-smoke.json');
const middle = read('after-side-effects-and-ssr.json');
const beta2 = read('beta2.json').apps.ember;
const beta3 = read('beta3.json').apps.ember;
const beta4Default = read('beta4-default.json').apps.ember;
const beta4 = read('beta4.json').apps.ember;
const now = results.apps.ember;
const LATER_METRICS = [
  ['bundle', 'JS for the page, gzip', (e) => e.bundle.gzip, kb, 'KB'],
  ['ssr-1000', 'Server render, 1000 rows (median)', (e) => e.ssr.sizes[1000].p50, ms, 'ms'],
  ['html-1000', 'Server HTML, 1000 rows', (e) => e.ssr.sizes[1000].htmlBytes, kb, 'KB'],
  ['interactive', 'Interactive, 1000 rows, desktop', (e) => e.browser.desktop[1000].interactive, ms, 'ms'],
  ['interactive-mobile', 'Interactive, 1000 rows, mobile', (e) => e.browser.mobile[1000].interactive, ms, 'ms'],
  ['heap', 'JS heap after load, 1000 rows, desktop', (e) => e.browser.desktop[1000].heapAfterLoadMB, mb, 'MB'],
  ['nodes', 'DOM nodes, 1000 rows', (e) => e.browser.desktop[1000].domNodes, Math.round, ''],
  ['vote-all', 'Vote all 1000 rows, desktop', (e) => e.browser.desktop[1000].voteAll, ms, 'ms'],
  ['visit-back', 'Back to the list, 1000 rows, desktop', (e) => e.browser.desktop[1000].visitBack, ms, 'ms'],
];
// Only the measures a change is meant to move: the experimental options target the first load, and the update and
// visit timings with them on were within a few ms of the default run, the other way.
const compare = (prefix, change, from, to, ids = LATER_METRICS.map(([id]) => id)) =>
  LATER_METRICS.filter(([id]) => ids.includes(id)).map(([id, metric, pick, round, unit]) => ({
    id: `${prefix}-${id}`,
    change,
    metric,
    before: round(pick(from)),
    after: round(pick(to)),
    unit,
  }));
const fixes = [
  {
    id: 'bundle',
    change: 'The package says it has no side effects',
    metric: 'JS for the page, gzip',
    before: kb(before.apps.ember.bundle.gzip),
    after: kb(beta2.bundle.gzip),
    unit: 'KB',
  },
  {
    id: 'ssr-memory',
    change: 'One renderer per owner, each render destroyed before it returns',
    metric: 'Heap after 800 renders back to back',
    before: 381.3,
    after: 11.7,
    unit: 'MB',
  },
  {
    id: 'ssr-20',
    change: 'One renderer per owner, each render destroyed before it returns',
    metric: 'Server render, 20 rows (median)',
    before: ms(before.apps.ember.ssr.sizes[20].p50),
    after: ms(beta2.ssr.sizes[20].p50),
    unit: 'ms',
  },
  {
    id: 'vote-all',
    change: 'A link skips updates whose arguments are the same',
    metric: 'Vote all 1000 rows, desktop',
    before: ms(middle.apps.ember.browser.desktop[1000].voteAll),
    after: ms(beta2.browser.desktop[1000].voteAll),
    unit: 'ms',
  },
  {
    id: 'vote-all-mobile',
    change: 'A link skips updates whose arguments are the same',
    metric: 'Vote all 1000 rows, mobile',
    before: ms(middle.apps.ember.browser.mobile[1000].voteAll),
    after: ms(beta2.browser.mobile[1000].voteAll),
    unit: 'ms',
  },
  ...[
    ['ssr-1000', 'Server render, 1000 rows (median)', (e) => e.ssr.sizes[1000].p50, ms, 'ms'],
    ['heap', 'JS heap after load, 1000 rows, desktop', (e) => e.browser.desktop[1000].heapAfterLoadMB, mb, 'MB'],
    ['link-vote-all', 'Vote all 1000 rows, desktop', (e) => e.browser.desktop[1000].voteAll, ms, 'ms'],
    ['visit-back', 'Back to the list, 1000 rows, desktop', (e) => e.browser.desktop[1000].visitBack, ms, 'ms'],
  ].map(([id, metric, pick, round, unit]) => ({
    id,
    change: 'A lighter <Link>: a static <a>, one arguments object, visit options built on first use',
    metric,
    before: round(pick(beta2)),
    after: round(pick(beta3)),
    unit,
  })),
  ...compare(
    'beta4',
    '0.1.0-beta.4: <Link> with its own manager, delegated clicks, per-key page tracking, a lighter owner, condensed whitespace',
    beta3,
    beta4Default,
    LATER_METRICS.map(([id]) => id).filter((id) => id !== 'bundle'),
  ),
  ...compare(
    'experimental',
    'The experimental options: fastSsr(), fastHydration() and nonTrackingSsr',
    beta4Default,
    beta4,
    ['ssr-1000', 'html-1000', 'interactive', 'interactive-mobile', 'nodes'],
  ),
  ...compare('beta5', '0.1.0-beta.5: compileSsr, inlinePlainLinks and polarisBundle', beta4, now, [
    'ssr-1000',
    'bundle',
    'interactive',
    'interactive-mobile',
    'heap',
    'vote-all',
    'visit-back',
  ]),
];

mkdirSync(`${here}results/data`, { recursive: true });
for (const [name, rows] of Object.entries({ bundle, hello, ssr, browser, fixes })) {
  writeFileSync(`${here}results/data/${name}.json`, `${JSON.stringify(rows, null, 2)}\n`);
}
console.log('wrote results/data');
