// The server-side twin of app.ts: `@inertiajs/vite` wraps this createInertiaApp() call so the Vite dev server
// (and `node bootstrap/ssr/app.js` in production) renders each first page load to HTML.
import { createInertiaApp, createOwner } from 'inertia-ember';

import AppLayout from './layouts/AppLayout.gts';

createInertiaApp({
  serverHead: true,
  layout: () => AppLayout,
  // A function, so every page gets its own owner and no visitor sees another's service state.
  owner: () => createOwner(import.meta.glob('./services/*.ts', { eager: true })),
});
