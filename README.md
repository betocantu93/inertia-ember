# inertia-ember

Ember pages with server-side routing: an [Inertia.js](https://inertiajs.com) v3 adapter for Ember 7, plus a demo app
whose backend is written in [Laravel Rust](https://github.com/laravel/rust).

```
packages/inertia-ember   the adapter (see its README for the API)
demo                     "Ideas": a Laravel Rust + Ember app that uses every piece of the adapter
```

## Running the demo

You need Rust 1.99 or newer, Node 22 or newer and pnpm 10.

```bash
pnpm install
```

```bash
cd demo && pnpm run setup
```

```bash
pnpm dev
```

`setup` copies `.env.example`, generates the app key, and creates and seeds the SQLite database: 60 ideas with
comments. `pnpm dev` runs three things together: the Rust server (it restarts when a `.rs` file changes), Vite (which
also renders each first page load on the server) and Reverb, Laravel Rust's websocket server, for live props. Open
http://127.0.0.1:8000.

The Reverb keys in `.env.example` are for your machine only; generate your own for anything public. For production,
`pnpm build:ssr` builds the browser bundle and the SSR server, which runs with `node bootstrap/ssr/app.js`.

## What the demo shows

| Where           | What you see                                                                                                                                                                                                                                                                                                                           |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every page      | Rendered on the server first (try it with JavaScript off), then hydrated. A persistent layout: its "mounted … ago" clock keeps counting as you move between pages, and sits in `<WhenMounted>`, since the server has nothing to count. Flash toasts from the server, nav links that prefetch on hover, and the progress bar.           |
| **Home**        | A newsletter box built with `useHttp`: it posts JSON to `/api/subscribers`, shows the 422 errors, and never leaves the page.                                                                                                                                                                                                           |
| **Ideas**       | `<InfiniteScroll @as="ul">` over a paginated prop. Category chips are `<Link>`s with `@only` and `@reset`. The search box uses `router.get` with a debounce and keeps focus. `useRemember` keeps the grid/list choice when you come back. Ideas you saved show up on top: a `saved` service, from the owner `createOwner` builds.      |
| **Idea**        | A vote button (`<Link @method="post" @only>`) whose count is a live prop: a vote in another tab shows up here over Reverb. A Save button (`@service saved`), a delete that asks first (`@onBefore`), comments that load when they scroll into view (`<WhenVisible>`), "similar ideas" as a deferred prop and a `useForm` comment form. |
| **New idea**    | `<Form>` with no state of its own and Precognition: each field is checked against the server's rules on change, with a ✓ when it passes. As you type a title, `useHttp` looks up similar ones. On success, a redirect with a toast.                                                                                                    |
| **Edit**        | `useForm('put', url, data)` with Precognition through `{{bind … validate=true}}`: dirty state, Discard, and errors before you save.                                                                                                                                                                                                    |
| **Live**        | `usePoll` every 2s on just the `stats` prop, with a pause button; `stats` is also live, so votes arrive at once even while paused. "Simulate" votes go through a POST. `<Head>` puts the vote count in the tab title.                                                                                                                  |
| Any unknown URL | The Error page, rendered by Inertia with a 404.                                                                                                                                                                                                                                                                                        |

The Rust side is in `demo/src/http/handlers`. `inertia::defer`, `inertia::optional`, `inertia::lazy`,
`inertia::scroll_with` and `inertia::flash` produce the props that these components ask for, `.live(on_channel::<IdeaVoted>(…))`
marks the live ones, and `demo/src/http/middleware/precognition.rs` answers Precognition requests.

## Tests

Everything is TypeScript: the adapter in `packages/inertia-ember/src` and the demo's pages in `demo/resources/js`
(`.gts`, with the props the Rust handlers send typed in `types.ts`). `pnpm dev`, `pnpm build` and `pnpm e2e` build the
adapter to `dist/` first. The adapter has its own unit tests (Vitest), and Glint checks both packages, templates
included:

```bash
pnpm test
```

```bash
pnpm typecheck
```

`demo/e2e/flow.cjs` is a Playwright walk-through of everything in the table above, server rendering with JavaScript
off included. It prints PASS or FAIL for each check, then lists anything the browser logged as an error; the
validation 422s and the 404 page are expected and left out. Run it against a freshly seeded demo while `pnpm dev` is
running:

```bash
cd demo && pnpm exec playwright install chromium firefox webkit
```

```bash
cargo run -- migrate:fresh --seed -n && pnpm e2e
```

`BROWSER=firefox pnpm e2e` or `BROWSER=webkit pnpm e2e` runs it in another engine. Set `APP_URL` if the server isn't on
`http://127.0.0.1:8000`.

## Status

This is a v0.1 that covers the same API as Inertia's React, Vue and Svelte adapters; the adapter's README lists where
it differs (hydration goes through private Ember API, for one). It isn't on npm yet.
