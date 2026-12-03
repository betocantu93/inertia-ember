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
comments. `pnpm dev` runs the Rust server (it restarts when a `.rs` file changes) and Vite together. Open
http://127.0.0.1:8000.

## What the demo shows

| Where           | What you see                                                                                                                                                                                                                                                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every page      | A persistent layout: its "mounted … ago" clock keeps counting as you move between pages. Flash toasts from the server, nav links that prefetch on hover, and the progress bar.                                                                                                                                                            |
| **Ideas**       | `<InfiniteScroll>` over a paginated prop. Category chips are `<Link>`s with `@only` and `@reset`. The search box uses `router.get` with a debounce and keeps focus. `useRemember` keeps the grid/list choice when you come back.                                                                                                          |
| **Idea**        | A vote button (`<Link @method="post" @only>`), a delete that asks for confirmation first (`@onBefore`), comments that load when they scroll into view (`<WhenVisible>` over an optional prop), "similar ideas" as a deferred prop (`<Deferred>`), and a comment form built with `useForm` + `{{bind}}` that shows server-side validation. |
| **New idea**    | `<Form>` with no state of its own: errors per field, `isDirty`, and on success a redirect with a toast.                                                                                                                                                                                                                                   |
| **Edit**        | `useForm` with a remember key: dirty state, Discard, and validation on update.                                                                                                                                                                                                                                                            |
| **Live**        | `usePoll` every 2s on just the `stats` prop, with a pause button. "Simulate" votes go through a POST. `<Head>` puts the vote count in the tab title and sets a meta description.                                                                                                                                                          |
| Any unknown URL | The Error page, rendered by Inertia with a 404.                                                                                                                                                                                                                                                                                           |

The Rust side is in `demo/src/http/handlers`. `inertia::defer`, `inertia::optional`, `inertia::lazy`,
`inertia::scroll_with` and `inertia::flash` produce the props that these components ask for.

## Tests

`demo/e2e/flow.cjs` is a Playwright walk-through of everything in the table above. It prints PASS or FAIL for each
check, then lists anything the browser logged as an error; the 404 page's own request is expected to be the only one.
Run it against a freshly seeded demo while `pnpm dev` is running:

```bash
cd demo && pnpm exec playwright install chromium
```

```bash
cargo run -- migrate:fresh --seed -n && pnpm e2e
```

Set `APP_URL` if the server isn't on `http://127.0.0.1:8000`.

## Status

This is a v0.1. SSR, live props over websockets, `useHttp`, Precognition and `<WhenMounted>` aren't ported yet. The
adapter has no unit tests of its own; the end-to-end run is what covers it.
