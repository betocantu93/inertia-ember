// Runs everything and writes results/results.json: bundle sizes, server rendering speed, and, in Chromium, first
// load, updates, Inertia visits and memory. `node build.mjs && node run.mjs` (RUNS=5 by default).
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { bundleSizes } from './bundle-size.mjs';
import { printResults, systemInfo } from './summary.mjs';

// The machine's Playwright, through require (it's found through NODE_PATH, which `import` ignores).
const { chromium } = createRequire(import.meta.url)('playwright');
const here = fileURLToPath(new URL('.', import.meta.url));
const APPS = ['react', 'vue', 'ember'];
const RUNS = Number(process.env.RUNS ?? 5);
const SIZES = [20, 1000];
// Lighthouse's mobile settings: a 4x slower CPU and "slow 4G". Desktop: no throttling.
const PROFILES = {
  desktop: { cpu: 1, network: null, viewport: { width: 1280, height: 800 } },
  mobile: {
    cpu: 4,
    network: { latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 },
    viewport: { width: 412, height: 823 },
  },
};
const only = (process.env.ONLY ?? '').split(',').filter(Boolean);

const median = (values) => {
  const sorted = values.filter((v) => typeof v === 'number').sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

function startServer(app, port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [`${here}server.mjs`, app, String(port)], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    child.stdout.on('data', (data) => data.toString().includes('http://') && resolve(child));
    child.on('exit', (code) => reject(new Error(`${app} server exited with ${code}`)));
  });
}

async function load(browser, app, port, profileName, n) {
  const profile = PROFILES[profileName];
  const context = await browser.newContext({ viewport: profile.viewport });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const problems = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning')
      problems.push(`${message.type()}: ${message.text()}`);
  });

  await cdp.send('Performance.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  if (profile.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
  if (profile.network) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...profile.network });

  await page.addInitScript(() => {
    window.__perf = { lcp: 0, long: [] };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__perf.lcp = entry.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__perf.long.push([entry.startTime, entry.duration]);
    }).observe({ type: 'longtask', buffered: true });
  });

  await page.goto(`http://127.0.0.1:${port}/?n=${n}`, { waitUntil: 'load', timeout: 120_000 });
  await page.waitForFunction(() => window.__benchMounted !== undefined, null, { timeout: 120_000 });
  await page.waitForTimeout(500);

  const first = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
    const mounted = window.__benchMounted;
    const scripts = performance.getEntriesByType('resource').filter((r) => r.name.endsWith('.js'));
    // Total blocking time from first paint until the page is interactive (hydrated): the part of each long task
    // past 50 ms.
    const tbt = window.__perf.long
      .filter(([start, duration]) => start + duration > (fcp ?? 0) && start < mounted)
      .reduce((sum, [, duration]) => sum + Math.max(0, duration - 50), 0);
    return {
      ttfb: nav.responseStart,
      fcp,
      lcp: window.__perf.lcp || null,
      interactive: mounted,
      tbt,
      htmlTransfer: nav.encodedBodySize,
      jsTransfer: scripts.reduce((sum, r) => sum + r.encodedBodySize, 0),
      rows: document.querySelectorAll('li').length,
    };
  });

  const heap = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    const { metrics } = await cdp.send('Performance.getMetrics');
    const get = (name) => metrics.find((m) => m.name === name)?.value;
    return { heapMB: get('JSHeapUsedSize') / 1024 / 1024, scriptSeconds: get('ScriptDuration'), nodes: get('Nodes') };
  };
  first.afterLoad = await heap();

  // Updates and visits: CPU still throttled, network not (the visits fetch from localhost, the same for all three).
  if (profile.network) {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
  }

  // Time from a click until the DOM is updated and laid out. All three update within a microtask of the click
  // (React flushes discrete events, Vue's nextTick, Ember's autorun), so a 0 ms timeout comes after the update.
  const time = (selector) =>
    page.evaluate(async (selector) => {
      const before = document.querySelector('ul').textContent;
      const started = performance.now();
      document.querySelector(selector).click();
      await new Promise((resolve) => setTimeout(resolve, 0));
      document.body.getBoundingClientRect();
      const elapsed = performance.now() - started;
      if (document.querySelector('ul').textContent === before) throw new Error(`${selector} changed nothing`);
      return elapsed;
    }, selector);

  const updates = { voteOne: [], voteAll: [], reverse: [] };
  for (let i = 0; i < 7; i++) {
    updates.voteOne.push(await time('li:last-child .vote'));
    updates.voteAll.push(await time('#vote-all'));
    updates.reverse.push(await time('#reverse'));
  }

  // An Inertia visit to the Show page and back: from the click until the new page is in the DOM. Going back
  // renders the whole list in the browser, from JSON.
  const visit = (click, ready) =>
    page.evaluate(
      ({ click, ready }) =>
        new Promise((resolve, reject) => {
          const done = () => {
            const [selector, count] = ready;
            return document.querySelectorAll(selector).length === count;
          };
          const started = performance.now();
          const observer = new MutationObserver(() => {
            if (done()) {
              observer.disconnect();
              resolve(performance.now() - started);
            }
          });
          observer.observe(document.body, { childList: true, subtree: true, characterData: true });
          setTimeout(() => reject(new Error(`visit via ${click} never finished`)), 60_000);
          document.querySelector(click).click();
        }),
      { click, ready },
    );

  const visits = { toShow: [], back: [] };
  for (let i = 0; i < 5; i++) {
    visits.toShow.push(await visit('li:first-child a', ['#show-title', 1]));
    await page.waitForTimeout(100);
    visits.back.push(await visit('#back', ['li', n]));
    await page.waitForTimeout(100);
  }

  const afterVisits = await heap();
  await context.close();

  return {
    ...first,
    afterVisits,
    updates: Object.fromEntries(Object.entries(updates).map(([k, v]) => [k, median(v)])),
    visits: Object.fromEntries(Object.entries(visits).map(([k, v]) => [k, median(v)])),
    problems,
  };
}

