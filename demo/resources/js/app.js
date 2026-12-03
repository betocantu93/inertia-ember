import '../css/app.css';

import { createInertiaApp, router } from 'inertia-ember';

createInertiaApp({
  title: (title) => (title ? `${title} · Inertia Ember` : 'Inertia Ember'),
  progress: { color: '#e04e39' },
});

if (import.meta.env.DEV) {
  // `laravel dev` restarts the server when Rust code changes; reload the page's props when it's back.
  document.addEventListener('laravel:restarted', (event) => {
    event.preventDefault();
    router.reload();
  });
}
