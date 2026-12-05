# Benchmark: the same Inertia page in React, Vue and Ember

One page written three times, with `@inertiajs/react`, `@inertiajs/vue3` and `inertia-ember`, all on Inertia 3.11 and
Vite 8, served by the same small Inertia server, and measured the same way.

```bash
pnpm install
pnpm --filter inertia-ember build
pnpm --filter inertia-ember-bench build
```

Run the SSR-only benchmark (prints a terminal table, no browser required):

```bash
pnpm --filter inertia-ember-bench bench:ssr
```

The full suite measures in Playwright's Chromium. Download it once.

```bash
pnpm --filter inertia-ember-bench exec playwright install chromium
```

Then run the full suite (bundle sizes, SSR, and Chromium desktop/mobile):

```bash
pnpm --filter inertia-ember-bench bench
```

`RUNS=3 pnpm --filter inertia-ember-bench bench` changes the number of runs (5 by default). Results land in
`results/results.json` (medians) and `results/raw.json` (every run), and `pnpm --filter inertia-ember-bench summary`
prints the tables from `results/results.json` at any time. The Ember bench app enables the opt-in experimental flags
(`fastSsr()`, `fastHydration()`, `nonTrackingSsr`, `inlinePlainLinks`, `polarisBundle`, and `compileSsr`).

## The page

`apps/<app>/pages/List` shows a title, a summary ("1000 items · 49500 votes"), "Vote all" and "Reverse" buttons, and a
list where each row is a `<Link>` to the item, its category and a vote button. `Show` is one item with a `<Link>` back.
The three keep their rows the same way: one piece of state holding the array (`useState`, a `shallowRef`, a `@tracked`
property), replaced with a new array on each change, with new objects only for the rows that changed
(`apps/shared/types.ts`). Each page marks when it has mounted (React's effect, Vue's `onMounted`, an Ember modifier):
that's when hydration is done and the buttons work.

`server.mjs` answers `/?n=20` or `/?n=1000` with the list, `/items/:id` with one item, and an Inertia visit with
JSON. A first load is rendered on the server by the app's SSR bundle, in the same process. Responses are gzipped.

## What it measures

- **Bundle** (`bundle-size.mjs`): the JS a first load downloads, minified, gzip and brotli, and which packages it's
  made of, from the build's source maps.
- **Server rendering** (`ssr-bench.mjs`): each app in its own Node process renders the list page with 20 and with
  1000 rows, many times; the median and p95 per render, the first render, and the HTML's size. Between renders the
  event loop gets a turn, as it does between HTTP requests.
- **In Chromium** (`run.mjs`), with two profiles: desktop (no throttling) and mobile (Lighthouse's: a 4x slower CPU
  and "slow 4G", 1.6 Mbps and 150 ms). For each app, profile and list size, five fresh page loads, and the median of:
  - first contentful paint, largest contentful paint, time until interactive (hydrated), and total blocking time
    until then;
  - the JS heap after load and after five round trips, after a garbage collection;
  - updates: time from a click until the DOM is updated and laid out, for one row, all rows, and reversing them;
  - Inertia visits: from the click until the other page is in the DOM, to an item and back to the list (which then
    renders the whole list in the browser). The network is not throttled for these.

## What it doesn't

Chromium only, on one machine; no Firefox or Safari, and no real phone. One kind of page: a list. No layouts, forms,
deferred props or live props. The times include Inertia itself, which is the same core in all three; the adapters
around it differ.