const results = {
  date: new Date().toISOString(),
  runs: RUNS,
  node: process.version,
  system: systemInfo(),
  apps: {},
};

// 1. Bundle sizes.
for (const app of APPS) results.apps[app] = { bundle: bundleSizes(app) };

// 2. Server rendering, each app in its own process.
for (const app of APPS) {
  const output = execFileSync(process.execPath, ['--expose-gc', `${here}ssr-bench.mjs`, app], { encoding: 'utf8' });
  results.apps[app].ssr = JSON.parse(output.trim().split('\n').pop());
  console.log('ssr', app, 'done');
}

// 3. The browser.
const servers = await Promise.all(APPS.map((app, i) => startServer(app, 4201 + i)));
const browser = await chromium.launch();
results.browser = (await browser.version()) ? `Chromium ${await browser.version()}` : 'Chromium';
const raw = {};

try {
  for (let run = 0; run < RUNS; run++) {
    for (const profile of Object.keys(PROFILES)) {
      for (const n of SIZES) {
        // A different app goes first in each run, so drift (a warming machine) doesn't favour one.
        const order = APPS.map((_, i) => APPS[(i + run) % APPS.length]);
        for (const app of order) {
          if (only.length && !only.includes(app)) continue;
          const key = `${app}|${profile}|${n}`;
          const result = await load(browser, app, 4201 + APPS.indexOf(app), profile, n);
          (raw[key] ??= []).push(result);
          console.log(
            run,
            key,
            `interactive ${result.interactive.toFixed(0)}ms`,
            result.problems.length ? result.problems : '',
          );
        }
      }
    }
  }
} finally {
  await browser.close();
  servers.forEach((server) => server.kill());
}

// The median of each number across runs.
const summarize = (list) => {
  const pick = (fn) => median(list.map(fn));
  return {
    ttfb: pick((r) => r.ttfb),
    fcp: pick((r) => r.fcp),
    lcp: pick((r) => r.lcp),
    interactive: pick((r) => r.interactive),
    tbt: pick((r) => r.tbt),
    htmlTransfer: pick((r) => r.htmlTransfer),
    jsTransfer: pick((r) => r.jsTransfer),
    heapAfterLoadMB: pick((r) => r.afterLoad.heapMB),
    heapAfterVisitsMB: pick((r) => r.afterVisits.heapMB),
    domNodes: pick((r) => r.afterLoad.nodes),
    voteOne: pick((r) => r.updates.voteOne),
    voteAll: pick((r) => r.updates.voteAll),
    reverse: pick((r) => r.updates.reverse),
    visitShow: pick((r) => r.visits.toShow),
    visitBack: pick((r) => r.visits.back),
    problems: [...new Set(list.flatMap((r) => r.problems))],
  };
};

for (const [key, list] of Object.entries(raw)) {
  const [app, profile, n] = key.split('|');
  ((results.apps[app].browser ??= {})[profile] ??= {})[n] = summarize(list);
}

mkdirSync(`${here}results`, { recursive: true });
writeFileSync(`${here}results/results.json`, JSON.stringify(results, null, 2));
writeFileSync(`${here}results/raw.json`, JSON.stringify(raw, null, 2));
console.log('wrote results/results.json');
printResults(results);
