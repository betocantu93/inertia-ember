import { createInertiaApp } from '@inertiajs/vue3';

const pages = import.meta.glob('./pages/*.vue', { eager: true });

createInertiaApp({ resolve: (name) => pages[`./pages/${name}.vue`] as never });
