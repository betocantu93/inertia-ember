// Server rendering speed, in this process: `node ssr-bench.mjs <react|vue|ember>` prints JSON.
// Each app runs in its own process (run.mjs starts one per app), so they don't share a heap or a JIT.
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const app = process.argv[2];
const dist = fileURLToPath(new URL(`./dist/${app}/`, import.meta.url));
const item = (id) => ({ id, title: `Idea ${id}: search for invites`, category: 'Design', votes: (id * 37) % 100 });
// Between renders, give the event loop a turn, as an HTTP server does between requests (each one is its own task).
// Ember needs it: its run loop flushes the destroyed render there, and back-to-back renders would pile up instead.
const nextTask = () => new Promise((resolve) => setImmediate(resolve));

const page = (n) => ({
  component: 'List',
  props: { errors: {}, title: `${n} ideas`, items: Array.from({ length: n }, (_, i) => item(i + 1)) },
  url: `/?n=${n}`,
  version: '1',
});

const t0 = performance.now();
const render = (await import(pathToFileURL(join(dist, 'ssr/ssr.js')).href)).default;
const importMs = performance.now() - t0;

const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};

const result = { app, importMs, sizes: {} };

for (const [n, iterations] of [
  [20, 2000],
  [1000, 200],
]) {
  const input = page(n);
  const c0 = performance.now();
  const first = await render(input);
  const coldMs = performance.now() - c0;

  for (let i = 0; i < Math.min(200, iterations); i++) {
    await render(input);
    await nextTask();
  }

  const times = [];
  const started = performance.now();
  for (let i = 0; i < iterations; i++) {
    const s = performance.now();
    await render(input);
    times.push(performance.now() - s);
    await nextTask();
  }
  const elapsed = performance.now() - started; // includes the event-loop turns

  result.sizes[n] = {
    coldMs,
    p50: percentile(times, 50),
    p95: percentile(times, 95),
    mean: times.reduce((a, b) => a + b, 0) / times.length,
    perSecond: (iterations / elapsed) * 1000,
    htmlBytes: Buffer.byteLength(first.body),
  };
}

globalThis.gc?.();
result.heapUsedMB = process.memoryUsage().heapUsed / 1024 / 1024;
result.rssMB = process.memoryUsage().rss / 1024 / 1024;

console.log(JSON.stringify(result));
