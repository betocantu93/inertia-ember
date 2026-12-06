# inertia-ember

Ember pages with server-side routing: an [Inertia.js](https://inertiajs.com) v3 adapter for Ember 7, plus a demo app
whose backend is written in [Laravel Rust](https://github.com/laravel/rust).

```
packages/inertia-ember   the adapter (see its README for the API)
packages/vite-plugin-ember-gts
                         the Vite plugin that compiles Ember, for any Ember 7 app; inertia-ember's is built on it
demo                     "Ideas": a Laravel Rust + Ember app that uses every piece of the adapter
docs                     the documentation site (VitePress), with the demo's source as its examples
deploy                   the demo on one machine with Docker
```

## Documentation

`pnpm docs:dev` serves the documentation site locally; `pnpm docs:build` builds it to `docs/.vitepress/dist`. Its
examples include the demo's files as they are, so they never drift from the code that runs. Once the repository is
public, `.github/workflows/docs.yml` publishes it to GitHub Pages on each push to `main`. The live demo's address is in
`docs/.vitepress/demo.ts`.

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

## Deploying the demo

`deploy/` runs the demo on one small machine with Docker: the Rust server, Reverb, the Node SSR server and Caddy, which
gets the HTTPS certificate. Each push to `main` builds the image with `.github/workflows/demo-image.yml` and pushes it
to `ghcr.io/betocantu93/inertia-ember-demo`. The SQLite database lives in a Docker volume.

On Google Cloud's free tier (an e2-micro in `us-central1`, `us-west1` or `us-east1`), `deploy/gce-startup.sh` sets up
the VM on every boot: swap, Docker, the latest image, and secrets it generates once on the VM's disk. With no domain, it
serves at `https://<external-ip>.sslip.io`. From a checkout, in Cloud Shell:

```bash
gcloud compute firewall-rules create allow-web --allow=tcp:80,tcp:443,udp:443 --target-tags=web
```

```bash
gcloud compute instances create inertia-ember --zone=us-central1-a --machine-type=e2-micro \
  --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud \
  --boot-disk-type=pd-standard --boot-disk-size=30GB --tags=web \
  --metadata-from-file=startup-script=deploy/gce-startup.sh
```

While the image is private, add `--metadata=ghcr-token=...` with a GitHub token that can read packages, or make the
package public on GitHub. `--metadata=domain=example.com` serves a domain that points at the VM instead.

The VM keeps itself up to date: the `updater` service in `deploy/compose.yaml` checks for a new image every five
minutes and, when there is one, recreates the services with it (a few seconds of downtime). Resetting the VM also
deploys the latest image, at once:

```bash
gcloud compute instances reset inertia-ember --zone=us-central1-a
```

The first boot takes a few minutes; `sudo journalctl -u google-startup-scripts` on the VM shows how it went. Any
machine with Docker can run the same files: put `IMAGE`, `DOMAIN`, `APP_KEY` and `REVERB_APP_SECRET` in a `.env` next
to `deploy/compose.yaml` and run `docker compose up -d`. The updater expects them in `/opt/inertia-ember`; elsewhere,
leave it out with `docker compose up -d app reverb ssr caddy`.

## Releasing

`.github/workflows/release.yml` publishes the adapter to npm when a version tag is pushed. Set the version in
`packages/inertia-ember/package.json`, add its section to `CHANGELOG.md`, commit and push to `main`, then tag that
commit:

```bash
git tag v0.1.0-beta.1 && git push origin v0.1.0-beta.1
```

The workflow checks that the tag matches the version, runs the tests and the typecheck, and publishes. A prerelease
goes out under its own dist-tag (`0.2.0-beta.1` under `beta`, `0.2.0-rc.1` under `rc`) and a plain version under
`latest`. It then creates a GitHub release with the version's changelog section.

It uses npm's trusted publishing, so no npm token is stored in the repository. That needs a one-time setup on
npmjs.com: in the package's settings, add a trusted publisher for GitHub Actions with this repository and the
workflow file `release.yml`, and allow `npm publish` in its allowed actions (new ones allow only `npm stage publish`).
npm drops a trusted publisher that hasn't published within two days of being added, so add it right before a release.

## Status

This is a v0.1 beta that covers the same API as Inertia's React, Vue and Svelte adapters; the adapter's README lists where
it differs (hydration goes through private Ember API, for one). It's on npm as a beta: `pnpm add inertia-ember@beta`.
[`CHANGELOG.md`](packages/inertia-ember/CHANGELOG.md) lists what each release changed.
