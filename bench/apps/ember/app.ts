import { createInertiaApp } from 'inertia-ember';
import { fastHydration } from 'inertia-ember/experimental';

const pages = import.meta.glob('./pages/*.gts', { eager: true });

createInertiaApp({
  resolve: (name) => pages[`./pages/${name}.gts`] as never,
  experimental: { hydration: fastHydration() },
});
