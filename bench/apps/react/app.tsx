import { createInertiaApp } from '@inertiajs/react';

const pages = import.meta.glob('./pages/*.tsx', { eager: true });

createInertiaApp({ resolve: (name) => pages[`./pages/${name}.tsx`] as never });
