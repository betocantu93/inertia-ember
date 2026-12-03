import { createInertiaApp } from 'inertia-ember';

const pages = import.meta.glob('./pages/*.gts', { eager: true });

createInertiaApp({ resolve: (name) => pages[`./pages/${name}.gts`] as never });
