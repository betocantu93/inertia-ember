# The demo app

"Ideas" is a Laravel Rust and Ember app that uses every piece of the adapter. These pages show its source, the Ember
page next to the Rust handler that sends its props, and link to each page in the live demo.

<DemoLink>Open the live demo</DemoLink>

| Page                   | What it shows                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| [Home](./home)         | A newsletter box with `useHttp`: JSON to `/api/subscribers`, 422 errors, and the page never changes.           |
| [Ideas](./ideas)       | `<InfiniteScroll>`, category chips that reload only the list, a debounced search, `useRemember` and a service. |
| [Idea](./idea)         | A live vote count over Reverb, a deferred prop, comments that load when visible, and a `useForm` comment form. |
| [New idea](./new-idea) | `<Form>` with Precognition on each field, and `useHttp` looking up similar ideas as you type.                  |
| [Edit](./edit)         | `useForm('put', url, data)` with Precognition through `{{bind … validate=true}}`, dirty state and Discard.     |
| [Live](./live)         | `usePoll` on one prop with a pause button, a live prop, and `<Head>` putting the vote count in the tab title.  |
| [Layout](./layout)     | A persistent layout whose clock keeps counting between pages, flash toasts and prefetching nav links.          |

Every page is rendered on the server first and then hydrated. Try the demo with JavaScript off.

## Run it yourself

You need Rust 1.99 or newer, Node 22 or newer and pnpm 10:

```bash
pnpm install
```

```bash
cd demo && pnpm run setup
```

```bash
pnpm dev
```

Then open http://127.0.0.1:8000. `deploy/` in the repository runs it on any machine with Docker.
