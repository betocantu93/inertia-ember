import '../css/app.css';

import { createInertiaApp, router } from 'inertia-ember';

import AppLayout from './layouts/AppLayout.gjs';

createInertiaApp({
  // Laravel sends each page's <title> (see `head::merge` in the handlers); <Head> can still add to it.
  serverHead: true,
  layout: () => AppLayout,
  progress: { color: '#e04e39', delay: 150 },
});

if (import.meta.env.DEV) {
  // The dev server restarts when Rust code changes; reload the page's props once it's back.
  document.addEventListener('laravel:restarted', (event) => {
    event.preventDefault();
    router.reload();
  });
}
