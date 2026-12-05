import '../css/app.css';

import { createInertiaApp, createOwner, router, socketId } from 'inertia-ember';
import { echo } from 'inertia-ember/echo';
import { fastHydration } from 'inertia-ember/experimental';

import echoInstance from './echo.ts';
import AppLayout from './layouts/AppLayout.gts';

// Every request says which socket it came from, so the server can skip this tab when it broadcasts.
socketId.resolveUsing(() => echoInstance.socketId());

createInertiaApp({
  // Laravel sends each page's <title> (see `head::merge` in the handlers); <Head> can still add to it.
  serverHead: true,
  layout: () => AppLayout,
  // Services for `@service` in pages and layouts: ./services/saved.js becomes `service:saved`.
  owner: () => createOwner(import.meta.glob('./services/*.ts', { eager: true })),
  progress: { color: '#e04e39', delay: 150 },
  // Live props: a prop marked `.live(...)` on the server reloads when its broadcast event arrives.
  live: echo(echoInstance),
  // Hydrates the compact markup fastSsr() writes in ssr.ts.
  experimental: { hydration: fastHydration() },
});

if (import.meta.env.DEV) {
  // The dev server restarts when Rust code changes; reload the page's props once it's back.
  document.addEventListener('laravel:restarted', (event) => {
    event.preventDefault();
    router.reload();
  });
}
